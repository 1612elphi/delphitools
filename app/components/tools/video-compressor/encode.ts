import type { InputTrack } from 'mediabunny';
import { loadMediabunny, openInput } from 'delphitools-v2/lib/media-probe';

export const CODECS = [
	{ id: 'avc', label: 'H.264' },
	{ id: 'hevc', label: 'HEVC' },
	{ id: 'av1', label: 'AV1' },
] as const;
export type Codec = (typeof CODECS)[number]['id'];
export type QualityLevel = 'low' | 'medium' | 'high';

export interface CompressOptions {
	codec: Codec;
	width: number;
	height: number;
	/** Bits per second, or a quality level without a size target. */
	video: number | QualityLevel;
	/** Bits per second; null drops the audio. */
	audio: number | null;
	signal: AbortSignal;
	onProgress: (fraction: number) => void;
}

export async function encodable(
	width: number,
	height: number,
): Promise<{ codecs: Set<Codec>; aac: boolean }> {
	if (!('VideoEncoder' in globalThis))
		return { codecs: new Set(), aac: false };
	const m = await loadMediabunny();
	const [aac, ...answers] = await Promise.all([
		m.canEncodeAudio('aac'),
		...CODECS.map((c) => m.canEncodeVideo(c.id, { width, height })),
	]);
	return {
		codecs: new Set(
			CODECS.filter((_, i) => answers[i]).map((c) => c.id),
		),
		aac,
	};
}

/** Average bitrates from packet stats; video null when unknown. */
export async function sourceRates(
	file: File,
): Promise<{ video: number | null; audio: number }> {
	const m = await loadMediabunny();
	const input = openInput(m, file);
	const rate = async (track: InputTrack | null) => {
		try {
			return track
				? (await track.computePacketStats())
						.averageBitrate
				: 0;
		} catch {
			return 0;
		}
	};
	const [video, audio] = await Promise.all([
		input.getPrimaryVideoTrack().then(rate),
		input.getPrimaryAudioTrack().then(rate),
	]);
	return { video: video > 0 ? video : null, audio };
}

export async function compressVideo(
	file: File,
	options: CompressOptions,
): Promise<Blob> {
	const m = await loadMediabunny();
	const format = new m.Mp4OutputFormat();
	const output = new m.Output({ format, target: new m.BufferTarget() });
	const quality =
		typeof options.video === 'number'
			? new m.Quality({
					bitrate: options.video,
					bitrateMode: 'constant',
				})
			: new m.Quality(options.video);
	const conversion = await m.Conversion.init({
		input: openInput(m, file),
		output,
		video: {
			codec: options.codec,
			width: options.width,
			height: options.height,
			fit: 'fill',
			quality,
			forceTranscode: true,
		},
		audio:
			options.audio === null
				? { discard: true }
				: {
						codec: 'aac',
						quality: new m.Quality({
							bitrate: options.audio,
						}),
						forceTranscode: true,
					},
		showWarnings: false,
	});
	if (!conversion.isValid)
		throw new Error(
			`compress-invalid: ${conversion.discardedTracks.map((d) => d.reason).join(', ')}`,
		);
	const { signal } = options;
	signal.throwIfAborted();
	conversion.onProgress = options.onProgress;
	signal.addEventListener('abort', () => void conversion.cancel(), {
		once: true,
	});
	try {
		await conversion.execute();
	} catch (error) {
		signal.throwIfAborted();
		throw error;
	}
	signal.throwIfAborted();
	const buffer = output.target.buffer;
	if (!buffer) throw new Error('compress-empty');
	return new Blob([buffer], { type: format.mimeType });
}
