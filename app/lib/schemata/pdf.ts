import type * as Mupdf from 'mupdf';
import { getMupdf } from 'delphitools-v2/lib/mupdf';
import { zipFiles, type NamedBlob } from 'delphitools-v2/lib/zip-files';
import { breathe, type Conversion, type Progress } from './convert';

const DPI = [72, 150, 300];

async function open(file: File) {
	const mupdf = await getMupdf();
	const doc = mupdf.Document.openDocument(
		await file.arrayBuffer(),
		'application/pdf',
	).asPDF();
	if (!doc) throw new Error('unreadable PDF');
	if (doc.needsPassword()) {
		doc.destroy();
		throw new Error('password required');
	}
	return { mupdf, doc };
}

// ponytail: mupdf runs on the main thread, yielding per page; move to a worker when large PDFs stall the page
async function eachPage<T>(
	doc: Mupdf.PDFDocument,
	progress: Progress,
	each: (page: Mupdf.PDFPage, index: number) => T,
): Promise<T[]> {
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
		await breathe();
	}
	return out;
}

const numbered = (index: number, count: number, ext: string) =>
	`page-${String(index + 1).padStart(String(count).length, '0')}.${ext}`;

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
	) => Promise<Blob>,
): Conversion {
	return {
		id,
		label,
		ext,
		accepts: (identity) => identity.mime === 'application/pdf',
		settings,
		async run(file, _identity, values, progress) {
			const { mupdf, doc } = await open(file);
			try {
				return await make(doc, mupdf, values, progress);
			} finally {
				doc.destroy();
			}
		},
	};
}

async function zipOrFail(files: NamedBlob[], empty: string): Promise<Blob> {
	if (!files.length) throw new Error(empty);
	return zipFiles(files);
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
		async (doc, mupdf, values, progress) => {
			// pdf unit: 1/72 inch
			const k = DPI[values['dpi'] as number]! / 72;
			const count = doc.countPages();
			return zipFiles(
				await eachPage(doc, progress, (page, i) => {
					const pixmap = page.toPixmap(
						mupdf.Matrix.scale(k, k),
						mupdf.ColorSpace.DeviceRGB,
						values['alpha'] as boolean,
					);
					try {
						return {
							name: numbered(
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
				}),
			);
		},
	),
	pdf('text', 'Text', 'txt', [], async (doc, _m, _v, progress) => {
		const pages = await eachPage(doc, progress, (page) => {
			const text = page.toStructuredText(
				'preserve-whitespace',
			);
			try {
				return text.asText();
			} finally {
				text.destroy();
			}
		});
		// form feed like pdftotext
		return new Blob([pages.join('\f')], {
			type: 'text/plain',
		});
	}),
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
		async (doc, mupdf, values, progress) => {
			const count = doc.countPages();
			const options = `text=${values['outlines'] ? 'path' : 'text'}`;
			return zipFiles(
				await eachPage(doc, progress, (page, i) => {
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
				}),
			);
		},
	),
	pdf('attachments', 'Attachments', 'attachments.zip', [], (doc) => {
		const files: NamedBlob[] = [];
		for (const [name, spec] of Object.entries(
			doc.getEmbeddedFiles(),
		)) {
			const contents = doc.getEmbeddedFileContents(spec);
			if (!contents) continue;
			files.push({
				name,
				blob: new Blob([
					contents.asUint8Array().slice(),
				]),
			});
			contents.destroy();
		}
		return zipOrFail(files, 'no attachments');
	}),
	pdf(
		'images',
		'Embedded images',
		'images.zip',
		[],
		async (doc, mupdf, _v, progress) => {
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
				const image = doc.loadImage(ref);
				const pixmap = image.toPixmap();
				// png: grey or rgb
				const rgb =
					pixmap.getNumberOfComponents() -
						pixmap.getAlpha() >
					3
						? pixmap.convertToColorSpace(
								mupdf.ColorSpace
									.DeviceRGB,
								true,
							)
						: pixmap;
				files.push({
					name: `image-${num}.png`,
					blob: new Blob([rgb.asPNG().slice()], {
						type: 'image/png',
					}),
				});
				if (rgb !== pixmap) rgb.destroy();
				pixmap.destroy();
				image.destroy();
				progress((i + 1) / refs.length);
				await breathe();
			}
			return zipOrFail(files, 'no images');
		},
	),
];
