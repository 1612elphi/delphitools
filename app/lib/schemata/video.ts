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
	type InputVideoTrack,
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

export interface VideoOptions {
	/** mediabunny's 0 to 1 scale: a fixed quantiser where the encoder has one, else a bitrate */
	quality: number;
	/** largest short side in pixels; smaller videos keep their size */
	shortSide?: number;
	/** largest output in bytes, reached by searching the quantiser; replaces `quality` */
	bytes?: number;
	/** audio re-encode in bits/s, or null to drop the audio; unset keeps the default handling */
	audio?: number | null;
}

/** what `fit` throws when nothing fits the target, at any quantiser */
export const TOO_SMALL = 'target too small';

// fit audio, bits/s
const FIT_AUDIO = 96_000;
const FIT_FLOOR = 50_000;
// mp4 index and headers
const FIT_OVERHEAD = 0.98;
const FIT_TRIES = 4;
// accepted when this full
const FIT_LOW = 0.85;
// packets for bitrate estimate
const FIT_SAMPLE = 2000;
// halving measured avc/hevc only
const H26X = { min: 10, max: 51, start: 26, halving: 6 };
const VPX = { min: 40, max: 255, start: 128, halving: 24 };
// chromium <145: vp9 0–63
const VP9_OLD = { min: 10, max: 63, start: 32, halving: 6 };
const chromium = Number(
	/Chrom(?:e|ium)\/(\d+)/.exec(
		globalThis.navigator?.userAgent ?? '',
	)?.[1] ?? Infinity,
);
const QUANTISERS: Partial<Record<VideoCodec, typeof H26X>> = {
	avc: H26X,
	hevc: H26X,
	vp9: chromium < 145 ? VP9_OLD : VPX,
	av1: VPX,
};

/**
 * Writes the video to another container, with the audio carried over (re-encoded when the container needs another codec).
 * `codecs` is an order of preference: the video is re-encoded with the first one this browser can encode.
 * 'copy' re-encodes nothing and fails when a source codec is outside what mainstream players read from the container (`COPYABLE`).
 * Measured on hardware HEVC (M3 Max, Chrome 157): the quantiser is 23 to 37 % smaller than a bitrate at equal VMAF.
 * A re-encode in the source codec that comes out larger than the file, without a resize, is replaced by a copy where the container takes the source codecs.
 * The returned type names the codecs written.
 */
export async function convertVideo(
	file: Blob,
	container: Container,
	codecs: VideoCodec[] | 'copy',
	options: VideoOptions,
	onProgress: Progress,
	signal: AbortSignal,
): Promise<Blob> {
	const input = open(file);
	try {
		if (codecs === 'copy') {
			if (options.shortSide || options.bytes)
				throw new Error('copy keeps size');
			return await toContainer(
				input,
				container,
				'copy',
				{},
				onProgress,
				signal,
			);
		}
		const picture = await input.getPrimaryVideoTrack();
		if (!picture) throw new Error('no video track');
		const size = scaled(picture, options.shortSide);
		const codec = await getFirstEncodableVideoCodec(codecs, {
			width: size.width ?? picture.displayWidth,
			height: size.height ?? picture.displayHeight,
		});
		if (!codec) throw new Error(`no ${codecs.join('/')} encoder`);
		const encode = (
			quality: Quality,
			audioBits?: number | null,
			progress = onProgress,
		) =>
			toContainer(
				input,
				container,
				codec,
				{ ...size, quality, audioBits },
				progress,
				signal,
			);
		if (options.bytes)
			return await fit(
				input,
				container,
				codec,
				options.bytes,
				options.audio,
				encode,
				onProgress,
			);
		const blob = await encode(
			new Quality(options.quality),
			options.audio,
		);
		// a copy would bring back the source audio
		if (
			blob.size < file.size ||
			size.width ||
			size.height ||
			picture.codec !== codec ||
			options.audio !== undefined
		)
			return blob;
		return await toContainer(
			input,
			container,
			'copy',
			{},
			onProgress,
			signal,
		).catch(() => blob);
	} finally {
		input.dispose();
	}
}

// mediabunny rounds to even
function scaled(
	picture: InputVideoTrack,
	shortSide: number | undefined,
): { width?: number; height?: number } {
	const { displayWidth: width, displayHeight: height } = picture;
	if (!shortSide || Math.min(width, height) <= shortSide) return {};
	return width >= height ? { height: shortSide } : { width: shortSide };
}

// log size linear in quantiser
async function fit(
	input: Input,
	container: Container,
	codec: VideoCodec,
	bytes: number,
	audio: number | null | undefined,
	encode: (
		quality: Quality,
		audioBits: number | null | undefined,
		progress: Progress,
	) => Promise<Blob>,
	onProgress: Progress,
): Promise<Blob> {
	const seconds = await input.computeDuration();
	const sound = await input.getPrimaryAudioTrack();
	// linux chrome lacks aac
	const audioBits = !sound
		? undefined
		: audio !== undefined
			? audio
			: (await canEncodeAudio(audioCodecOf(container), {
						numberOfChannels:
							sound.numberOfChannels,
						sampleRate: sound.sampleRate,
						quality: new Quality({
							bitrate: FIT_AUDIO,
						}),
				  }))
				? FIT_AUDIO
				: undefined;
	const audioCost =
		sound && audioBits !== null
			? (audioBits ??
				(await sound.computePacketStats(FIT_SAMPLE))
					.averageBitrate)
			: 0;
	// fallback without quantiser mode
	const bitrate = Math.round(
		(bytes * 8 * FIT_OVERHEAD) / seconds - audioCost,
	);
	if (!(seconds > 0) || !(bitrate >= FIT_FLOOR))
		throw new Error(TOO_SMALL);
	const scale = QUANTISERS[codec]!;
	const aim = (bytes * (1 + FIT_LOW)) / 2;
	let over = scale.min - 1;
	let under = scale.max + 1;
	let best: Blob | undefined;
	let previous: { q: number; size: number } | undefined;
	let q = scale.start;
	for (let i = 0; i < FIT_TRIES; i++) {
		const blob = await encode(
			new Quality({ quantizer: q, bitrate }),
			audioBits,
			(f) => onProgress((i + f) / FIT_TRIES),
		);
		if (blob.size <= bytes) {
			if (blob.size >= bytes * FIT_LOW) return blob;
			under = q;
			if (!best || blob.size > best.size) best = blob;
		} else over = q;
		// bitrate fallback: sizes equal
		if (previous?.size === blob.size) break;
		const slope = previous
			? (Math.log2(previous.size) - Math.log2(blob.size)) /
				(q - previous.q)
			: 0;
		previous = { q, size: blob.size };
		const next = Math.round(
			q +
				Math.log2(blob.size / aim) /
					(slope > 0 ? slope : 1 / scale.halving),
		);
		const clamped = Math.min(Math.max(next, over + 1), under - 1);
		if (clamped <= over || clamped >= under || clamped === q) break;
		q = clamped;
	}
	if (!best) throw new Error(TOO_SMALL);
	return best;
}

// quicktime cannot play opus
const audioCodecOf = (container: Container) =>
	container === 'mp4' || container === 'mov' ? 'aac' : 'opus';

interface Encoding {
	width?: number;
	height?: number;
	quality?: Quality;
	/** audio re-encode bitrate; null drops the audio */
	audioBits?: number | null;
}

async function toContainer(
	input: Input,
	container: Container,
	codec: VideoCodec | 'copy',
	encoding: Encoding,
	onProgress: Progress,
	signal: AbortSignal,
): Promise<Blob> {
	const format = new CONTAINERS[container]();
	const output = new Output({ format, target: new BufferTarget() });

	let video = {};
	let audio = {};
	if (codec === 'copy') {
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
		const { width, height, quality, audioBits } = encoding;
		video = { codec, forceTranscode: true, width, height, quality };
		if (audioBits === null) audio = { discard: true };
		else if (audioBits)
			audio = {
				codec: audioCodecOf(container),
				forceTranscode: true,
				quality: new Quality({ bitrate: audioBits }),
			};
		else if (audioCodecOf(container) === 'aac')
			audio = { codec: 'aac' };
	}

	return finish(
		await Conversion.init({
			input,
			output,
			video,
			audio,
			// preferred mode re-encodes silently
			...(codec === 'copy' && { copy: { mode: 'forced' } }),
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
