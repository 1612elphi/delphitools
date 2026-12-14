import type { SettingValue } from 'delphitools-v2/lib/settings/schema';

export type Range = [number, number];

export const LAST_CODE = 0x10ffff;

export const PRESETS: { id: string; label: string; range: Range }[] = [
	{ id: 'basic-latin', label: 'Basic Latin', range: [0x0000, 0x007f] },
	{ id: 'latin-1', label: 'Latin-1 Supplement', range: [0x0080, 0x00ff] },
	{
		id: 'latin-ext-a',
		label: 'Latin Extended-A',
		range: [0x0100, 0x017f],
	},
	{
		id: 'punctuation',
		label: 'General Punctuation',
		range: [0x2000, 0x206f],
	},
	{ id: 'greek', label: 'Greek', range: [0x0370, 0x03ff] },
	{ id: 'cyrillic', label: 'Cyrillic', range: [0x0400, 0x04ff] },
	{ id: 'currency', label: 'Currency', range: [0x20a0, 0x20cf] },
	{ id: 'digits', label: 'Digits', range: [0x0030, 0x0039] },
];

const TOKEN =
	/^(?:U\+)?([0-9A-F]{1,6}|[0-9A-F]{0,5}\?{1,6})(?:-(?:U\+)?([0-9A-F]{1,6}))?$/i;

/** Ranges as CSS unicode-range writes them (`U+0000-00FF, U+20AC, U+4??`); `U+` may be left out; tokens that are none come back in `invalid`. */
export function parseRanges(input: string): {
	ranges: Range[];
	invalid: string[];
} {
	const ranges: Range[] = [];
	const invalid: string[] = [];
	for (const token of input.split(/[\s,]+/).filter(Boolean)) {
		const match = TOKEN.exec(token);
		const [, first = '', last] = match ?? [];
		const wild = first.includes('?');
		const start = parseInt(first.replace(/\?/g, '0'), 16);
		const end = wild
			? parseInt(first.replace(/\?/g, 'F'), 16)
			: last === undefined
				? start
				: parseInt(last, 16);
		if (
			!match ||
			(wild && last !== undefined) ||
			first.length > 6 ||
			start > end ||
			end > LAST_CODE
		)
			invalid.push(token);
		else ranges.push([start, end]);
	}
	return { ranges, invalid };
}

/** The code points of a text, controls left out. */
export function textCodes(text: string): number[] {
	const codes: number[] = [];
	for (const ch of text)
		if (!/\p{Cc}/u.test(ch)) codes.push(ch.codePointAt(0)!);
	return codes;
}

/** Sorted, with overlapping and touching ranges joined. */
export function mergeRanges(ranges: Range[]): Range[] {
	const out: Range[] = [];
	for (const [first, last] of [...ranges].sort((a, b) => a[0] - b[0])) {
		const prev = out.at(-1);
		if (prev && first <= prev[1] + 1)
			prev[1] = Math.max(prev[1], last);
		else out.push([first, last]);
	}
	return out;
}

/** Everything the text, the picked presets and the custom ranges ask for. */
export function selectedRanges(
	text: string,
	presets: string[],
	custom: Range[],
): Range[] {
	return mergeRanges([
		...textCodes(text).map((code): Range => [code, code]),
		...PRESETS.filter((p) => presets.includes(p.id)).map(
			(p) => p.range,
		),
		...custom,
	]);
}

/** The selected code points the font maps to a glyph, ascending; `cmap` holds code point to glyph id. */
export function keptCodes(
	ranges: Range[],
	cmap: Map<number, number>,
): number[] {
	const merged = mergeRanges(ranges);
	const kept: number[] = [];
	let at = 0;
	for (const code of [...cmap.keys()].sort((a, b) => a - b)) {
		while (at < merged.length && merged[at]![1] < code) at++;
		if (at === merged.length) break;
		if (code >= merged[at]![0] && cmap.get(code)) kept.push(code);
	}
	return kept;
}

const hex = (code: number) => code.toString(16).toUpperCase().padStart(4, '0');

export function unicodeRange(ranges: Range[]): string {
	return mergeRanges(ranges)
		.map(([first, last]) =>
			first === last
				? `U+${hex(first)}`
				: `U+${hex(first)}-${hex(last)}`,
		)
		.join(', ');
}

/**
 * The outputs. TTF and OTF are both the bare sfnt and HarfBuzz keeps the
 * outlines it gets: OTF of a TrueType font carries glyf (browsers and Core
 * Text take it), TTF of a CFF font cannot be had.
 */
export const FORMATS = [
	{ label: 'WOFF2', ext: 'woff2', css: 'woff2' },
	{ label: 'WOFF', ext: 'woff', css: 'woff' },
	{ label: 'TTF', ext: 'ttf', css: 'truetype' },
	{ label: 'OTF', ext: 'otf', css: 'opentype' },
] as const;

export type Format = (typeof FORMATS)[number];

/** The indices into FORMATS a font cannot be written as. */
export function blockedFormats(cff: boolean): number[] {
	return cff ? [2] : [];
}

// a runtime import of output-prefs pulls the settings store into subset.worker
export function subsetName(
	fileName: string,
	format: Format,
	mode: SettingValue<'output.fileNames'> = 'suffix',
): string {
	const stem = fileName.replace(/\.(ttf|otf|woff2?)$/i, '');
	return mode === 'original'
		? `${stem}.${format.ext}`
		: `${stem}-subset.${format.ext}`;
}

export function fontFaceCss(face: {
	family: string;
	file: string;
	format: Format;
	weight: string;
	stretch?: string;
	italic: boolean;
	ranges: Range[];
}): string {
	return `@font-face {
  font-family: '${face.family.replace(/['\\]/g, '\\$&')}';
  src: url('${face.file.replace(/['\\]/g, '\\$&')}') format('${face.format.css}');
  font-weight: ${face.weight};${face.stretch ? `\n  font-stretch: ${face.stretch};` : ''}
  font-style: ${face.italic ? 'italic' : 'normal'};
  font-display: swap;
  unicode-range: ${unicodeRange(face.ranges)};
}`;
}
