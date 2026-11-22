// bundled into identify worker
import {
	guessFormatFromContent,
	guessFormatFromFilename,
} from 'delphitools-v2/lib/pandoc/formats';
import { latin1 } from './shared';

const FONT_MAGIC: Record<string, string> = {
	'\0\x01\0\0': 'font/ttf',
	true: 'font/ttf',
	OTTO: 'font/otf',
	wOFF: 'font/woff',
	wOF2: 'font/woff2',
};
export const FONT_MIMES = Object.values(FONT_MAGIC);

// version, flags, pre_defined
const HANDLER = /hdlr[^]{8}(soun|vide)/g;

/** `audio/mp4` for an MP4 whose tracks are all sound; libmagic goes by the brand, and `isom` reads as video. */
export function detectAudioMp4(
	head: Uint8Array,
	file: File,
	mime: string,
): string | null {
	if (mime !== 'video/mp4') return null;
	const view = new DataView(
		head.buffer,
		head.byteOffset,
		head.byteLength,
	);
	// iso 14496-12 4.2 boxes
	for (let at = 0; at + 16 <= head.length;) {
		const short = view.getUint32(at);
		const size =
			short === 1
				? Number(view.getBigUint64(at + 8))
				: short || file.size - at;
		if (size < 8) return null;
		if (latin1(head.subarray(at + 4, at + 8)) === 'moov') {
			// a cut moov may hide video
			if (at + size > head.length) return null;
			const handlers = [
				...latin1(
					head.subarray(at, at + size),
				).matchAll(HANDLER),
			].map((m) => m[1]);
			return handlers.includes('soun') &&
				!handlers.includes('vide')
				? 'audio/mp4'
				: null;
		}
		at += size;
	}
	return null;
}

/** One MIME per font container, by magic number; wasmagic's names for them vary. */
export function detectFont(head: Uint8Array): string | null {
	const mime = FONT_MAGIC[latin1(head.subarray(0, 4))] ?? null;
	if (mime !== 'font/ttf' && mime !== 'font/otf') return mime;
	// sfnt numTables, text fails
	const tables = ((head[4] ?? 0) << 8) | (head[5] ?? 0);
	return tables > 0 && tables < 256 ? mime : null;
}

const STL = 'model/stl';
const PLY = 'model/x-ply';
const GLB = 'model/gltf-binary';

/** The model type of a file wasmagic reports as text, JSON, ZIP or data; null when it is none of them. */
export function detectModel(
	head: Uint8Array,
	file: File,
	mime: string,
): string | null {
	const start = latin1(head.subarray(0, 512));
	if (start.startsWith('glTF')) return GLB;
	if (/^ply\r?\n/.test(start)) return PLY;
	if (head.length >= 84) {
		const count = new DataView(
			head.buffer,
			head.byteOffset,
			head.byteLength,
		).getUint32(80, true);
		// binary stl: 84+50n bytes
		if (count > 0 && file.size === 84 + 50 * count) return STL;
	}
	const text = latin1(head);
	if (/^\s*solid\b/.test(start) && text.includes('facet')) return STL;
	// ponytail: finds the model part by its conventional name in the first 1 MiB; read the package relationships if a writer names it otherwise
	if (start.startsWith('PK') && text.includes('3D/3dmodel.model'))
		return 'model/3mf';
	if (
		/^\s*\{/.test(start) &&
		/"asset"\s*:\s*\{/.test(text) &&
		/"version"\s*:/.test(text) &&
		/"(?:scenes|meshes|nodes)"\s*:/.test(text)
	)
		return 'model/gltf+json';
	if (
		mime.startsWith('text/') &&
		/^v\s+-?[\d.]/m.test(text) &&
		/^f\s+\d/m.test(text)
	)
		return 'model/obj';
	return null;
}

export const DOCX =
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const ODT = 'application/vnd.oasis.opendocument.text';
export const EPUB = 'application/epub+zip';

/* unknown text reads markdown */
export const READERS: Record<string, string> = {
	'text/plain': 'markdown',
	'text/markdown': 'markdown',
	'text/html': 'html',
	'text/x-tex': 'latex',
	'text/x-rst': 'rst',
	'text/x-org': 'org',
	'text/x-wiki': 'mediawiki',
	'text/x-textile': 'textile',
	'text/x-typst': 'typst',
	'application/x-ipynb+json': 'ipynb',
	'application/rtf': 'rtf',
	[DOCX]: 'docx',
	[ODT]: 'odt',
	[EPUB]: 'epub',
};
/** reader to MIME */
export const READER_MIMES = Object.fromEntries(
	Object.entries(READERS)
		.filter(([mime]) => mime !== 'text/plain')
		.map(([mime, reader]) => [reader, mime]),
);

/** Text by its byte order mark (UTF-16 LE or BE, UTF-8), else UTF-8. */
export function decodeText(bytes: Uint8Array): string {
	const encoding =
		bytes[0] === 0xff && bytes[1] === 0xfe
			? 'utf-16le'
			: bytes[0] === 0xfe && bytes[1] === 0xff
				? 'utf-16be'
				: 'utf-8';
	return new TextDecoder(encoding).decode(bytes);
}

// zip head names members
const ZIP_MEMBERS: [string, string][] = [
	['mimetypeapplication/epub+zip', EPUB],
	['mimetypeapplication/vnd.oasis.opendocument.text', ODT],
	['word/document.xml', DOCX],
];

// libmagic: any tag html
const HTML_DOCUMENT = /^\uFEFF?\s*<|<!doctype\s+html|<(html|head|body)[\s>]/i;

/** A corrected MIME for the document formats libmagic reports too broadly, else null. */
export function detectDocument(
	head: Uint8Array,
	file: File,
	reported: string,
): string | null {
	const raw = latin1(head.subarray(0, 1 << 16));
	if (raw.startsWith('PK')) {
		if (reported in READERS) return null;
		return (
			ZIP_MEMBERS.find(([name]) => raw.includes(name))?.[1] ??
			null
		);
	}
	if (
		reported !== 'text/plain' &&
		reported !== 'application/json' &&
		reported !== 'text/html'
	)
		return null;
	const text = decodeText(head.subarray(0, 1 << 16));
	const mime =
		reported === 'text/html' && !HTML_DOCUMENT.test(text)
			? 'text/plain'
			: reported;
	const changed = mime === reported ? null : mime;
	if (/^\s*\{/.test(text))
		return /"nbformat"\s*:/.test(text)
			? 'application/x-ipynb+json'
			: changed;
	if (mime !== 'text/plain') return null;
	const guess = guessFormatFromContent(text);
	if (guess === 'json') return changed;
	if (
		guess === 'html' &&
		/^\s*<\?xml/i.test(text) &&
		!/<html/i.test(text)
	)
		return changed;
	if (guess !== 'markdown') return READER_MIMES[guess]!;
	if (
		/^(#{1,6}\s|```)/m.test(text) ||
		/\[[^[\]\n]+\]\([^[)\n]+\)/.test(text)
	)
		return 'text/markdown';
	// no signature: extension decides
	const named = guessFormatFromFilename(file.name);
	return (named && READER_MIMES[named]) || changed;
}
