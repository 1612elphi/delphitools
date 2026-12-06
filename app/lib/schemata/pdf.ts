import type * as Mupdf from 'mupdf';
import { getMupdf } from 'delphitools-v2/lib/mupdf';
import { safePath, type NamedBlob } from 'delphitools-v2/lib/zip-files';
import type { Conversion, Progress, Setting } from './convert';
import {
	breathe,
	latin1,
	numbered,
	oneOrZip,
	outputName,
	perFile,
} from './shared';

const DPI = [72, 150, 300];

async function open(file: File, password: string) {
	const mupdf = await getMupdf();
	let doc: Mupdf.Document;
	try {
		doc = mupdf.Document.openDocument(
			await file.arrayBuffer(),
			'application/pdf',
		);
	} catch (cause) {
		throw new Error('unreadable PDF', { cause });
	}
	if (doc.needsPassword() && !doc.authenticatePassword(password)) {
		doc.destroy();
		throw new Error(
			password ? 'wrong password' : 'password required',
		);
	}
	const pdf = doc.asPDF();
	if (!pdf) {
		doc.destroy();
		throw new Error('unreadable PDF');
	}
	return { mupdf, doc: pdf };
}

// ponytail: no per-file setting hiding
const PASSWORD: Setting = {
	id: 'password',
	label: 'Password',
	type: 'text',
	initial: '',
	max: 128,
	secret: true,
	nerd: true,
};

function eachPage<T>(
	doc: Mupdf.PDFDocument,
	progress: Progress,
	each: (page: Mupdf.PDFPage, index: number) => T,
): T[] {
	const count = doc.countPages();
	const out: T[] = [];
	for (let i = 0; i < count; i++) {
		const page = doc.loadPage(i);
		try {
			out.push(each(page, i));
		} finally {
			page.destroy();
		}
		progress((i + 1) / count);
	}
	return out;
}

const MARKERS: RegExp[] = [];

// stream dictionaries stay uncompressed
const markersIn = perFile(async (file: File): Promise<Set<RegExp>> => {
	const found = new Set<RegExp>();
	const step = 1 << 22;
	for (
		let at = 0;
		at < file.size && found.size < MARKERS.length;
		at += step
	) {
		if (at) await breathe();
		const text = latin1(
			new Uint8Array(
				await file
					.slice(at, at + step + 64)
					.arrayBuffer(),
			),
		);
		for (const marker of MARKERS)
			if (!found.has(marker) && marker.test(text))
				found.add(marker);
	}
	return found;
});

function pdf(
	id: string,
	label: string,
	ext: string,
	settings: Conversion['settings'],
	make: (
		doc: Mupdf.PDFDocument,
		mupdf: typeof Mupdf,
		values: Parameters<Conversion['run']>[2],
		progress: Progress,
	) => Blob | NamedBlob[],
	marker?: RegExp,
	output?: Conversion['output'],
): Conversion {
	if (marker) MARKERS.push(marker);
	return {
		id,
		label,
		ext,
		output,
		accepts: (identity) => identity.mime === 'application/pdf',
		check:
			marker &&
			(async (file) => (await markersIn(file)).has(marker)),
		settings: [...settings, PASSWORD],
		async run(file, _identity, values, progress) {
			const { mupdf, doc } = await open(
				file,
				values['password'] as string,
			);
			let out;
			try {
				out = make(doc, mupdf, values, progress);
			} catch (cause) {
				throw new Error('unreadable PDF', { cause });
			} finally {
				doc.destroy();
			}
			if (out instanceof Blob) return out;
			const [only] = out;
			if (!only) throw new Error(`no ${label.toLowerCase()}`);
			return oneOrZip(
				out,
				id === 'attachments' || id === 'fonts'
					? safePath(only.name).split('/').pop()!
					: outputName(
							file.name,
							only.name
								.split('.')
								.pop()!,
						),
			);
		},
	};
}

export const PDF_CONVERSIONS: Conversion[] = [
	pdf(
		'pages',
		'Page images',
		'pages.zip',
		[
			{
				id: 'dpi',
				label: 'Resolution',
				type: 'choice',
				items: DPI.map((d) => `${d} dpi`),
				initial: 1,
			},
			{
				id: 'alpha',
				label: 'Transparent',
				type: 'switch',
				initial: false,
				nerd: true,
			},
		],
		(doc, mupdf, values, progress) => {
			// pdf unit: 1/72 inch
			const k = DPI[values['dpi'] as number]! / 72;
			const count = doc.countPages();
			return eachPage(doc, progress, (page, i) => {
				const pixmap = page.toPixmap(
					mupdf.Matrix.scale(k, k),
					mupdf.ColorSpace.DeviceRGB,
					values['alpha'] as boolean,
				);
				try {
					return {
						name: numbered(
							'page-',
							i,
							count,
							'png',
						),
						blob: new Blob(
							[
								pixmap
									.asPNG()
									.slice(),
							],
							{
								type: 'image/png',
							},
						),
					};
				} finally {
					pixmap.destroy();
				}
			});
		},
	),
	pdf(
		'text',
		'Text',
		'txt',
		[],
		(doc, _m, _v, progress) => {
			const pages = eachPage(doc, progress, (page) => {
				const text = page.toStructuredText(
					'preserve-whitespace',
				);
				try {
					return text
						.asText()
						.replace(/[^\S\n]+$/gm, '')
						.replace(/\n+$/, '\n');
				} finally {
					text.destroy();
				}
			});
			// form feed like pdftotext
			return new Blob([pages.join('\f')], {
				type: 'text/plain',
			});
		},
		undefined,
		{ mime: 'text/plain', lossy: true },
	),
	pdf(
		'svg',
		'Page SVGs',
		'svg.zip',
		[
			{
				id: 'outlines',
				label: 'Text as outlines',
				type: 'switch',
				initial: true,
				nerd: true,
			},
		],
		(doc, mupdf, values, progress) => {
			const count = doc.countPages();
			const options = `text=${values['outlines'] ? 'path' : 'text'}`;
			return eachPage(doc, progress, (page, i) => {
				const buffer = new mupdf.Buffer();
				const writer = new mupdf.DocumentWriter(
					buffer,
					'svg',
					options,
				);
				try {
					page.run(
						writer.beginPage(
							page.getBounds(),
						),
						mupdf.Matrix.identity,
					);
					writer.endPage();
					writer.close();
					return {
						name: numbered(
							'page-',
							i,
							count,
							'svg',
						),
						blob: new Blob(
							[
								buffer
									.asUint8Array()
									.slice(),
							],
							{
								type: 'image/svg+xml',
							},
						),
					};
				} finally {
					writer.destroy();
					buffer.destroy();
				}
			});
		},
	),
	pdf(
		'attachments',
		'Attachments',
		'attachments.zip',
		[],
		(doc) => {
			const files: NamedBlob[] = [];
			for (const [name, spec] of Object.entries(
				doc.getEmbeddedFiles(),
			)) {
				const contents =
					doc.getEmbeddedFileContents(spec);
				if (!contents) continue;
				files.push({
					name,
					blob: new Blob([
						contents.asUint8Array().slice(),
					]),
				});
				contents.destroy();
			}
			return files;
		},
		/\/EmbeddedFile/,
	),
	pdf(
		'images',
		'Embedded images',
		'images.zip',
		[],
		(doc, mupdf, _v, progress) => {
			const files: NamedBlob[] = [];
			const count = doc.countObjects();
			const refs: Mupdf.PDFObject[] = [];
			// soft masks are alpha
			const masks = new Set<number>();
			for (let num = 1; num < count; num++) {
				const ref = doc.newIndirect(num);
				const subtype = ref.isStream()
					? ref.get('Subtype')
					: null;
				if (
					!subtype?.isName() ||
					subtype.asName() !== 'Image'
				)
					continue;
				const mask = ref.get('SMask');
				if (mask.isIndirect())
					masks.add(mask.asIndirect());
				refs.push(ref);
			}
			for (const [i, ref] of refs.entries()) {
				const num = ref.asIndirect();
				if (masks.has(num)) continue;
				const mask = ref.get('ImageMask');
				if (mask.isBoolean() && mask.asBoolean())
					continue;
				try {
					files.push({
						name: `image-${num}.png`,
						blob: imagePng(doc, mupdf, ref),
					});
				} catch {
					// corrupt image: skip it
				}
				progress((i + 1) / refs.length);
			}
			return files;
		},
		/\/Subtype\s*\/Image\b/,
	),
	pdf(
		'fonts',
		'Embedded fonts',
		'fonts.zip',
		[],
		(doc, _m, _v, progress) => {
			const files: NamedBlob[] = [];
			const seen = new Set<number>();
			const count = doc.countObjects();
			for (let num = 1; num < count; num++) {
				if (num % 512 === 0) progress(num / count);
				const descriptor = doc.newIndirect(num);
				const type = descriptor.isDictionary()
					? descriptor.get('Type')
					: null;
				if (
					!type?.isName() ||
					type.asName() !== 'FontDescriptor'
				)
					continue;
				const name = descriptor.get('FontName');
				// drops subset tag
				const base = (
					name.isName() ? name.asName() : 'font'
				)
					.replace(/^[A-Z]{6}\+/, '')
					.replace(/[^\w.+-]/g, '_');
				for (const key of Object.keys(FONT_FILES)) {
					const stream = descriptor.get(key);
					if (
						!stream.isStream() ||
						seen.has(stream.asIndirect())
					)
						continue;
					seen.add(stream.asIndirect());
					try {
						files.push(
							fontFile(
								base,
								key,
								stream,
							),
						);
					} catch {
						// corrupt stream: skip it
					}
				}
			}
			return files;
		},
		// font stream dictionaries
		/\/FontFile[23]?\b|\/Length1\b|\/Subtype\s*\/(?:Type1C|CIDFontType0C|OpenType)\b/,
	),
];

function imagePng(
	doc: Mupdf.PDFDocument,
	mupdf: typeof Mupdf,
	ref: Mupdf.PDFObject,
): Blob {
	const image = doc.loadImage(ref);
	let pixmap: Mupdf.Pixmap | undefined;
	let rgb: Mupdf.Pixmap | undefined;
	try {
		pixmap = image.toPixmap();
		// png: grey or rgb
		rgb =
			pixmap.getNumberOfComponents() - pixmap.getAlpha() > 3
				? pixmap.convertToColorSpace(
						mupdf.ColorSpace.DeviceRGB,
						true,
					)
				: pixmap;
		return new Blob([rgb.asPNG().slice()], { type: 'image/png' });
	} finally {
		if (rgb !== pixmap) rgb?.destroy();
		pixmap?.destroy();
		image.destroy();
	}
}

// iso 32000-1 9.9
const FONT_FILES: Record<string, [string, string]> = {
	FontFile: ['pfb', 'application/x-font-type1'],
	FontFile2: ['ttf', 'font/ttf'],
	FontFile3: ['cff', 'application/octet-stream'],
};

function fontFile(
	name: string,
	key: string,
	stream: Mupdf.PDFObject,
): NamedBlob {
	const buffer = stream.readStream();
	let bytes: Uint8Array<ArrayBuffer>;
	try {
		bytes = buffer.asUint8Array().slice();
	} finally {
		buffer.destroy();
	}
	if (!bytes.length) throw new Error('empty font');
	let [ext, type] = FONT_FILES[key]!;
	const subtype = stream.get('Subtype');
	if (subtype.isName() && subtype.asName() === 'OpenType')
		[ext, type] = ['otf', 'font/otf'];
	return {
		name: `${name}.${ext}`,
		blob: new Blob(
			[key === 'FontFile' ? pfb(bytes, stream) : bytes],
			{
				type,
			},
		),
	};
}

// pfb from Length1, Length2
function pfb(bytes: Uint8Array<ArrayBuffer>, stream: Mupdf.PDFObject) {
	const length = (key: string) => {
		const value = stream.get(key);
		return value.isNumber() ? value.asNumber() : 0;
	};
	const clear = length('Length1');
	const binary = length('Length2');
	if (!clear || !binary || clear + binary > bytes.length) return bytes;
	const parts = [
		bytes.subarray(0, clear),
		bytes.subarray(clear, clear + binary),
		bytes.subarray(clear + binary),
	];
	const out = new Uint8Array(bytes.length + parts.length * 6 + 2);
	const view = new DataView(out.buffer);
	let at = 0;
	parts.forEach((part, i) => {
		if (!part.length) return;
		// pfb segment header
		out[at] = 0x80;
		out[at + 1] = i === 1 ? 2 : 1;
		view.setUint32(at + 2, part.length, true);
		out.set(part, at + 6);
		at += 6 + part.length;
	});
	out[at] = 0x80;
	out[at + 1] = 3;
	return out.subarray(0, at + 2);
}
