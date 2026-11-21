import {
	guessFormatFromContent,
	guessFormatFromFilename,
	outputFormats,
	type PandocFormat,
} from 'delphitools-v2/lib/pandoc/formats';
import type { Conversion, Setting } from './convert';

const DOCX =
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ODT = 'application/vnd.oasis.opendocument.text';
const EPUB = 'application/epub+zip';

/* unknown text reads markdown */
const READERS: Record<string, string> = {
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
	[DOCX]: 'docx',
	[ODT]: 'odt',
	[EPUB]: 'epub',
};
const MIMES = Object.fromEntries(
	Object.entries(READERS)
		.filter(([mime]) => mime !== 'text/plain')
		.map(([mime, reader]) => [reader, mime]),
);

const OUTPUT_MIMES: Record<string, string> = {
	html: 'text/html',
	docx: DOCX,
	odt: ODT,
	epub: EPUB,
	rtf: 'application/rtf',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

// zip head names members
const ZIP_MEMBERS: [string, string][] = [
	['mimetypeapplication/epub+zip', EPUB],
	['mimetypeapplication/vnd.oasis.opendocument.text', ODT],
	['word/document.xml', DOCX],
];

/** A corrected MIME for the document formats libmagic reports too broadly, else null. */
export function detect(
	head: Uint8Array,
	file: File,
	mime: string,
): string | null {
	// latin1: byte per char
	const raw = new TextDecoder('latin1').decode(head.subarray(0, 1 << 16));
	if (raw.startsWith('PK')) {
		if (mime in READERS) return null;
		return (
			ZIP_MEMBERS.find(([name]) => raw.includes(name))?.[1] ??
			null
		);
	}
	if (mime !== 'text/plain' && mime !== 'application/json') return null;
	const text = new TextDecoder().decode(head.subarray(0, 1 << 16));
	if (/^\s*\{/.test(text))
		return /"nbformat"\s*:/.test(text)
			? 'application/x-ipynb+json'
			: null;
	// settled types stay
	if (mime !== 'text/plain') return null;
	const guess = guessFormatFromContent(text);
	if (guess === 'json') return null;
	if (
		guess === 'html' &&
		/^\s*<\?xml/i.test(text) &&
		!/<html/i.test(text)
	)
		return null;
	if (guess !== 'markdown') return MIMES[guess]!;
	if (
		/^(#{1,6}\s|```)/m.test(text) ||
		/\[[^\]\n]+\]\([^)\n]+\)/.test(text)
	)
		return 'text/markdown';
	// no signature: extension decides
	const named = guessFormatFromFilename(file.name);
	return named ? (MIMES[named] ?? null) : null;
}

const SWITCHES: Setting[] = [
	{ id: 'toc', label: 'Contents', type: 'switch', initial: false },
	{
		id: 'numbers',
		label: 'Number sections',
		type: 'switch',
		initial: false,
		nerd: true,
	},
];
const STANDALONE: Setting = {
	id: 'standalone',
	label: 'Standalone',
	type: 'switch',
	initial: true,
	nerd: true,
};
const FLAVOURS = ['markdown', 'gfm', 'commonmark'];
const FLAVOUR: Setting = {
	id: 'flavour',
	label: 'Flavour',
	type: 'choice',
	items: ['Pandoc', 'GitHub', 'CommonMark'],
	initial: 0,
};

function document(format: PandocFormat): Conversion {
	const binary = format.kind === 'binary';
	const markdown = format.id === 'markdown';
	const mime = OUTPUT_MIMES[format.id] ?? 'text/plain';
	return {
		id: format.id,
		label: format.label,
		ext: format.ext,
		accepts: (identity) =>
			identity.mime in READERS &&
			(markdown || READERS[identity.mime] !== format.id),
		settings: [
			...(markdown ? [FLAVOUR] : []),
			...SWITCHES,
			...(binary ? [] : [STANDALONE]),
		],
		async run(file, identity, values, progress) {
			const { loadEngine, convert } =
				await import('delphitools-v2/lib/pandoc/client');
			// download dominates first run
			await loadEngine((p) => progress((p.ratio ?? 0) * 0.8));
			progress(0.8);
			const to = markdown
				? FLAVOURS[values['flavour'] as number]!
				: format.id;
			const options: Record<string, unknown> = {
				from: READERS[identity.mime],
				to,
				'input-files': ['input'],
				'table-of-contents': values['toc'],
				'number-sections': values['numbers'],
			};
			if (binary) options['output-file'] = 'output';
			else if (values['standalone']) {
				options['standalone'] = true;
				// keeps embedded images
				if (to === 'html')
					options['embed-resources'] = true;
			}
			const result = await convert(options, null, {
				input: file,
			});
			const out = binary
				? result.files['output']
				: result.stdout;
			const blob = new Blob([out ?? ''], { type: mime });
			if (!blob.size)
				throw new Error(
					result.stderr.trim() || 'no output',
				);
			progress(1);
			return blob;
		},
	};
}

/** Pandoc's writers, the common ones first. PDF is absent: it goes through the print dialog and yields no file. */
export const DOCUMENT_CONVERSIONS: Conversion[] = outputFormats
	.filter((f) => f.kind !== 'pdf' && !FLAVOURS.slice(1).includes(f.id))
	.map(document);
