import { decodeImage } from 'delphitools-v2/lib/decode-image';
import { pinSvgSize } from 'delphitools-v2/lib/svg-size';
import type { IMagickImage } from '@imagemagick/magick-wasm';
import type { Conversion, Progress, Setting, Values } from './convert';
import type { Identity } from './identify';
import { embedded, pngHead, pngText, type Embedded } from './image-meta';
import { jpegFileEnd, pngFileEnd } from './polyglot';
import {
	compression,
	openFrames,
	perFile,
	pngFrames,
	stopping,
	type Preset,
} from './shared';
import { safeSvg } from './svg-safe';

const isImage = (identity: Identity) => identity.kind === 'image';

let magick: Promise<typeof import('@imagemagick/magick-wasm')> | null = null;

function loadMagick() {
	magick ??= import('@imagemagick/magick-wasm')
		.then(async (m) => {
			await m.initializeImageMagick(
				new URL('/magick/magick.wasm', location.origin),
			);
			return m;
		})
		.catch((error: unknown) => {
			magick = null;
			throw error;
		});
	return magick;
}

async function decodeWide(file: File, mime: string): Promise<ImageBitmap> {
	const { ImageMagick, MagickFormat } = await loadMagick();
	const bytes = new Uint8Array(await file.arrayBuffer());
	const read = (image: IMagickImage) => {
		image.autoOrient();
		image.depth = 8;
		return image.write(
			MagickFormat.Rgba,
			(data) =>
				new ImageData(
					new Uint8ClampedArray(data),
					image.width,
					image.height,
				),
		);
	};
	// targa lacks a signature
	const pixels = mime.includes('tga')
		? ImageMagick.read(bytes, MagickFormat.Tga, read)
		: ImageMagick.read(bytes, read);
	return createImageBitmap(pixels);
}

const SVG = 'image/svg+xml';
// rasterised svg longer side
const SVG_EDGE = 2048;

const ANIMATABLE = ['image/gif', 'image/apng', 'image/webp', 'image/avif'];
export const animatable = (identity: Identity) =>
	ANIMATABLE.includes(identity.mime);

// vp8x flag, avis brand
async function mayAnimate(file: File, identity: Identity) {
	const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
	const text = String.fromCharCode(...head);
	if (identity.mime === 'image/webp')
		return text.slice(12, 16) === 'VP8X' && !!(head[20]! & 2);
	if (identity.mime === 'image/avif')
		return text
			.slice(8, new DataView(head.buffer).getUint32(0))
			.includes('avis');
	return true;
}

const countFrames = perFile(
	async (file: File, identity: Identity): Promise<number> => {
		if (!(await mayAnimate(file, identity))) return 1;
		const { decoder, count } = await openFrames(
			file,
			identity.mime,
		);
		decoder.close();
		return count;
	},
);

export const frameCount = (file: File, identity: Identity) =>
	!animatable(identity) || !('ImageDecoder' in globalThis)
		? Promise.resolve(1)
		: countFrames(file, identity).catch(() => 1);

export const isAnimated = async (file: File, identity: Identity) =>
	(await frameCount(file, identity)) > 1;

async function frameAt(
	file: File,
	identity: Identity,
	index: number,
): Promise<ImageBitmap> {
	const { decoder, count } = await openFrames(file, identity.mime);
	try {
		const { image } = await decoder.decode({
			frameIndex: Math.min(index, count - 1),
		});
		const bitmap = await createImageBitmap(image);
		image.close();
		return bitmap;
	} finally {
		decoder.close();
	}
}

const ENDS: Record<string, (file: File) => Promise<number>> = {
	'image/jpeg': jpegFileEnd,
	'image/png': pngFileEnd,
	'image/apng': pngFileEnd,
};

// chrome canvas limits
const MAX_SIDE = 32767;
const MAX_PIXELS = 16384 * 16384;

function canvasOf(width: number, height: number): OffscreenCanvas {
	if (Math.max(width, height) > MAX_SIDE || width * height > MAX_PIXELS)
		throw new Error('image too large');
	return new OffscreenCanvas(width, height);
}

/** `frame` counts from 1 */
async function decode(
	file: File,
	identity: Identity,
	frame = 1,
): Promise<ImageBitmap> {
	if (frame > 1) return frameAt(file, identity, frame - 1);
	// browsers paint partial images
	const end = ENDS[identity.mime];
	if (end && (await end(file)) < 0) throw new Error('truncated image');
	try {
		// scripts and foreignObject taint
		const safe =
			identity.mime === SVG && safeSvg(await file.text());
		// createImageBitmap rejects unsized svg
		const sized = safe ? pinSvgSize(safe, SVG_EDGE) : null;
		// svg needs its type
		const blob = new Blob([sized ?? file], { type: identity.mime });
		// workers lack <img>
		return await (typeof Image === 'undefined'
			? createImageBitmap(blob, {
					imageOrientation: 'from-image',
				})
			: decodeImage(blob));
	} catch {
		return decodeWide(file, identity.mime).catch(
			(cause: unknown) => {
				throw new Error('unreadable image', { cause });
			},
		);
	}
}

const SMOOTHING: ImageSmoothingQuality[] = ['low', 'medium', 'high'];

function draw(
	bitmap: ImageBitmap,
	width: number,
	height: number,
	smoothing: number,
	matte: boolean,
): OffscreenCanvas {
	const canvas = canvasOf(width, height);
	const ctx = canvas.getContext('2d')!;
	ctx.imageSmoothingQuality = SMOOTHING[smoothing]!;
	if (matte) {
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, width, height);
	}
	const k = Math.min(width / bitmap.width, height / bitmap.height);
	const w = bitmap.width * k;
	const h = bitmap.height * k;
	ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
	return canvas;
}

function pixelsOf(canvas: OffscreenCanvas): ImageData {
	return canvas
		.getContext('2d')!
		.getImageData(0, 0, canvas.width, canvas.height);
}

async function canvasBlob(
	canvas: OffscreenCanvas,
	mime: string,
	quality: number,
): Promise<Blob> {
	const blob = await canvas.convertToBlob({
		type: mime,
		quality: quality / 100,
	});
	// unsupported types become png
	if (blob.type !== mime) throw new Error('encoder unavailable');
	return blob;
}

type Encode = (
	canvas: OffscreenCanvas,
	quality: number,
	values: Values,
	signal: AbortSignal,
) => Promise<Blob>;

const QUALITY: Setting = {
	id: 'quality',
	label: 'Quality',
	type: 'slider',
	min: 1,
	max: 100,
	step: 1,
	initial: 90,
};
const QUALITY_PRESETS = compression(
	{ quality: 90 },
	{ quality: 75 },
	{ quality: 50 },
);
const SCALE: Setting = {
	id: 'scale',
	label: 'Scale',
	type: 'slider',
	min: 10,
	max: 100,
	step: 5,
	initial: 100,
	unit: '%',
	nerd: true,
};
const SMOOTH: Setting = {
	id: 'smoothing',
	label: 'Smoothing',
	type: 'choice',
	items: ['Low', 'Medium', 'High'],
	initial: 2,
	nerd: true,
};

interface Target {
	id: string;
	label: string;
	/* first is output type */
	mimes: string[];
	lossy?: boolean;
	matte?: boolean;
	extra?: Setting[];
	presets?: Preset[];
	/** engine keeps all frames */
	animate?: Animated;
	encode: Encode;
}

type Animated = 'Gif' | 'WebP' | 'Avif' | 'Jxl';

async function fromPixels({ data, width, height }: ImageData) {
	const m = await loadMagick();
	return m.MagickImage.create(
		data,
		new m.MagickReadSettings({
			format: m.MagickFormat.Rgba,
			width,
			height,
		}),
	);
}

const viaMagick =
	(format: Animated, mime: string): Encode =>
	async (canvas, quality) => {
		const { MagickFormat } = await loadMagick();
		const image = await fromPixels(pixelsOf(canvas));
		image.quality = quality;
		try {
			return image.write(
				MagickFormat[format],
				(data) =>
					new Blob([data.slice()], {
						type: mime,
					}),
			);
		} finally {
			image.dispose();
		}
	};

async function animation(
	file: File,
	identity: Identity,
	values: Values,
	progress: Progress,
	signal: AbortSignal,
	format: Animated,
	mime: string,
): Promise<Blob> {
	const { MagickImageCollection, MagickFormat } = await loadMagick();
	const { decoder, count } = await openFrames(file, identity.mime);
	const k = (values['scale'] as number) / 100;
	const collection = MagickImageCollection.create();
	try {
		for (let i = 0; i < count; i++) {
			signal.throwIfAborted();
			const { image } = await decoder.decode({
				frameIndex: i,
			});
			const bitmap = await createImageBitmap(image);
			const frame = await fromPixels(
				pixelsOf(
					draw(
						bitmap,
						Math.max(
							1,
							Math.round(
								bitmap.width *
									k,
							),
						),
						Math.max(
							1,
							Math.round(
								bitmap.height *
									k,
							),
						),
						values['smoothing'] as number,
						false,
					),
				),
			);
			bitmap.close();
			// microseconds to centiseconds
			frame.animationDelay = Math.round(
				(image.duration ?? 1e5) / 1e4,
			);
			frame.animationIterations = 0;
			frame.quality = (values['quality'] as number) ?? 100;
			image.close();
			collection.push(frame);
			progress((0.9 * (i + 1)) / count);
		}
		signal.throwIfAborted();
		// magick write is synchronous
		return collection.write(
			MagickFormat[format],
			(data) => new Blob([data.slice()], { type: mime }),
		);
	} finally {
		collection.dispose();
		decoder.close();
	}
}

const FRAME: Setting = {
	id: 'frame',
	label: 'Frame',
	type: 'number',
	min: 1,
	max: 999,
	step: 1,
	initial: 1,
};

function byFrames(
	still: Conversion,
	animated?: Pick<Conversion, 'output' | 'run' | 'settings' | 'presets'>,
): Conversion[] {
	return [
		{
			...still,
			check: async (file, identity) =>
				!(await isAnimated(file, identity)),
		},
		{
			...still,
			id: `${still.id}-animated`,
			accepts: (identity) =>
				animatable(identity) && still.accepts(identity),
			check: isAnimated,
			bounds: async (file, identity) => ({
				frame: {
					max: await frameCount(file, identity),
				},
			}),
			settings: [FRAME, ...still.settings],
			...animated,
		},
	];
}

function raster(target: Target): Conversion[] {
	const { animate } = target;
	const still: Conversion = {
		id: target.id,
		label: target.label,
		ext: target.id,
		output: {
			mime: target.mimes[0]!,
			lossy: target.lossy || target.id === 'gif',
		},
		accepts: (identity) =>
			isImage(identity) &&
			!target.mimes.includes(identity.mime),
		settings: [
			...(target.lossy ? [QUALITY] : []),
			SCALE,
			...(target.extra ?? []),
			SMOOTH,
		],
		presets:
			target.presets ??
			(target.lossy ? QUALITY_PRESETS : undefined),
		async run(file, identity, values, progress, signal) {
			const bitmap = await decode(
				file,
				identity,
				values['frame'] as number | undefined,
			);
			signal.throwIfAborted();
			progress(0.3);
			const k = (values['scale'] as number) / 100;
			const canvas = draw(
				bitmap,
				Math.max(1, Math.round(bitmap.width * k)),
				Math.max(1, Math.round(bitmap.height * k)),
				values['smoothing'] as number,
				!!target.matte,
			);
			bitmap.close();
			progress(0.6);
			return target.encode(
				canvas,
				(values['quality'] as number) ?? 100,
				values,
				signal,
			);
		},
	};
	return byFrames(
		still,
		animate && {
			output: { ...still.output!, animated: true },
			// gif frames: lossless smaller
			presets: animate === 'WebP' ? undefined : still.presets,
			settings:
				animate === 'WebP'
					? still.settings.filter(
							(s) => s !== QUALITY,
						)
					: still.settings,
			run: (file, identity, values, progress, signal) =>
				animation(
					file,
					identity,
					values,
					progress,
					signal,
					animate,
					target.mimes[0]!,
				),
		},
	);
}

const viaCanvas =
	(mime: string): Encode =>
	(canvas, quality) =>
		canvasBlob(canvas, mime, quality);

const viaWorker =
	(format: 'avif' | 'jxl'): Encode =>
	async (canvas, quality, _values, signal) => {
		const { compressImageData, stopCompression } =
			await import('delphitools-v2/lib/image-compress');
		signal.throwIfAborted();
		return stopping(
			signal,
			() => stopCompression(signal.reason),
			compressImageData(pixelsOf(canvas), format, {
				quality,
			}),
		);
	};

const ICO_SIZES = [16, 32, 48, 256];

const ico: Conversion = {
	id: 'ico',
	label: 'ICO',
	ext: 'ico',
	output: { mime: 'image/vnd.microsoft.icon', lossy: true },
	accepts: (identity) =>
		isImage(identity) &&
		identity.mime !== 'image/vnd.microsoft.icon',
	settings: [SMOOTH],
	async run(file, identity, values, progress, signal) {
		const { buildIco } = await import('delphitools-v2/lib/ico');
		const bitmap = await decode(
			file,
			identity,
			values['frame'] as number | undefined,
		);
		signal.throwIfAborted();
		progress(0.3);
		// ico frame limit 256
		const frames = await Promise.all(
			ICO_SIZES.map(async (size) => {
				const png = await canvasBlob(
					draw(
						bitmap,
						size,
						size,
						values['smoothing'] as number,
						false,
					),
					'image/png',
					100,
				);
				return {
					size,
					data: new Uint8Array(
						await png.arrayBuffer(),
					),
				};
			}),
		);
		bitmap.close();
		return new Blob([buildIco(frames)], {
			type: 'image/vnd.microsoft.icon',
		});
	},
};

const TARGETS: Target[] = [
	{
		id: 'png',
		label: 'PNG',
		mimes: ['image/png'],
		encode: viaCanvas('image/png'),
	},
	{
		id: 'jpg',
		label: 'JPEG',
		mimes: ['image/jpeg'],
		lossy: true,
		matte: true,
		encode: viaCanvas('image/jpeg'),
	},
	{
		id: 'webp',
		label: 'WebP',
		mimes: ['image/webp'],
		lossy: true,
		animate: 'WebP',
		encode: viaCanvas('image/webp'),
	},
	{
		id: 'gif',
		label: 'GIF',
		mimes: ['image/gif'],
		animate: 'Gif',
		encode: viaMagick('Gif', 'image/gif'),
	},
	{
		id: 'avif',
		label: 'AVIF',
		mimes: ['image/avif'],
		lossy: true,
		animate: 'Avif',
		encode: viaWorker('avif'),
	},
	{
		id: 'jxl',
		label: 'JPEG XL',
		mimes: ['image/jxl'],
		lossy: true,
		animate: 'Jxl',
		encode: viaWorker('jxl'),
	},
	{
		id: 'tiff',
		label: 'TIFF',
		mimes: ['image/tiff'],
		async encode(canvas) {
			const { encodeTiff } =
				await import('delphitools-v2/lib/tiff');
			const { data, width, height } = pixelsOf(canvas);
			return new Blob([encodeTiff(data, width, height)], {
				type: 'image/tiff',
			});
		},
	},
	{
		id: 'pdf',
		label: 'PDF',
		mimes: ['application/pdf'],
		presets: compression(
			{ lossless: true },
			{ lossless: false, quality: 75 },
			{ lossless: false, quality: 50 },
		),
		extra: [
			{ ...QUALITY, offWhen: 'lossless' },
			{
				id: 'lossless',
				label: 'Lossless',
				type: 'switch',
				initial: false,
			},
			{
				id: 'dpi',
				label: 'Resolution',
				type: 'number',
				min: 72,
				max: 600,
				step: 1,
				initial: 96,
				unit: 'dpi',
				nerd: true,
			},
		],
		async encode(canvas, quality, values) {
			const { PDFDocument } = await import('pdf-lib');
			const doc = await PDFDocument.create();
			let picture;
			if (values['lossless']) {
				const png = await canvasBlob(
					canvas,
					'image/png',
					100,
				);
				picture = await doc.embedPng(
					await png.arrayBuffer(),
				);
			} else {
				// jpeg has no alpha
				const flat = canvasOf(
					canvas.width,
					canvas.height,
				);
				const ctx = flat.getContext('2d')!;
				ctx.fillStyle = '#fff';
				ctx.fillRect(0, 0, flat.width, flat.height);
				ctx.drawImage(canvas, 0, 0);
				const jpeg = await canvasBlob(
					flat,
					'image/jpeg',
					quality,
				);
				picture = await doc.embedJpg(
					await jpeg.arrayBuffer(),
				);
			}
			const k = 72 / (values['dpi'] as number);
			const width = canvas.width * k;
			const height = canvas.height * k;
			doc.addPage([width, height]).drawImage(picture, {
				x: 0,
				y: 0,
				width,
				height,
			});
			const bytes = await doc.save();
			return new Blob([bytes.slice().buffer], {
				type: 'application/pdf',
			});
		},
	},
];

function plain(value: unknown): unknown {
	if (value instanceof Date) return value.toISOString();
	if (ArrayBuffer.isView(value))
		return Array.from(value as Uint8Array).slice(0, 64);
	return value;
}

const readTags = perFile(async (file: File) => {
	const { default: exifr } = await import('exifr');
	const all = ((await exifr.parse(file, true)) ?? {}) as Record<
		string,
		unknown
	>;
	// exifr reports per-segment failures
	delete all['errors'];
	if (!Object.keys(all).length) throw new Error('no metadata');
	return all;
});

const metadata: Conversion = {
	id: 'metadata',
	label: 'Metadata',
	ext: 'metadata.json',
	output: { mime: 'application/json' },
	inspection: true,
	accepts: isImage,
	check: async (file) => !!(await readTags(file)),
	settings: [],
	async run(file) {
		return new Blob(
			[
				JSON.stringify(
					await readTags(file),
					(_key, value: unknown) => plain(value),
					'\t',
				),
			],
			{ type: 'application/json' },
		);
	},
};

const textOf = perFile(async (file: File) => pngText(await pngHead(file)));

const textChunks: Conversion = {
	id: 'text-chunks',
	label: 'Text chunks',
	ext: 'chunks.txt',
	output: { mime: 'text/plain' },
	inspection: true,
	accepts: (identity) =>
		identity.mime === 'image/png' || identity.mime === 'image/apng',
	check: async (file) => !!(await textOf(file)),
	settings: [],
	async run(file) {
		const text = await textOf(file);
		if (!text) throw new Error('no text chunks');
		return new Blob([text], { type: 'text/plain' });
	},
};

const frames: Conversion = {
	id: 'frames',
	label: 'Frames',
	ext: 'frames.zip',
	output: { mime: 'application/zip' },
	accepts: animatable,
	check: isAnimated,
	settings: [],
	async run(file, identity, _values, progress, signal) {
		if (!('ImageDecoder' in globalThis))
			throw new Error('decoder unavailable');
		const { decoder, count } = await openFrames(
			file,
			identity.mime,
		);
		async function* drawn() {
			for (let i = 0; i < count; i++) {
				signal.throwIfAborted();
				const { image } = await decoder.decode({
					frameIndex: i,
				});
				const canvas = canvasOf(
					image.displayWidth,
					image.displayHeight,
				);
				canvas.getContext('2d')!.drawImage(image, 0, 0);
				image.close();
				yield canvas;
			}
		}
		try {
			if (count < 2) throw new Error('one frame only');
			return await pngFrames(drawn(), count, progress);
		} finally {
			decoder.close();
		}
	},
};

const embedsOf = perFile((file: File, identity: Identity) =>
	embedded(file, identity.mime),
);

const sidecar = (
	key: keyof Embedded,
	id: string,
	label: string,
	mime: string,
	missing: string,
): Conversion => ({
	id,
	label,
	ext: id,
	output: { mime },
	inspection: true,
	accepts: isImage,
	check: async (file, identity) =>
		!!(await embedsOf(file, identity))[key],
	settings: [],
	async run(file, identity) {
		const bytes = (await embedsOf(file, identity))[key];
		if (!bytes) throw new Error(missing);
		return new Blob([bytes], { type: mime });
	},
});

export const IMAGE_CONVERSIONS: Conversion[] = [
	...TARGETS.flatMap(raster),
	...byFrames(ico),
	frames,
	metadata,
	textChunks,
	sidecar('xmp', 'xmp', 'XMP', 'application/rdf+xml', 'no xmp'),
	sidecar(
		'icc',
		'icc',
		'ICC profile',
		'application/vnd.iccprofile',
		'no profile',
	),
];
