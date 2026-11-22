import {
	ALL_FORMATS,
	BlobSource,
	BufferTarget,
	CanvasSink,
	CanvasSource,
	Conversion,
	type DiscardedTrack,
	EncodedPacketSink,
	FlacOutputFormat,
	Input,
	type InputAudioTrack,
	type InputTrack,
	MkvOutputFormat,
	MovOutputFormat,
	Mp3OutputFormat,
	Mp4OutputFormat,
	OggOutputFormat,
	Output,
	type OutputFormat,
	Quality,
	WavOutputFormat,
	WebMOutputFormat,
	canEncodeAudio,
	getFirstEncodableVideoCodec,
	type VideoCodec,
} from 'mediabunny';
import type { Progress } from './convert';
import { FORMATS } from './format-names';
import { openFrames, outputName, perFile, stopping } from './shared';

const CONTAINERS = {
	mp4: Mp4OutputFormat,
	mov: MovOutputFormat,
	webm: WebMOutputFormat,
	mkv: MkvOutputFormat,
};
export type Container = keyof typeof CONTAINERS;

// quicktime, safari, windows players
const COPYABLE: Partial<Record<Container, string[]>> = {
	mp4: ['avc', 'hevc', 'av1', 'aac', 'mp3', 'ac3', 'eac3'],
	mov: [
		'avc',
		'hevc',
		'prores',
		'aac',
		'mp3',
		'ac3',
		'eac3',
		'pcm-s16',
		'pcm-s16be',
		'pcm-s24',
		'pcm-s24be',
		'pcm-f32',
	],
};

const AUDIO = {
	wav: [WavOutputFormat, 'pcm-s16'],
	flac: [FlacOutputFormat, 'flac'],
	m4a: [Mp4OutputFormat, 'aac'],
	ogg: [OggOutputFormat, 'opus'],
	mp3: [Mp3OutputFormat, 'mp3'],
} as const;
export type AudioTarget = keyof typeof AUDIO;

const open = (file: Blob) =>
	new Input({ source: new BlobSource(file), formats: ALL_FORMATS });

interface Tracks {
	video: boolean;
	audio: boolean;
	/** from container metadata */
	width?: number;
	height?: number;
	seconds?: number;
	videoCodec?: string;
	audioCodec?: string;
	sampleRate?: number;
	channels?: number;
}

// truncated files declare tracks
const playable = async (track: InputTrack) =>
	(await track.canDecode()) &&
	!!(await new EncodedPacketSink(track).getFirstPacket({
		metadataOnly: true,
	}));

/** cached per file */
export const tracksOf = perFile((file: Blob): Promise<Tracks> => {
	const input = open(file);
	return Promise.all([
		input.getPrimaryVideoTrack(),
		input.getPrimaryAudioTrack(),
	])
		.then(async ([video, audio]) => ({
			video: !!video && (await playable(video)),
			audio: !!audio && (await playable(audio)),
			width: video?.displayWidth,
			height: video?.displayHeight,
			seconds:
				(await input
					.getDurationFromMetadata()
					.catch(() => null)) ?? undefined,
			videoCodec: video?.codec ?? undefined,
			audioCodec: audio?.codec ?? undefined,
			sampleRate: audio?.sampleRate,
			channels: audio?.numberOfChannels,
		}))
		.catch(() => ({ video: false, audio: false }))
		.finally(() => input.dispose());
});

const REASONS: Partial<Record<DiscardedTrack['reason'], string>> = {
	unknown_source_codec: 'unsupported codec',
	undecodable_source_codec: 'unsupported codec',
	no_encodable_target_codec: 'no encoder',
	cannot_copy: 'cannot copy',
};

// mediabunny 1.65 mislabels hvc1
async function typeOf(output: Output<OutputFormat, BufferTarget>) {
	const type = await output.getMimeType();
	return output.format instanceof Mp4OutputFormat ||
		output.format instanceof MovOutputFormat
		? type.replace(/\bhev1\./g, 'hvc1.')
		: type;
}

async function finish(
	conversion: Conversion,
	output: Output<OutputFormat, BufferTarget>,
	onProgress: Progress,
	signal: AbortSignal,
): Promise<Blob> {
	// unrequested drop loses data
	const lost = conversion.discardedTracks.filter(
		(d) =>
			d.track.type !== 'subtitle' &&
			d.reason !== 'discarded_by_user',
	);
	if (!conversion.isValid || lost.length)
		throw new Error(
			(lost[0] && REASONS[lost[0].reason]) ??
				'no convertible track',
			{ cause: lost.map((d) => d.reason) },
		);
	conversion.onProgress = onProgress;
	signal.throwIfAborted();
	await stopping(
		signal,
		() => void conversion.cancel(),
		conversion.execute(),
	);
	return new Blob([output.target.buffer!], {
		type: await typeOf(output),
	});
}

/**
 * Writes the video to another container, with the audio carried over (re-encoded when the container needs another codec).
 * `codecs` is an order of preference: the video is re-encoded with the first one this browser can encode.
 * 'copy' re-encodes nothing and fails when a source codec is outside what mainstream players read from the container (`COPYABLE`).
 * `quality` is mediabunny's 0 to 1 scale: a fixed quantiser where the encoder has one, else a bitrate.
 * Measured on hardware HEVC (M3 Max, Chrome 157): the quantiser is 23 to 37 % smaller than a bitrate at equal VMAF.
 * The returned type names the codecs written.
 */
export async function convertVideo(
	file: Blob,
	container: Container,
	codecs: VideoCodec[] | 'copy',
	quality: number,
	onProgress: Progress,
	signal: AbortSignal,
): Promise<Blob> {
	const input = open(file);
	try {
		return await toContainer(
			input,
			container,
			codecs,
			quality,
			onProgress,
			signal,
		);
	} finally {
		input.dispose();
	}
}

async function toContainer(
	input: Input,
	container: Container,
	codecs: VideoCodec[] | 'copy',
	quality: number,
	onProgress: Progress,
	signal: AbortSignal,
): Promise<Blob> {
	const format = new CONTAINERS[container]();
	const output = new Output({ format, target: new BufferTarget() });
	const picture = await input.getPrimaryVideoTrack();
	if (!picture) throw new Error('no video track');

	let video = {};
	let audio = {};
	if (codecs === 'copy') {
		const held: (string | null)[] = COPYABLE[container] ?? [
			...format.getSupportedVideoCodecs(),
			...format.getSupportedAudioCodecs(),
		];
		for (const track of [
			...(await input.getVideoTracks()),
			...(await input.getAudioTracks()),
		])
			if (!held.includes(track.codec))
				throw new Error(
					`${container} excludes ${track.codec ?? 'unknown'}`,
				);
	} else {
		const codec = await getFirstEncodableVideoCodec(codecs, {
			width: picture.displayWidth,
			height: picture.displayHeight,
		});
		if (!codec) throw new Error(`no ${codecs.join('/')} encoder`);
		video = {
			codec,
			forceTranscode: true,
			quality: new Quality(quality),
		};
		// quicktime cannot play opus
		if (container === 'mp4' || container === 'mov')
			audio = { codec: 'aac' };
	}

	return finish(
		await Conversion.init({
			input,
			output,
			video,
			audio,
			// preferred mode re-encodes silently
			...(codecs === 'copy' && { copy: { mode: 'forced' } }),
		}),
		output,
		onProgress,
		signal,
	);
}

/** The audio of an audio or video file in another format. `quality` is mediabunny's 0 to 1 scale and has no effect on WAV and FLAC. */
export async function convertAudio(
	file: Blob,
	target: AudioTarget,
	quality: number,
	mono: boolean,
	onProgress: Progress,
	signal: AbortSignal,
): Promise<Blob> {
	const codec = AUDIO[target][1];
	// chrome 157 lacks encoders
	if (codec === 'mp3' && !(await canEncodeAudio('mp3')))
		(await import('@mediabunny/mp3-encoder')).registerMp3Encoder();
	if (codec === 'flac' && !(await canEncodeAudio('flac')))
		(
			await import('@mediabunny/flac-encoder')
		).registerFlacEncoder();
	const input = open(file);
	try {
		return await toAudio(
			input,
			target,
			quality,
			mono,
			onProgress,
			signal,
		);
	} finally {
		input.dispose();
	}
}

async function toAudio(
	input: Input,
	target: AudioTarget,
	quality: number,
	mono: boolean,
	onProgress: Progress,
	signal: AbortSignal,
): Promise<Blob> {
	const [Format, codec] = AUDIO[target];
	const primary = await input.getPrimaryAudioTrack();
	if (!primary) throw new Error('no audio track');
	const shallow = codec === 'flac' && (await bitsOf(primary)) <= 16;
	const output = new Output({
		format: new Format(),
		target: new BufferTarget(),
	});
	return finish(
		await Conversion.init({
			input,
			output,
			video: { discard: true },
			// audio outputs: one track
			audio: (track) =>
				track.id === primary.id
					? {
							codec,
							quality: new Quality(
								quality,
							),
							...(mono && {
								numberOfChannels: 1,
							}),
							...(shallow && {
								sampleFormat:
									's16',
							}),
						}
					: { discard: true },
		}),
		output,
		onProgress,
		signal,
	);
}

/** 16 for lossy codecs */
async function bitsOf(track: InputAudioTrack): Promise<number> {
	const pcm = /^pcm-[suf](\d+)/.exec(track.codec ?? '');
	if (pcm) return Number(pcm[1]);
	if (track.codec !== 'flac') return 16;
	const info = (await track.getDecoderConfig())?.description;
	if (!info) return 16;
	const bytes = ArrayBuffer.isView(info)
		? new Uint8Array(info.buffer, info.byteOffset, info.byteLength)
		: new Uint8Array(info);
	// streaminfo, RFC 9639 8.2
	return (((bytes[20]! & 1) << 4) | (bytes[21]! >> 4)) + 1;
}

export interface Frames {
	width: number;
	height: number;
	count: number;
	/** seconds between two frames */
	interval: number;
	frames: AsyncGenerator<CanvasImageSource>;
}

/** `count` frames at even intervals over the whole video, or every 1 / `fps` seconds when `fps` is given, scaled to `width`. */
export async function videoFrames(
	file: Blob,
	width: number,
	{ count, fps }: { count?: number; fps?: number },
): Promise<Frames> {
	const input = open(file);
	try {
		return await framesOf(input, width, count, fps);
	} catch (error) {
		input.dispose();
		throw error;
	}
}

async function framesOf(
	input: Input,
	width: number,
	count: number | undefined,
	fps: number | undefined,
): Promise<Frames> {
	const track = await input.getPrimaryVideoTrack();
	if (!track) throw new Error('no video track');
	const start = await track.getFirstTimestamp();
	const duration = (await track.computeDuration()) - start;
	const total = Math.max(
		1,
		count ?? Math.floor(duration * (fps as number)),
	);
	const interval = duration / total;
	const height = Math.max(
		2,
		Math.round((width * track.displayHeight) / track.displayWidth),
	);
	const sink = new CanvasSink(track, { width, height, fit: 'fill' });
	const stamps = Array.from(
		{ length: total },
		(_, i) => start + i * interval,
	);
	return {
		width,
		height,
		count: total,
		interval,
		frames: (async function* () {
			try {
				for await (const wrapped of sink.canvasesAtTimestamps(
					stamps,
				)) {
					if (wrapped) yield wrapped.canvas;
				}
			} finally {
				input.dispose();
			}
		})(),
	};
}

// tag mime untrusted
const RASTERS: [RegExp, string][] = [
	[/^\x89PNG/, 'image/png'],
	[/^\xff\xd8\xff/, 'image/jpeg'],
	[/^GIF8/, 'image/gif'],
	[/^RIFF.{4}WEBP/s, 'image/webp'],
	[/^BM/, 'image/bmp'],
];

/** The front cover of an audio file's tags (ID3 APIC, FLAC picture, MP4 covr), else its first picture, when its bytes are PNG, JPEG, GIF, WebP or BMP; cached per file. */
export const coverOf = perFile((file: File): Promise<File | null> => {
	const input = open(file);
	return input
		.getMetadataTags()
		.then(({ images = [] }) => {
			const image =
				images.find((i) => i.kind === 'coverFront') ??
				images[0];
			if (!image) return null;
			const head = String.fromCharCode(
				...image.data.subarray(0, 12),
			);
			const found = RASTERS.find(([magic]) =>
				magic.test(head),
			);
			if (!found) return null;
			const [, type] = found;
			return new File(
				[image.data as Uint8Array<ArrayBuffer>],
				outputName(
					file.name,
					`cover.${FORMATS[type]![2]}`,
				),
				{ type },
			);
		})
		.catch(() => null)
		.finally(() => input.dispose());
});

// browsers stretch tiny delays
const FRAME_FLOOR = 0.011;
const FRAME_DEFAULT = 0.1;

/**
 * Every frame of an animated image of type `mime` as a video in `container`, each frame shown for its own duration.
 * Transparent pixels become white; `quality` is mediabunny's 0 to 1 scale.
 */
export async function animationToVideo(
	file: File,
	mime: string,
	container: 'mp4' | 'webm',
	codecs: VideoCodec[],
	quality: number,
	onProgress: Progress,
): Promise<Blob> {
	const { decoder, count } = await openFrames(file, mime);
	try {
		const first = (await decoder.decode({ frameIndex: 0 })).image;
		// encoders need even sizes
		const width = first.displayWidth + (first.displayWidth % 2);
		const height = first.displayHeight + (first.displayHeight % 2);
		first.close();
		const codec = await getFirstEncodableVideoCodec(codecs, {
			width,
			height,
		});
		if (!codec) throw new Error(`no ${codecs.join('/')} encoder`);
		const canvas = new OffscreenCanvas(width, height);
		const ctx = canvas.getContext('2d')!;
		const output = new Output({
			format: new CONTAINERS[container](),
			target: new BufferTarget(),
		});
		const source = new CanvasSource(canvas, {
			codec,
			quality: new Quality(quality),
		});
		output.addVideoTrack(source);
		try {
			await output.start();
			let time = 0;
			for (let i = 0; i < count; i++) {
				const { image } = await decoder.decode({
					frameIndex: i,
				});
				const micro = image.duration ?? 0;
				const seconds =
					micro / 1e6 < FRAME_FLOOR
						? FRAME_DEFAULT
						: micro / 1e6;
				ctx.fillStyle = '#fff';
				ctx.fillRect(0, 0, width, height);
				ctx.drawImage(image, 0, 0);
				image.close();
				await source.add(time, seconds);
				time += seconds;
				onProgress((i + 1) / count);
			}
			await output.finalize();
		} catch (error) {
			await output.cancel();
			throw error;
		}
		return new Blob([output.target.buffer!], {
			type: await typeOf(output),
		});
	} finally {
		decoder.close();
	}
}
