import {
	PAPER_UNITS,
	SCHEMA,
	SCHEMA_VERSION,
	validate,
	type SettingId,
	type SettingValues,
} from './schema';

export const STORAGE_KEY = 'dt:settings';

const LEGACY: Record<string, (raw: string) => [SettingId, unknown]> = {
	theme: (raw) => ['appearance.mode', raw],
	'colour-notation': (raw) => ['colour.notation', raw],
	// paper-sizes stored the unit index; 'in' predates the index
	paperSizeUnit: (raw) => [
		'output.units',
		PAPER_UNITS[raw === 'in' ? 2 : Number(raw)],
	],
	'errata:comment-author': (raw) => ['tools.commentAuthor', raw],
	'substrata:guides': (raw) => {
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		// pre-guides prefs had rulers on by default
		if (parsed.guides === undefined) parsed.rulers = true;
		return [
			'tools.substrataGuides',
			{
				...SCHEMA['tools.substrataGuides'].default,
				...parsed,
			},
		];
	},
	// any non-empty value forced wasm; '' was off
	'substrata:forceWasm': (raw) => [
		'tools.forceWasm',
		raw ? true : undefined,
	],
	'dt-canon-expanded': (raw) => ['ui.canonExpanded', JSON.parse(raw)],
	// opt-ins stored '1' when on and nothing when off
	'substrata:persist': (raw) => [
		'tools.substrataAutosave',
		raw === '1' ? true : undefined,
	],
	'errata:persist': (raw) => [
		'tools.errataAutosave',
		raw === '1' ? true : undefined,
	],
};

export const LEGACY_KEYS = Object.keys(LEGACY);

/** documents and opt-ins that are not settings; cleared by clearEverything */
export const DOCUMENT_KEYS = [
	'errata:signatures',
	'errata:onboarding-seen',
	'delphitools-scratchpad',
	'delphitools-editor',
	'dt-recipe-text',
	'svg-optimiser-input',
	'flow-bag',
	'schemata-turbo',
	'substrata:assets',
	'substrata:onboarding-seen',
];
/** remember-inputs.ts: one key per tool id */
export const INPUT_PREFIX = 'dt:input:';
export const DOCUMENT_PREFIXES = ['substrata:layout:', INPUT_PREFIX];

/** dexie database names: flow-store.ts, errata/write/library.ts, substrata/db.ts */
export const DATABASES = ['flow', 'errata', 'substrata'];

/** null when localStorage is missing, disabled or throws (Safari private mode) */
export function probeStorage(): Storage | null {
	try {
		const storage = globalThis.localStorage;
		if (!storage) return null;
		const probe = `${STORAGE_KEY}:probe`;
		storage.setItem(probe, '1');
		storage.removeItem(probe);
		return storage;
	} catch {
		return null;
	}
}

export function parseStored(text: string | null): SettingValues {
	if (!text) return {};
	try {
		const parsed = JSON.parse(text) as { values?: unknown };
		return validate(parsed?.values).values;
	} catch {
		return {};
	}
}

export function serialise(values: SettingValues, space?: number): string {
	return JSON.stringify({ v: SCHEMA_VERSION, values }, null, space);
}

export function readValues(storage: Storage): SettingValues {
	try {
		return parseStored(storage.getItem(STORAGE_KEY));
	} catch {
		return {};
	}
}

export function writeValues(storage: Storage, values: SettingValues): void {
	try {
		storage.setItem(STORAGE_KEY, serialise(values));
	} catch {
		// quota: the value lasts this visit
	}
}

/** moves legacy keys into dt:settings; an id already set wins over its legacy key */
export function migrateLegacy(storage: Storage): SettingValues {
	const values = readValues(storage) as Record<string, unknown>;
	let found = false;
	for (const key of LEGACY_KEYS) {
		let raw: string | null;
		try {
			raw = storage.getItem(key);
		} catch {
			continue;
		}
		if (raw === null) continue;
		found = true;
		try {
			const [id, value] = LEGACY[key]!(raw);
			if (!(id in values) && SCHEMA[id].valid(value))
				values[id] = value;
		} catch {
			// unparseable legacy value: dropped
		}
	}
	if (!found) return values;
	writeValues(storage, values);
	for (const key of LEGACY_KEYS) {
		try {
			storage.removeItem(key);
		} catch {
			// ignore
		}
	}
	return values;
}

export interface ImportResult {
	ok: boolean;
	values: SettingValues;
	dropped: string[];
}

/** accepts the export shape { v, values } or a bare values object */
export function parseImport(text: string): ImportResult {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { ok: false, values: {}, dropped: [] };
	}
	if (
		typeof parsed !== 'object' ||
		parsed === null ||
		Array.isArray(parsed)
	)
		return { ok: false, values: {}, dropped: [] };
	const body = 'values' in parsed ? parsed.values : parsed;
	return { ok: true, ...validate(body) };
}

const isDocumentKey = (key: string) =>
	DOCUMENT_KEYS.includes(key) ||
	DOCUMENT_PREFIXES.some((prefix) => key.startsWith(prefix));

export interface StorageUsage {
	/** bytes, UTF-16 */
	settings: number;
	documents: number;
	other: number;
	/** navigator.storage.estimate; null where unsupported */
	databases: number | null;
}

export async function storageUsage(
	storage: Storage | null,
): Promise<StorageUsage> {
	const usage: StorageUsage = {
		settings: 0,
		documents: 0,
		other: 0,
		databases: null,
	};
	if (storage) {
		for (let i = 0; i < storage.length; i++) {
			const key = storage.key(i);
			if (key === null) continue;
			const bytes =
				2 *
				(key.length +
					(storage.getItem(key)?.length ?? 0));
			if (key === STORAGE_KEY) usage.settings += bytes;
			else if (isDocumentKey(key)) usage.documents += bytes;
			else usage.other += bytes;
		}
	}
	try {
		const estimate = (await navigator.storage?.estimate?.()) as
			| (StorageEstimate & {
					usageDetails?: { indexedDB?: number };
			  })
			| undefined;
		if (estimate)
			usage.databases =
				estimate.usageDetails?.indexedDB ??
				estimate.usage ??
				null;
	} catch {
		// unsupported
	}
	return usage;
}

function deleteDatabase(name: string): Promise<void> {
	return new Promise((resolve) => {
		try {
			const request = indexedDB.deleteDatabase(name);
			request.onsuccess = request.onerror = () => resolve();
			// open connections finish the delete when they close
			request.onblocked = () => resolve();
		} catch {
			resolve();
		}
	});
}

/** settings, legacy keys, known document keys and the app's IndexedDB databases */
export async function clearStored(storage: Storage | null): Promise<void> {
	if (storage) {
		const keys: string[] = [];
		for (let i = 0; i < storage.length; i++) {
			const key = storage.key(i);
			if (
				key !== null &&
				(key === STORAGE_KEY ||
					LEGACY_KEYS.includes(key) ||
					isDocumentKey(key))
			)
				keys.push(key);
		}
		for (const key of keys) {
			try {
				storage.removeItem(key);
			} catch {
				// ignore
			}
		}
	}
	if (typeof indexedDB !== 'undefined')
		await Promise.all(DATABASES.map(deleteDatabase));
}
