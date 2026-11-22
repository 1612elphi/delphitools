import type { Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import {
	parseSubtitles,
	writeSrt,
	writeVtt,
	type Cue,
} from 'delphitools-v2/lib/subtitles';
import { zipFiles } from 'delphitools-v2/lib/zip-files';
import type { Conversion, Setting, Values } from './convert';
import {
	acyclic,
	csvToRecords,
	htmlTable,
	isRecord,
	markdownTable,
	parseAss,
	plain,
	tableOf,
	valueToXml,
	writeAss,
	writeCsv,
	xmlToValue,
} from './data-text';
import { perFile } from './shared';

let sqliteModule: Promise<Sqlite3Static> | null = null;

function sqlite(): Promise<Sqlite3Static> {
	sqliteModule ??= Promise.all([
		import('@sqlite.org/sqlite-wasm'),
		import('@sqlite.org/sqlite-wasm/sqlite3.wasm?url'),
	]).then(([{ default: init }, { default: url }]) =>
		// types omit options argument
		(init as (options: object) => Promise<Sqlite3Static>)({
			locateFile: () => url,
		}),
	);
	return sqliteModule;
}

type Records = Record<string, unknown>[];

async function openDatabase(file: File) {
	const sqlite3 = await sqlite();
	const bytes = new Uint8Array(await file.arrayBuffer());
	const db = new sqlite3.oo1.DB();
	try {
		db.checkRc(
			sqlite3.capi.sqlite3_deserialize(
				db,
				'main',
				sqlite3.wasm.allocFromTypedArray(bytes),
				bytes.length,
				bytes.length,
				sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE,
			),
		);
	} catch (error) {
		db.close();
		throw error;
	}
	return db;
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

async function sqliteTables(file: File): Promise<Record<string, Records>> {
	const db = await openDatabase(file);
	try {
		const names = db.selectValues(
			"select name from sqlite_schema where type = 'table' and name not like 'sqlite_%'",
		) as string[];
		return Object.fromEntries(
			names.map((name) => [
				name,
				plain(
					db.selectObjects(
						`select * from ${quoted(name)}`,
					),
				) as Records,
			]),
		);
	} finally {
		db.close();
	}
}

async function sqliteSchema(file: File): Promise<string> {
	const db = await openDatabase(file);
	try {
		return db
			.selectValues(
				'select sql from sqlite_schema where sql is not null',
			)
			.map((sql) => `${sql as string};\n`)
			.join('');
	} finally {
		db.close();
	}
}

/** Column names SQLite accepts: none empty, none equal to another ignoring case. */
export function sqlColumns(names: string[]): string[] {
	const seen = new Set<string>();
	return names.map((name, i) => {
		let unique = name || `column_${i + 1}`;
		for (let n = 2; seen.has(unique.toLowerCase()); n++)
			unique = `${name || 'column'}_${n}`;
		seen.add(unique.toLowerCase());
		return unique;
	});
}

async function writeSqlite(value: unknown): Promise<Uint8Array<ArrayBuffer>> {
	const { columns: names, rows } = tableOf(value);
	const columns = sqlColumns(names);
	const sqlite3 = await sqlite();
	const db = new sqlite3.oo1.DB();
	try {
		db.exec(
			`create table data (${columns.map(quoted).join(', ')})`,
		);
		const insert = db.prepare(
			`insert into data values (${columns.map(() => '?').join(', ')})`,
		);
		db.exec('begin');
		for (const row of rows) {
			insert.bind(
				columns.map((_, i) => {
					const cell = row[i] ?? null;
					return typeof cell === 'object' && cell
						? JSON.stringify(cell)
						: (cell as
								| string
								| number
								| null);
				}),
			).stepReset();
		}
		insert.finalize();
		db.exec('commit');
		return sqlite3.capi.sqlite3_js_db_export(db);
	} finally {
		db.close();
	}
}

/** One document as its value, several as an array of them. */
export async function parseYaml(text: string): Promise<unknown> {
	const { parseAllDocuments } = await import('yaml');
	const values = parseAllDocuments(text).map((doc) => {
		if (doc.errors[0]) throw doc.errors[0];
		return doc.toJS() as unknown;
	});
	return values.length > 1 ? values : (values[0] ?? null);
}

async function readJson(file: File): Promise<unknown> {
	const text = await file.text();
	try {
		return JSON.parse(text);
	} catch (error) {
		// ndjson reported as json
		const lines = text.split('\n').filter((line) => line.trim());
		if (lines.length < 2) throw error;
		return lines.map((line) => JSON.parse(line) as unknown);
	}
}

interface Source {
	mimes: string[];
	read: (file: File) => Promise<unknown>;
}

const SOURCES: Record<string, Source> = {
	json: { mimes: ['application/json'], read: readJson },
	yaml: {
		mimes: ['application/yaml'],
		read: async (file) => parseYaml(await file.text()),
	},
	toml: {
		mimes: ['application/toml'],
		read: async (file) =>
			plain(
				(await import('smol-toml')).parse(
					await file.text(),
				),
			),
	},
	csv: {
		mimes: ['text/csv'],
		read: async (file) => csvToRecords(await file.text()),
	},
	xml: {
		mimes: ['application/xml'],
		read: async (file) => xmlToValue(await file.text()),
	},
	parquet: {
		mimes: ['application/vnd.apache.parquet'],
		// ponytail: snappy and uncompressed only; add hyparquet-compressors when gzip or zstd files turn up
		read: async (file) =>
			plain(
				await (
					await import('hyparquet')
				).parquetReadObjects({
					file: await file.arrayBuffer(),
				}),
			),
	},
	sqlite: {
		mimes: ['application/vnd.sqlite3'],
		read: sqliteTables,
	},
};

function sourceOf(mime: string): string | undefined {
	return Object.keys(SOURCES).find((id) =>
		SOURCES[id]!.mimes.includes(mime),
	);
}

const CHECK_LIMIT = 4 << 20;
const parsed = new WeakMap<File, Promise<unknown>>();

function valueOf(file: File, mime: string): Promise<unknown> {
	let value = parsed.get(file);
	if (!value) {
		value = SOURCES[sourceOf(mime)!]!.read(file).then(
			acyclic,
			(error: unknown) => {
				// parser stack overflow
				throw error instanceof RangeError
					? new Error('too deep')
					: error;
			},
		);
		if (file.size <= CHECK_LIMIT) parsed.set(file, value);
	}
	return value;
}

// toml root is table
const toml = async (value: unknown) =>
	(await import('smol-toml')).stringify(
		isRecord(value) ? value : { data: value },
	);

const INDENTS = [2, 4, '\t', 0];
const CSV_DELIMITERS = [',', ';', '\t'];
const delimiterSetting: Setting = {
	id: 'delimiter',
	label: 'Delimiter',
	type: 'choice',
	items: ['Comma', 'Semicolon', 'Tab'],
	initial: 0,
	nerd: true,
};
const delimiterOf = (values: Values) =>
	CSV_DELIMITERS[values['delimiter'] as number]!;
const csvOf = (value: unknown, values: Values) => {
	const { columns, rows } = tableOf(value);
	return writeCsv([columns, ...rows], delimiterOf(values));
};

interface Target {
	id: string;
	label: string;
	ext: string;
	mime: string;
	settings?: Setting[];
	/** throws when unwritable */
	fits?: (value: unknown) => unknown;
	write: (value: unknown, values: Values) => BlobPart | Promise<BlobPart>;
}

const TARGETS: Target[] = [
	{
		id: 'json',
		label: 'JSON',
		ext: 'json',
		mime: 'application/json',
		settings: [
			{
				id: 'indent',
				label: 'Indent',
				type: 'choice',
				items: ['2', '4', 'Tab', 'None'],
				initial: 0,
				nerd: true,
			},
		],
		write: (value, values) =>
			JSON.stringify(
				value,
				null,
				INDENTS[values['indent'] as number],
			) + '\n',
	},
	{
		id: 'yaml',
		label: 'YAML',
		ext: 'yaml',
		mime: 'application/yaml',
		write: async (value) => (await import('yaml')).stringify(value),
	},
	{
		id: 'toml',
		label: 'TOML',
		ext: 'toml',
		mime: 'application/toml',
		fits: toml,
		write: toml,
	},
	{
		id: 'csv',
		label: 'CSV',
		ext: 'csv',
		mime: 'text/csv',
		settings: [delimiterSetting],
		fits: tableOf,
		write: csvOf,
	},
	{
		id: 'xml',
		label: 'XML',
		ext: 'xml',
		mime: 'application/xml',
		write: valueToXml,
	},
	{
		id: 'md-table',
		label: 'Markdown table',
		ext: 'md',
		mime: 'text/markdown',
		fits: tableOf,
		write: (value) => markdownTable(tableOf(value)),
	},
	{
		id: 'html-table',
		label: 'HTML table',
		ext: 'html',
		mime: 'text/html',
		fits: tableOf,
		write: (value) => htmlTable(tableOf(value)),
	},
	{
		id: 'sqlite',
		label: 'SQLite',
		ext: 'sqlite',
		mime: 'application/vnd.sqlite3',
		fits: tableOf,
		write: writeSqlite,
	},
];

const structured: Conversion[] = TARGETS.map((target) => ({
	id: target.id,
	label: target.label,
	ext: target.ext,
	output: { mime: target.mime },
	accepts: (identity) => {
		const source = sourceOf(identity.mime);
		return !!source && source !== target.id;
	},
	check: async (file, identity) => {
		if (file.size > CHECK_LIMIT) return true;
		const value = await valueOf(file, identity.mime);
		await target.fits?.(value);
		return true;
	},
	settings: target.settings ?? [],
	async run(file, identity, values, progress, signal) {
		const value = await valueOf(file, identity.mime);
		signal.throwIfAborted();
		progress(0.5);
		return new Blob([await target.write(value, values)], {
			type: target.mime,
		});
	},
}));

const isSqlite = (identity: { mime: string }) =>
	sourceOf(identity.mime) === 'sqlite';
const anyTable = perFile(async (file: File) => {
	const db = await openDatabase(file);
	try {
		return (
			db.selectValue(
				"select 1 from sqlite_schema where type = 'table' and name not like 'sqlite_%' limit 1",
			) !== undefined
		);
	} finally {
		db.close();
	}
});
const hasTables = async (file: File) =>
	file.size > CHECK_LIMIT || anyTable(file);

const sqliteSql: Conversion = {
	id: 'sql',
	label: 'Schema SQL',
	ext: 'sql',
	output: { mime: 'application/sql' },
	inspection: true,
	accepts: isSqlite,
	check: hasTables,
	settings: [],
	run: async (file) =>
		new Blob([await sqliteSchema(file)], {
			type: 'application/sql',
		}),
};

const sqliteCsv: Conversion = {
	id: 'csv-zip',
	label: 'CSV tables',
	ext: 'zip',
	output: { mime: 'application/zip' },
	accepts: isSqlite,
	check: hasTables,
	settings: [delimiterSetting],
	async run(file, _identity, values, progress, signal) {
		const tables = await sqliteTables(file);
		signal.throwIfAborted();
		progress(0.5);
		return zipFiles(
			Object.entries(tables).map(([name, rows]) => ({
				name: `${name}.csv`,
				blob: new Blob([
					rows.length ? csvOf(rows, values) : '',
				]),
			})),
		);
	},
};

interface SubtitleFormat {
	id: string;
	label: string;
	mime: string;
	parse: (text: string) => Cue[];
	write: (cues: Cue[]) => string;
}

const SUBTITLES: SubtitleFormat[] = [
	{
		id: 'srt',
		label: 'SRT',
		mime: 'application/x-subrip',
		parse: parseSubtitles,
		write: writeSrt,
	},
	{
		id: 'vtt',
		label: 'WebVTT',
		mime: 'text/vtt',
		parse: parseSubtitles,
		write: writeVtt,
	},
	{
		id: 'ass',
		label: 'ASS',
		mime: 'text/x-ass',
		parse: parseAss,
		write: writeAss,
	},
];

const parseCues = async (file: File, identity: { mime: string }) =>
	SUBTITLES.find((format) => format.mime === identity.mime)!.parse(
		await file.text(),
	);
const keptCues = perFile(parseCues);
const cuesOf = (file: File, identity: { mime: string }) =>
	file.size <= CHECK_LIMIT
		? keptCues(file, identity)
		: parseCues(file, identity);

const subtitles: Conversion[] = SUBTITLES.map((target) => ({
	id: target.id,
	label: target.label,
	ext: target.id,
	output: { mime: target.mime },
	accepts: (identity) =>
		identity.mime !== target.mime &&
		SUBTITLES.some((format) => format.mime === identity.mime),
	check: async (file, identity) =>
		(await cuesOf(file, identity)).length > 0,
	settings: [],
	async run(file, identity) {
		const cues = await cuesOf(file, identity);
		if (!cues.length) throw new Error('no cues');
		return new Blob([target.write(cues)], { type: target.mime });
	},
}));

export const DATA_CONVERSIONS: Conversion[] = [
	...structured,
	sqliteSql,
	sqliteCsv,
	...subtitles,
];
