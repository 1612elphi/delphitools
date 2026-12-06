import type { Progress } from './convert';
import { breathe, stopping } from './shared';

/** Draws frame `i` of `frames` onto the canvas. */
export type Draw = (i: number) => void;

export async function encodeVideo(
	canvas: OffscreenCanvas,
	frames: number,
	fps: number,
	container: 'mp4' | 'webm',
	draw: Draw,
	progress: Progress,
	signal: AbortSignal,
): Promise<Blob> {
	const {
		BufferTarget,
		CanvasSource,
		Mp4OutputFormat,
		Output,
		QUALITY_HIGH,
		WebMOutputFormat,
		getFirstEncodableVideoCodec,
	} = await import('mediabunny');
	const format =
		container === 'mp4'
			? new Mp4OutputFormat()
			: new WebMOutputFormat();
	const codec = await getFirstEncodableVideoCodec(
		format.getSupportedVideoCodecs(),
		{ width: canvas.width, height: canvas.height },
	);
	if (!codec) throw new Error('no video encoder');
	const target = new BufferTarget();
	const output = new Output({ format, target });
	const source = new CanvasSource(canvas, {
		codec,
		bitrate: QUALITY_HIGH,
	});
	output.addVideoTrack(source, { frameRate: fps });
	try {
		const stop = () => void output.cancel();
		await stopping(signal, stop, output.start());
		for (let i = 0; i < frames; i++) {
			signal.throwIfAborted();
			draw(i);
			await stopping(
				signal,
				stop,
				source.add(i / fps, 1 / fps),
			);
			progress((i + 1) / frames);
			await breathe();
		}
		await stopping(signal, stop, output.finalize());
	} catch (error) {
		await output.cancel();
		throw error;
	}
	return new Blob([target.buffer!], { type: format.mimeType });
}

export async function encodeGif(
	canvas: OffscreenCanvas,
	frames: number,
	fps: number,
	draw: Draw,
	progress: Progress,
	signal: AbortSignal,
): Promise<Blob> {
	const { AnimatedGifEncoder } = await import('delphitools-v2/lib/gif');
	const { width, height } = canvas;
	const flat = new OffscreenCanvas(width, height).getContext('2d', {
		willReadFrequently: true,
	})!;
	const gif = new AnimatedGifEncoder(width, height);
	// gif delays: centiseconds
	const at = (i: number) => Math.round((i * 100) / fps);
	for (let i = 0; i < frames; i++) {
		signal.throwIfAborted();
		draw(i);
		flat.drawImage(canvas, 0, 0);
		gif.addFrame(
			flat.getImageData(0, 0, width, height).data,
			(at(i + 1) - at(i)) * 10,
		);
		progress((i + 1) / frames);
		await breathe();
	}
	return new Blob([gif.finish()], { type: 'image/gif' });
}
