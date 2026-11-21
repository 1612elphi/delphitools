import { decodeImage } from 'delphitools-v2/lib/decode-image';
import { pinSvgSize } from 'delphitools-v2/lib/svg-size';
import type { IMagickImage } from '@imagemagick/magick-wasm';
import type { Conversion, Setting } from './convert';
import type { Identity } from './identify';

const isImage = (identity: Identity) => identity.kind === 'image';

const ascii = (bytes: Uint8Array) => String.fromCharCode(...bytes);

let magick: Promise<typeof import('@imagemagick/magick-wasm')> | null = null;

function loadMagick() {
	magick ??= import('@imagemagick/magick-wasm').then(async (m) => {
		await m.initializeImageMagick(
			new URL('/magick/magick.wasm', location.origin),
		);
		return m;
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

async function decode(file: File, identity: Identity): Promise<ImageBitmap> {
	try {
		// createImageBitmap rejects unsized svg
		const sized =
			identity.mime === SVG
				? pinSvgSize(await file.text(), SVG_EDGE)
				: null;
		// svg needs its type
		return await decodeImage(
			new Blob([sized ?? file], { type: identity.mime }),
		);
	} catch {
		return decodeWide(file, identity.mime);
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
	const canvas = new OffscreenCanvas(width, height);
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
	values: Record<string, number | boolean>,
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
const SCALE: Setting = {
	id: 'scale',
	label: 'Scale',
	type: 'slider',
	min: 10,
	max: 100,
	step: 5,
	initial: 100,
	unit: '%',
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
	encode: Encode;
}

function raster(target: Target): Conversion {
	return {
		id: target.id,
		label: target.label,
		ext: target.id,
		accepts: (identity) =>
			isImage(identity) &&
			!target.mimes.includes(identity.mime),
		settings: [
			...(target.lossy ? [QUALITY] : []),
			SCALE,
			...(target.extra ?? []),
			SMOOTH,
		],
		async run(file, identity, values, progress) {
			const bitmap = await decode(file, identity);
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
			);
		},
	};
}

const viaCanvas =
	(mime: string): Encode =>
	(canvas, quality) =>
		canvasBlob(canvas, mime, quality);

const viaWorker =
	(format: 'avif' | 'jxl'): Encode =>
	async (canvas, quality) => {
		const { compressImageData } =
			await import('delphitools-v2/lib/image-compress');
		return compressImageData(pixelsOf(canvas), format, { quality });
	};

const ICO_SIZES = [16, 32, 48, 256];

const ico: Conversion = {
	id: 'ico',
	label: 'ICO',
	ext: 'ico',
	accepts: (identity) =>
		isImage(identity) &&
		identity.mime !== 'image/vnd.microsoft.icon' &&
		identity.mime !== 'image/x-icon',
	settings: [SMOOTH],
	async run(file, identity, values, progress) {
		const { buildIco } = await import('delphitools-v2/lib/ico');
		const bitmap = await decode(file, identity);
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
		encode: viaCanvas('image/webp'),
	},
	{
		id: 'avif',
		label: 'AVIF',
		mimes: ['image/avif'],
		lossy: true,
		encode: viaWorker('avif'),
	},
	{
		id: 'jxl',
		label: 'JPEG XL',
		mimes: ['image/jxl'],
		lossy: true,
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
		lossy: true,
		extra: [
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
				const flat = new OffscreenCanvas(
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

const metadata: Conversion = {
	id: 'metadata',
	label: 'Metadata',
	ext: 'metadata.json',
	accepts: isImage,
	settings: [],
	async run(file) {
		const { default: exifr } = await import('exifr');
		const tags = (await exifr.parse(file, true)) as Record<
			string,
			unknown
		> | null;
		if (!tags) throw new Error('no metadata');
		return new Blob(
			[
				JSON.stringify(
					tags,
					(_key, value: unknown) => plain(value),
					'\t',
				),
			],
			{ type: 'application/json' },
		);
	},
};

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
	const stream = new Blob([bytes])
		.stream()
		.pipeThrough(new DecompressionStream('deflate'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The tEXt, zTXt and iTXt chunks as `keyword: text` blocks (PNG spec, section 11.3.3). */
export async function pngText(data: Uint8Array<ArrayBuffer>): Promise<string> {
	const view = new DataView(
		data.buffer,
		data.byteOffset,
		data.byteLength,
	);
	const latin = new TextDecoder('latin1');
	const utf8 = new TextDecoder();
	const out: string[] = [];
	for (let at = 8; at + 12 <= data.length;) {
		const length = view.getUint32(at);
		const type = ascii(data.subarray(at + 4, at + 8));
		const body = data.subarray(at + 8, at + 8 + length);
		at += 12 + length;
		if (type !== 'tEXt' && type !== 'zTXt' && type !== 'iTXt')
			continue;
		const nul = body.indexOf(0);
		const keyword = latin.decode(body.subarray(0, nul));
		let text: string;
		if (type === 'tEXt')
			text = latin.decode(body.subarray(nul + 1));
		else if (type === 'zTXt')
			text = latin.decode(await inflate(body.slice(nul + 2)));
		else {
			const packed = body[nul + 1] === 1;
			// flags, language, translated keyword
			const tag = body.indexOf(0, nul + 3);
			const rest = body.slice(body.indexOf(0, tag + 1) + 1);
			text = utf8.decode(packed ? await inflate(rest) : rest);
		}
		out.push(`${keyword}: ${text}\n`);
	}
	return out.join('\n');
}

const textChunks: Conversion = {
	id: 'text-chunks',
	label: 'Text chunks',
	ext: 'chunks.txt',
	accepts: (identity) =>
		identity.mime === 'image/png' || identity.mime === 'image/apng',
	settings: [],
	async run(file) {
		const text = await pngText(
			new Uint8Array(await file.arrayBuffer()),
		);
		if (!text) throw new Error('no text chunks');
		return new Blob([text], { type: 'text/plain' });
	},
};

const frames: Conversion = {
	id: 'frames',
	label: 'Frames',
	ext: 'frames.zip',
	accepts: (identity) =>
		['image/gif', 'image/apng', 'image/webp'].includes(
			identity.mime,
		),
	settings: [],
	async run(file, identity, _values, progress) {
		if (!('ImageDecoder' in window))
			throw new Error('decoder unavailable');
		const decoder = new ImageDecoder({
			data: file.stream(),
			type:
				identity.mime === 'image/apng'
					? 'image/png'
					: identity.mime,
		});
		await decoder.completed;
		const count = decoder.tracks.selectedTrack!.frameCount;
		if (count < 2) throw new Error('one frame only');
		const digits = String(count).length;
		const files = [];
		for (let i = 0; i < count; i++) {
			const { image } = await decoder.decode({
				frameIndex: i,
			});
			const canvas = new OffscreenCanvas(
				image.displayWidth,
				image.displayHeight,
			);
			canvas.getContext('2d')!.drawImage(image, 0, 0);
			image.close();
			files.push({
				name: `frame-${String(i + 1).padStart(digits, '0')}.png`,
				blob: await canvas.convertToBlob({
					type: 'image/png',
				}),
			});
			progress((i + 1) / count);
		}
		decoder.close();
		const { zipFiles } =
			await import('delphitools-v2/lib/zip-files');
		return zipFiles(files);
	},
};

export const IMAGE_CONVERSIONS: Conversion[] = [
	...TARGETS.map(raster),
	ico,
	frames,
	metadata,
	textChunks,
];
