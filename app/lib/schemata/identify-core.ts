import { FORMATS, canonical } from './format-names';
import type { Part } from './polyglot';

export type Kind = 'image' | 'audio' | 'video' | 'text' | 'binary';

export interface Identity {
	mime: string;
	/** label, then libmagic details */
	description: string;
	/** the format in words a user knows, for example "MP4 video" */
	label: string;
	/** the format in one short token for tight places, for example "MP4" */
	short: string;
	kind: Kind;
	extension: string;
	mismatch: boolean;
	/** other files inside this one, empty for most */
	also: Part[];
}

// ooxml types contain xml
const TEXT_TYPES = /[/+](json|xml|yaml|toml|sql|x-subrip)$/;

export function kindOf(mime: string): Kind {
	const [family] = mime.split('/');
	if (family === 'image' || family === 'audio' || family === 'video')
		return family;
	if (family === 'text' || TEXT_TYPES.test(mime)) return 'text';
	return 'binary';
}

export function extensionOf(name: string): string {
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function extensionMismatch(name: string, mime: string): boolean {
	const extension = extensionOf(name);
	if (!extension || mime === 'application/octet-stream') return false;
	const owners = Object.keys(FORMATS).filter((type) =>
		FORMATS[type]!.slice(2).includes(extension),
	);
	if (!owners.length || owners.includes(canonical(mime))) return false;
	// text as text passes
	const text = kindOf(mime) === 'text';
	return !owners.some((type) => text && kindOf(type) === 'text');
}

const firstPart = (description: string) =>
	description
		.split(/,| - /)[0]!
		.replace(/"[^"]*"?/g, '')
		.trim();

export function labelOf(mime: string, description: string): string {
	return FORMATS[mime]?.[0] ?? (firstPart(description) || 'Unknown');
}

export function shortOf(mime: string, extension = ''): string {
	const listed = FORMATS[mime]?.[1];
	if (listed) return listed;
	const subtype = (mime.split('/')[1] ?? '')
		.replace(/^(x-|vnd\.)/, '')
		.split(/[.+]/)[0]!;
	if (subtype && subtype.length <= 6) return subtype.toUpperCase();
	return extension && extension.length <= 6
		? extension.toUpperCase()
		: 'FILE';
}

// libmagic parts worth showing
const INFORMS = [
	/\b\d{2,} ?x ?\d{2,}\b/,
	/^version [\w.]+$/i,
	/\b\d+[- ]bits?\b/,
	/\b(k?Hz|kbps)\b/,
	/^(mono|stereo)\b/i,
	/\bpage\(s\)/,
	/\b(Opus|Vorbis|FLAC|VP[89]|AV1|PCM|H\.26[45]|HEVC|AVC|Theora|TrueType|CFF|RGBA?|CMYK)\b/,
];
/** The identity a file of this type gets, without its bytes. */
export function identityOf(type: string): Identity {
	const mime = canonical(type);
	const label = labelOf(mime, '');
	const extension = FORMATS[mime]?.[2] ?? '';
	return {
		mime,
		description: label,
		label,
		short: shortOf(mime, extension),
		kind: kindOf(mime),
		extension,
		mismatch: false,
		also: [],
	};
}

const PART_CHARS = 32;
const MAX_PARTS = 6;

export function cleanDescription(description: string, label: string): string {
	const parts = description
		.replace(/\s*\[[^\]]*\]/g, '')
		.replace(/"[^"]*"?/g, '')
		.replace(/\s+\([^)]*\)/g, '')
		.split(/,| - /)
		.slice(1)
		.map((part) => part.trim())
		.filter(
			(part) =>
				part.length <= PART_CHARS &&
				!part.includes('\\') &&
				INFORMS.some((re) => re.test(part)),
		);
	return [label, ...parts].slice(0, MAX_PARTS).join(', ');
}
