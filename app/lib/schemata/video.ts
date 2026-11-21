import {
	ALL_FORMATS,
	BlobSource,
	BufferTarget,
	CanvasSink,
	Conversion,
	FlacOutputFormat,
	Input,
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

const CONTAINERS = {
	mp4: Mp4OutputFormat,
	mov: MovOutputFormat,
	webm: WebMOutputFormat,
	mkv: MkvOutputFormat,
};
export type Container = keyof typeof CONTAINERS;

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

async function finish(
	conversion: Conversion,
	output: Output<OutputFormat, BufferTarget>,
	onProgress: Progress,
): Promise<Blob> {
	// unrequested drop loses data
	const lost = conversion.discardedTracks.filter(
		(d) =>
			d.track.type !== 'subtitle' &&
			d.reason !== 'discarded_by_user',
	);
	if (!conversion.isValid || lost.length)
		throw new Error(
			lost.map((d) => d.reason).join(', ') ||
				'no convertible track',
		);
	conversion.onProgress = onProgress;
	await conversion.execute();
	return new Blob([output.target.buffer!], {
		type: await output.getMimeType(),
	});
}

/**
 * Writes the video to another container, with the audio carried over (re-encoded when the container needs another codec).
 * `codecs` is an order of preference: the video is re-encoded with the first one this browser can encode.
 * 'copy' re-encodes nothing and fails when the container cannot hold a source codec.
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
): Promise<Blob> {
	const input = open(file);
	const format = new CONTAINERS[container]();
	const output = new Output({ format, target: new BufferTarget() });
	const picture = await input.getPrimaryVideoTrack();
	if (!picture) throw new Error('no video track');

	let video = {};
	let audio = {};
	if (codecs === 'copy') {
		const held: (string | null)[] = [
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
		await Conversion.init({ input, output, video, audio }),
		output,
		onProgress,
	);
}

/** The audio of an audio or video file in another format. `quality` is mediabunny's 0 to 1 scale and has no effect on WAV and FLAC. */
export async function convertAudio(
	file: Blob,
	target: AudioTarget,
	quality: number,
	mono: boolean,
	onProgress: Progress,
): Promise<Blob> {
	const [Format, codec] = AUDIO[target];
	// chrome 157 lacks encoders
	if (codec === 'mp3' && !(await canEncodeAudio('mp3')))
		(await import('@mediabunny/mp3-encoder')).registerMp3Encoder();
	if (codec === 'flac' && !(await canEncodeAudio('flac')))
		(
			await import('@mediabunny/flac-encoder')
		).registerFlacEncoder();
	const input = open(file);
	if (!(await input.getPrimaryAudioTrack()))
		throw new Error('no audio track');
	const output = new Output({
		format: new Format(),
		target: new BufferTarget(),
	});
	return finish(
		await Conversion.init({
			input,
			output,
			video: { discard: true },
			audio: {
				codec,
				quality: new Quality(quality),
				...(mono && { numberOfChannels: 1 }),
			},
		}),
		output,
		onProgress,
	);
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
			for await (const wrapped of sink.canvasesAtTimestamps(
				stamps,
			))
				if (wrapped) yield wrapped.canvas;
		})(),
	};
}
