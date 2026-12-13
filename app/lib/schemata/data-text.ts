import {
	formatTimestamp,
	parseTimestamp,
	type Cue,
} from 'delphitools-v2/lib/subtitles';

export const DELIMITERS = [',', ';', '\t'];

function countOutsideQuotes(line: string, delimiter: string): number {
	let count = 0;
	let quoted = false;
	for (const char of line) {
		if (char === '"') quoted = !quoted;
		else if (char === delimiter && !quoted) count++;
	}
	return count;
}

export function sniffDelimiter(text: string): string {
	const line = text.slice(0, text.search(/\r|\n|$/));
	let best = ',';
	let most = 0;
	for (const delimiter of DELIMITERS) {
		const count = countOutsideQuotes(line, delimiter);
		if (count > most) [best, most] = [delimiter, count];
	}
	return best;
}

/** RFC 4180 fields; a final line break adds no row. */
export function parseCsv(
	text: string,
	delimiter = sniffDelimiter(text),
): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const char = text[i]!;
		if (quoted) {
			if (char !== '"') field += char;
			else if (text[i + 1] === '"') {
				field += '"';
				i++;
			} else quoted = false;
		} else if (char === '"' && field === '') quoted = true;
		else if (char === delimiter) {
			row.push(field);
			field = '';
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && text[i + 1] === '\n') i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else field += char;
	}
	if (field !== '' || row.length) rows.push([...row, field]);
	return rows;
}

export function cellText(value: unknown): string {
	if (value === null || value === undefined) return '';
	return typeof value === 'string' ? value : JSON.stringify(value);
}

export function writeCsv(rows: unknown[][], delimiter = ','): string {
	const needsQuotes = new RegExp(`["\\r\\n${delimiter}]`);
	return rows
		.map(
			(row) =>
				row
					.map((value) => {
						const cell = cellText(value);
						return needsQuotes.test(cell)
							? `"${cell.replaceAll('"', '""')}"`
							: cell;
					})
					.join(delimiter) + '\r\n',
		)
		.join('');
}

// only round-trip numbers convert
const typed = (cell: string) =>
	cell !== '' && String(Number(cell)) === cell ? Number(cell) : cell;

export function csvToRecords(text: string): Record<string, unknown>[] {
	const [header = [], ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
	return rows.map((row) =>
		Object.fromEntries(
			header.map((name, i) => [name, typed(row[i] ?? '')]),
		),
	);
}

export interface Table {
	columns: string[];
	rows: unknown[][];
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

// writers recurse per level
const MAX_DEPTH = 500;

/**
 * `value` with every reference back to an enclosing object (a YAML alias to its own ancestor) replaced by null, in place.
 * Throws when nesting is deeper than `MAX_DEPTH`; walks iteratively, and shared subtrees once.
 */
export function acyclic(value: unknown): unknown {
	const open = new Set<object>();
	const heights = new Map<object, number>();
	const stack: {
		node: Record<string, unknown>;
		keys: string[];
		height: number;
	}[] = [];
	const enter = (node: object) => {
		if (stack.length >= MAX_DEPTH) throw new Error('too deep');
		open.add(node);
		stack.push({
			node: node as Record<string, unknown>,
			keys: Object.keys(node).reverse(),
			height: 1,
		});
	};
	if (typeof value === 'object' && value) enter(value);
	while (stack.length) {
		const top = stack.at(-1)!;
		const key = top.keys.pop();
		if (key === undefined) {
			stack.pop();
			open.delete(top.node);
			heights.set(top.node, top.height);
			const parent = stack.at(-1);
			if (parent)
				parent.height = Math.max(
					parent.height,
					top.height + 1,
				);
			continue;
		}
		const child = top.node[key];
		if (typeof child !== 'object' || !child) continue;
		const height = heights.get(child);
		if (open.has(child)) top.node[key] = null;
		else if (height === undefined) enter(child);
		else if (stack.length + height > MAX_DEPTH)
			throw new Error('too deep');
		else top.height = Math.max(top.height, height + 1);
	}
	return value;
}

/**
 * A table is an array of objects (columns are the union of their keys) or an array of arrays (the first is the header).
 * An object with one key, or with one array among its values, is replaced by that value first,
 * so `{ people: { person: [...] } }` and `{ title: 'x', people: [...] }` are tables.
 */
export function tableOf(value: unknown): Table {
	while (isRecord(value)) {
		const values = Object.values(value);
		const arrays = values.filter(Array.isArray);
		if (values.length === 1) value = values[0];
		else if (arrays.length === 1) value = arrays[0];
		else break;
	}
	if (Array.isArray(value) && value.length) {
		if (value.every(Array.isArray) && value[0]!.length) {
			const [header, ...rows] = value as unknown[][];
			return { columns: header!.map(cellText), rows };
		}
		if (value.every(isRecord)) {
			const columns = [
				...new Set(
					value.flatMap((row) =>
						Object.keys(row),
					),
				),
			];
			if (columns.length)
				return {
					columns,
					rows: value.map((row) =>
						columns.map((c) => row[c]),
					),
				};
		}
	}
	throw new Error('no rows found');
}

// xml 1.0 char production
const NOT_XML_CHAR =
	/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

const escapeXml = (text: string) =>
	text
		.replace(NOT_XML_CHAR, '')
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');

export function markdownTable({ columns, rows }: Table): string {
	const line = (cells: unknown[]) =>
		`| ${cells
			.map((cell) =>
				cellText(cell)
					.replaceAll('|', '\\|')
					.replace(/\r?\n/g, '<br>'),
			)
			.join(' | ')} |\n`;
	return (
		line(columns) +
		line(columns.map(() => '---')) +
		rows.map(line).join('')
	);
}

export function htmlTable({ columns, rows }: Table): string {
	const line = (tag: string, cells: unknown[]) =>
		`\t\t<tr>${cells
			.map(
				(cell) =>
					`<${tag}>${escapeXml(cellText(cell))}</${tag}>`,
			)
			.join('')}</tr>\n`;
	return `<table>\n\t<thead>\n${line('th', columns)}\t</thead>\n\t<tbody>\n${rows
		.map((row) => line('td', row))
		.join('')}\t</tbody>\n</table>\n`;
}

// __proto__ is a name too
const put = (out: object, key: string, value: unknown) =>
	Object.defineProperty(out, key, {
		value,
		enumerable: true,
		writable: true,
		configurable: true,
	});

function elementValue(element: Element): unknown {
	const out: Record<string, unknown> = {};
	for (const attribute of element.attributes)
		put(out, `@${attribute.name}`, attribute.value);
	let text = '';
	for (const node of element.childNodes) {
		if (node instanceof Element) {
			const value = elementValue(node);
			const name = node.nodeName;
			const seen = Object.hasOwn(out, name)
				? out[name]
				: undefined;
			if (seen === undefined) put(out, name, value);
			else if (Array.isArray(seen)) seen.push(value);
			else put(out, name, [seen, value]);
		} else if (
			node.nodeType === Node.TEXT_NODE ||
			node.nodeType === Node.CDATA_SECTION_NODE
		)
			text += node.nodeValue;
	}
	text = text.trim();
	if (!Object.keys(out).length) return text;
	if (text) put(out, '#text', text);
	return out;
}

/** Attributes become `@name` keys, mixed text becomes `#text`, a repeated child becomes an array. */
export function xmlToValue(text: string): unknown {
	const doc = new DOMParser().parseFromString(text, 'application/xml');
	if (doc.querySelector('parsererror')) throw new Error('invalid XML');
	const root = doc.documentElement;
	return put({}, root.nodeName, elementValue(root));
}

const xmlName = (key: string) =>
	key.replace(/[^\w.-]/g, '_').replace(/^(?=[\d.-])/, '_') || '_';

function xmlElement(name: string, value: unknown, depth: number): string {
	if (Array.isArray(value))
		return value
			.map((item) =>
				xmlElement(
					Array.isArray(item) ? 'item' : name,
					item,
					depth,
				),
			)
			.join('');
	const pad = '\t'.repeat(depth);
	const tag = xmlName(name);
	if (!isRecord(value))
		return `${pad}<${tag}>${escapeXml(cellText(value))}</${tag}>\n`;
	let attributes = '';
	let children = '';
	let text = '';
	for (const [key, child] of Object.entries(value)) {
		if (key.startsWith('@'))
			attributes += ` ${xmlName(key.slice(1))}="${escapeXml(cellText(child))}"`;
		else if (key === '#text') text = escapeXml(cellText(child));
		else children += xmlElement(key, child, depth + 1);
	}
	if (!children) return `${pad}<${tag}${attributes}>${text}</${tag}>\n`;
	return `${pad}<${tag}${attributes}>\n${text ? `${pad}\t${text}\n` : ''}${children}${pad}</${tag}>\n`;
}

/** The inverse of `xmlToValue`; a value that is not a one-key object goes under `root`, array members under `item`. */
export function valueToXml(value: unknown): string {
	const [name, content] =
		isRecord(value) &&
		Object.keys(value).length === 1 &&
		!Array.isArray(Object.values(value)[0])
			? Object.entries(value)[0]!
			: [
					'root',
					Array.isArray(value)
						? { item: value }
						: value,
				];
	return `<?xml version="1.0" encoding="UTF-8"?>\n${xmlElement(name, content, 0)}`;
}

/** JSON-safe copies of the values database engines return: bigint, Date and bytes. */
export function plain(value: unknown): unknown {
	if (typeof value === 'bigint')
		return Number.isSafeInteger(Number(value))
			? Number(value)
			: value.toString();
	if (value instanceof Date)
		return Number.isNaN(value.getTime())
			? null
			: value.toISOString();
	if (value instanceof Uint8Array)
		return Array.from(value, (b) =>
			b.toString(16).padStart(2, '0'),
		).join('');
	if (Array.isArray(value)) return value.map(plain);
	if (isRecord(value))
		return Object.fromEntries(
			Object.entries(value).map(([k, v]) => [k, plain(v)]),
		);
	return value;
}

export function parseAss(text: string): Cue[] {
	let fields = [
		'layer',
		'start',
		'end',
		'style',
		'name',
		'marginl',
		'marginr',
		'marginv',
		'effect',
		'text',
	];
	const cues: Cue[] = [];
	for (const line of text.split(/\r?\n/)) {
		if (line.startsWith('Format:') && /\bText\s*$/.test(line))
			fields = line
				.slice(7)
				.split(',')
				.map((f) => f.trim().toLowerCase());
		if (!line.startsWith('Dialogue:')) continue;
		const parts = line.slice(9).split(',');
		// text field holds commas
		const body = parts.slice(fields.length - 1).join(',');
		const start = parseTimestamp(
			parts[fields.indexOf('start')] ?? '',
		);
		const end = parseTimestamp(parts[fields.indexOf('end')] ?? '');
		if (start === null || end === null) continue;
		cues.push({
			start,
			end,
			text: body
				.replace(/\{[^}]*\}/g, '')
				.replace(/\\[Nn]/g, '\n')
				.replaceAll('\\h', ' ')
				.trim(),
		});
	}
	return cues;
}

// ass h:mm:ss.cc, unbounded hours
const assTime = (ms: number) =>
	formatTimestamp(ms, '.').replace(/^0/, '').slice(0, -1);

export function writeAss(cues: Cue[]): string {
	return `[Script Info]
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,2,2,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${cues
	.map(
		(cue) =>
			`Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Default,,0,0,0,,${cue.text.replace(/\r?\n/g, '\\N')}\n`,
	)
	.join('')}`;
}

/** Runs of printable ASCII of at least `min` bytes, one per line; `state.run` carries a run across calls. */
export function printableRuns(
	bytes: Uint8Array,
	min: number,
	state: { run: string },
): string {
	let out = '';
	let start = 0;
	const close = (end: number) => {
		state.run += String.fromCharCode(...bytes.subarray(start, end));
		if (state.run.length >= min) out += `${state.run}\n`;
		state.run = '';
	};
	for (let i = 0; i < bytes.length; i++) {
		const byte = bytes[i]!;
		if ((byte >= 0x20 && byte < 0x7f) || byte === 0x09) {
			// fromCharCode argument limit
			if (i - start >= 0x8000) {
				state.run += String.fromCharCode(
					...bytes.subarray(start, i),
				);
				start = i;
			}
		} else {
			close(i);
			start = i + 1;
		}
	}
	state.run += String.fromCharCode(...bytes.subarray(start));
	return out;
}

const YAML_LINE =
	/^\s*(- )?("[^"]+"|'[^']+'|[A-Za-z_][\w./-]*):(\s|$)|^\s*- \S/;
const YAML_KEY = /^\s*(- )?("[^"]+"|'[^']+'|[A-Za-z_][\w./-]*):(\s|$)/;
// adjacent quantifiers backtrack cubically
const TOML_TABLE = /^\s*\[\[?[^\]\n]+\]\]?\s*(#.*)?$/;
const TOML_PAIR =
	/^\s*[\w"'-]+(\s*\.\s*[\w"'-]+)*\s*=\s*(["'\d+\-[{]|true|false|inf|nan)/;

function sameDelimiterCount(lines: string[]): boolean {
	return DELIMITERS.some((delimiter) => {
		const count = countOutsideQuotes(lines[0]!, delimiter);
		// prose has commas too
		const enough =
			count > 1 || delimiter !== ',' || lines.length > 2;
		return (
			count > 0 &&
			lines.length > 1 &&
			enough &&
			lines.every(
				(line) =>
					countOutsideQuotes(line, delimiter) ===
					count,
			)
		);
	});
}

/**
 * A closer type for text that libmagic reports as text/plain, or null.
 * `head` can end mid-document, so nothing here needs a complete parse.
 */
export function detect(
	head: Uint8Array,
	file: File,
	mime: string,
): string | null {
	if (mime !== 'text/plain') return null;
	const text = new TextDecoder()
		.decode(head)
		.replace(/^\uFEFF/, '')
		.trimStart();
	const whole = file.size <= head.length;

	if (text.startsWith('WEBVTT')) return 'text/vtt';
	if (/^\d+\r?\n\d\d:\d\d:\d\d[,.]\d{3} --> /.test(text))
		return 'application/x-subrip';
	if (/^\[Script Info\]/i.test(text)) return 'text/x-ass';

	if (/^[{[]/.test(text)) {
		if (!whole && /^(\{\s*"|\[\s*[[{"\d\-tfn])/.test(text))
			return 'application/json';
		try {
			JSON.parse(text);
			return 'application/json';
		} catch {
			// toml, yaml start likewise
		}
	}

	if (
		/^<\?xml\s/.test(text) ||
		(/^<[A-Za-z_][\w:.-]*[\s>/]/.test(text) &&
			!/^<html[\s>]/i.test(text) &&
			(!whole || text.trimEnd().endsWith('>')))
	)
		return 'application/xml';

	const all = text.split(/\r?\n/);
	if (!whole) all.pop();
	const lines = all
		.filter((line) => line.trim() && !/^\s*#/.test(line))
		.slice(0, 50);
	if (!lines.length) return null;
	const share = (test: (line: string) => boolean) =>
		lines.filter(test).length / lines.length;

	if (
		lines.some((line) => TOML_PAIR.test(line)) &&
		share((l) => TOML_PAIR.test(l) || TOML_TABLE.test(l)) >= 0.8
	)
		return 'application/toml';

	const body = lines.filter((line) => !/^(---|\.\.\.)\s*$/.test(line));
	if (
		body.filter((line) => YAML_KEY.test(line)).length >= 2 &&
		body.filter((line) => YAML_LINE.test(line)).length /
			body.length >=
			0.8
	)
		return 'application/yaml';

	if (sameDelimiterCount(lines.slice(0, 10))) return 'text/csv';
	return null;
}
