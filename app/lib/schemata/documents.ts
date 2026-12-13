import {
	outputFormats,
	type PandocFormat,
} from 'delphitools-v2/lib/pandoc/formats';
import type { Conversion, Setting } from './convert';
import { EPUB, ODT, READERS, READER_MIMES, decodeText } from './detect';
import { DOCX } from './format-names';
import { stopping } from './shared';

const BINARY_READERS = ['docx', 'odt', 'epub'];

const OUTPUT_MIMES: Record<string, string> = {
	html: 'text/html',
	docx: DOCX,
	odt: ODT,
	epub: EPUB,
	rtf: 'application/rtf',
	plain: 'text/plain',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

// measured on pandoc 3.9
const NO_TOC = [
	'org',
	'textile',
	'asciidoc',
	'docbook',
	'jats',
	'json',
	'native',
	'man',
];
const NUMBERED = [
	'html',
	'docx',
	'odt',
	'epub',
	'latex',
	'rst',
	'jats',
	'typst',
	'ipynb',
	'beamer',
];
const NUMBERED_BY_TEMPLATE = ['latex', 'rst', 'typst', 'beamer'];

const TOC: Setting = {
	id: 'toc',
	label: 'Contents',
	type: 'switch',
	initial: false,
	nerd: true,
};
const NUMBERS: Setting = {
	id: 'numbers',
	label: 'Number sections',
	type: 'switch',
	initial: false,
	nerd: true,
};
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
	nerd: true,
};

function document(format: PandocFormat, ext: string): Conversion {
	const binary = format.kind === 'binary';
	const markdown = format.id === 'markdown';
	const declared = OUTPUT_MIMES[format.id] ?? READER_MIMES[format.id];
	const mime = declared ?? 'text/plain';
	const toc = !NO_TOC.includes(format.id);
	const numbers = NUMBERED.includes(format.id);
	const tocNeedsTemplate = toc && !binary && format.id !== 'ipynb';
	const numbersNeedTemplate = NUMBERED_BY_TEMPLATE.includes(format.id);
	return {
		id: format.id,
		label: format.label,
		ext,
		output: declared ? { mime: declared } : undefined,
		// pandoc has own worker
		main: () => true,
		// markdown changes flavour
		accepts: (identity) =>
			identity.mime in READERS &&
			(markdown ||
				(READERS[identity.mime] !== format.id &&
					identity.mime !== declared)),
		settings: [
			...(markdown ? [FLAVOUR] : []),
			...(toc ? [TOC] : []),
			...(numbers ? [NUMBERS] : []),
			...(binary
				? []
				: [
						tocNeedsTemplate
							? {
									...STANDALONE,
									offWhen: 'toc',
								}
							: STANDALONE,
					]),
		],
		async run(file, identity, values, progress, signal) {
			const { loadEngine, convert, stopEngine } =
				await import('delphitools-v2/lib/pandoc/client');
			try {
				// download dominates first run
				await stopping(
					signal,
					() => undefined,
					loadEngine((p) =>
						progress((p.ratio ?? 0) * 0.8),
					),
				);
			} catch (cause) {
				signal.throwIfAborted();
				throw new Error('engine unavailable', {
					cause,
				});
			}
			progress(0.8);
			const to = markdown
				? FLAVOURS[values['flavour'] as number]!
				: format.id;
			const from = READERS[identity.mime]!;
			// names the html title
			const name =
				file.name && file.name !== 'output'
					? file.name
					: 'input';
			const options: Record<string, unknown> = {
				from,
				to,
				'input-files': [name],
				'table-of-contents': toc && values['toc'],
				'number-sections': numbers && values['numbers'],
			};
			if (binary) options['output-file'] = 'output';
			else if (
				values['standalone'] ||
				(tocNeedsTemplate && values['toc']) ||
				(numbersNeedTemplate && values['numbers'])
			) {
				options['standalone'] = true;
				if (to === 'html')
					options['embed-resources'] = true;
			}
			const input = BINARY_READERS.includes(from)
				? file
				: decodeText(
						new Uint8Array(
							await file.arrayBuffer(),
						),
					);
			let result;
			try {
				// wasm cannot be interrupted
				result = await stopping(
					signal,
					() => stopEngine(signal.reason),
					convert(options, null, {
						[name]: input,
					}),
				);
			} catch (cause) {
				signal.throwIfAborted();
				throw new Error('conversion failed', { cause });
			}
			const out = binary
				? result.files['output']
				: result.stdout;
			const blob = new Blob([out ?? ''], { type: mime });
			if (!blob.size)
				throw new Error('no output', {
					cause: result.stderr,
				});
			progress(1);
			return blob;
		},
	};
}

/** Pandoc's writers, the common ones first. PDF is absent: it goes through the print dialog and yields no file. reveal.js is absent: its page loads reveal.js from unpkg.com. */
export const DOCUMENT_CONVERSIONS: Conversion[] = outputFormats
	.filter(
		(f) =>
			f.kind !== 'pdf' &&
			f.id !== 'revealjs' &&
			!FLAVOURS.slice(1).includes(f.id),
	)
	// latex, beamer share .tex
	.map((format, i, all) =>
		document(
			format,
			all.slice(0, i).some((f) => f.ext === format.ext)
				? `${format.id}.${format.ext}`
				: format.ext,
		),
	);
