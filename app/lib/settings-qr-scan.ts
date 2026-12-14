import { decodeSettingsQR } from 'delphitools-v2/lib/settings-qr';

/** raw text of every QR code found in the frame */
export type Detect = (frame: ImageData) => Promise<string[]>;

// not in lib.dom (TypeScript 6.0)
declare const BarcodeDetector:
	| {
			new (options: { formats: string[] }): {
				detect(
					frame: ImageData,
				): Promise<{ rawValue: string }[]>;
			};
			getSupportedFormats(): Promise<string[]>;
	  }
	| undefined;

/** bytes of the decoder download so far; total is 0 when the server sends no length */
export type DecoderProgress = (loaded: number, total: number) => void;

let zxing: Promise<Detect> | undefined;
let picked: Promise<Detect> | undefined;
let report: DecoderProgress | undefined;
let zxingLoaded = false;

/** percent done, or null when the total is unknown or wrong (content-length of a compressed body) */
export function progressShare(loaded: number, total: number): number | null {
	if (!total || loaded > total) return null;
	return Math.round((100 * loaded) / total);
}

/** the body as bytes, reporting each chunk */
export async function readWithProgress(
	response: Response,
	onProgress?: DecoderProgress,
): Promise<ArrayBuffer> {
	if (!response.ok || !response.body)
		throw new Error(`decoder ${response.status}`);
	// a compressed body's content-length counts compressed bytes, not the ones read here
	const encoding = response.headers.get('content-encoding');
	const total =
		encoding && encoding !== 'identity'
			? 0
			: Number(response.headers.get('content-length')) || 0;
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let loaded = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		loaded += value.length;
		onProgress?.(loaded, total);
	}
	return new Blob(chunks as BlobPart[]).arrayBuffer();
}

/** zxing-wasm reader, loaded on first call; the wasm is served from this origin, never the jsDelivr default */
export function zxingDecoder(onProgress?: DecoderProgress): Promise<Detect> {
	if (onProgress) report = onProgress;
	zxing ??= Promise.all([
		import('zxing-wasm/reader'),
		import('zxing-wasm/reader/zxing_reader.wasm?url'),
	]).then(
		async ([
			{ prepareZXingModule, readBarcodes },
			{ default: url },
		]) => {
			const wasmBinary = await readWithProgress(
				await fetch(url),
				(loaded, total) => report?.(loaded, total),
			);
			await prepareZXingModule({
				overrides: {
					wasmBinary,
					locateFile: (
						path: string,
						prefix: string,
					) =>
						path.endsWith('.wasm')
							? url
							: prefix + path,
				},
				fireImmediately: true,
			});
			zxingLoaded = true;
			return async (frame: ImageData) =>
				(
					await readBarcodes(frame, {
						formats: ['QRCode'],
						tryHarder: true,
					})
				).map((r) => r.text);
		},
	);
	return zxing;
}

async function nativeDecoder(): Promise<Detect | undefined> {
	if (typeof BarcodeDetector === 'undefined') return undefined;
	const formats = await BarcodeDetector.getSupportedFormats();
	if (!formats.includes('qr_code')) return undefined;
	const detector = new BarcodeDetector({ formats: ['qr_code'] });
	return async (frame) =>
		(await detector.detect(frame)).map((r) => r.rawValue);
}

/** native BarcodeDetector where it reads QR, else zxing-wasm; onProgress only fires for the zxing download */
export function loadDecoder(onProgress?: DecoderProgress): Promise<Detect> {
	if (onProgress) report = onProgress;
	picked ??= nativeDecoder()
		.then((native) => native ?? zxingDecoder())
		.catch((error: unknown) => {
			// a failed download can be retried
			zxing = picked = undefined;
			throw error;
		});
	return picked;
}

/** true where BarcodeDetector reads QR, so there is no decoder to download */
export async function nativeQR(): Promise<boolean> {
	return (await nativeDecoder()) !== undefined;
}

/** true once the zxing decoder has finished loading in this page */
export const zxingReady = (): boolean => zxingLoaded;

async function firstSettings(texts: string[]): Promise<string | null> {
	for (const text of texts) {
		const json = await decodeSettingsQR(text);
		if (json !== null) return json;
	}
	return null;
}

function context(width: number, height: number) {
	return new OffscreenCanvas(width, height).getContext('2d', {
		willReadFrequently: true,
	})!;
}

export function startCamera(): Promise<MediaStream> {
	return navigator.mediaDevices.getUserMedia({
		audio: false,
		video: {
			facingMode: { ideal: 'environment' },
			// v31 has 141 modules; 720p leaves about 3 px a module
			width: { ideal: 1920 },
			height: { ideal: 1080 },
		},
	});
}

export function stopCamera(stream: MediaStream): void {
	for (const track of stream.getTracks()) track.stop();
}

function nextFrame(signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		const stop = () => {
			cancelAnimationFrame(id);
			reject(signal.reason as Error);
		};
		const id = requestAnimationFrame(() => {
			signal.removeEventListener('abort', stop);
			resolve();
		});
		signal.addEventListener('abort', stop, { once: true });
	});
}

/** export JSON from the first settings QR in view; QR codes that are not settings payloads are skipped; rejects with signal.reason on abort */
export async function scanSettingsFromVideo(
	video: HTMLVideoElement,
	signal: AbortSignal,
	detect: Detect | Promise<Detect> = loadDecoder(),
): Promise<string> {
	signal.throwIfAborted();
	const read = await detect;
	let ctx: OffscreenCanvasRenderingContext2D | undefined;
	try {
		for (;;) {
			signal.throwIfAborted();
			await nextFrame(signal);
			const { videoWidth: w, videoHeight: h } = video;
			if (!w || !h) continue;
			if (ctx?.canvas.width !== w || ctx.canvas.height !== h)
				ctx = context(w, h);
			ctx.drawImage(video, 0, 0);
			const json = await firstSettings(
				await read(ctx.getImageData(0, 0, w, h)),
			);
			signal.throwIfAborted();
			if (json !== null) return json;
		}
	} finally {
		if (ctx) ctx.canvas.width = ctx.canvas.height = 0;
	}
}

// 12 MP photos scale down; a v31 code over half the frame keeps about 7 px a module
const MAX_SIDE = 2048;

/** export JSON from a photo or screenshot, null when it holds no settings QR */
export async function decodeSettingsFromImage(
	file: Blob,
	detect: Detect | Promise<Detect> = loadDecoder(),
): Promise<string | null> {
	const read = await detect;
	const probe = await createImageBitmap(file);
	const scale = Math.min(
		1,
		MAX_SIDE / Math.max(probe.width, probe.height),
	);
	const width = Math.round(probe.width * scale);
	const height = Math.round(probe.height * scale);
	probe.close();
	const bitmap = await createImageBitmap(file, {
		resizeWidth: width,
		resizeHeight: height,
		resizeQuality: 'high',
	});
	const ctx = context(width, height);
	ctx.drawImage(bitmap, 0, 0);
	bitmap.close();
	const frame = ctx.getImageData(0, 0, width, height);
	ctx.canvas.width = ctx.canvas.height = 0;
	return firstSettings(await read(frame));
}
