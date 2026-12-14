import { TrackedMap, TrackedObject } from 'tracked-built-ins';
import {
	ALLOWED_KEY,
	browserStorage,
	storageAllowed,
} from 'delphitools-v2/lib/local-storage';
import {
	SCHEMA,
	SETTING_IDS,
	type SettingId,
	type SettingValue,
	type SettingValues,
} from './schema';
import {
	STORAGE_KEY,
	clearStored,
	migrateLegacy,
	parseImport,
	parseStored,
	serialise,
	storageUsage,
	writeValues,
	type StorageUsage,
} from './storage';

type Listener = (ids: SettingId[]) => void;

let storage: Storage | null = null;
let values: SettingValues | null = null;
const gate = new TrackedObject({ allowed: false });
const versions = new TrackedMap<SettingId, number>();
const listeners = new Set<Listener>();
let listening = false;

function open(next: Storage | null): SettingValues {
	storage = next;
	gate.allowed = storageAllowed(next);
	values = gate.allowed && next ? migrateLegacy(next) : {};
	return values;
}

function load(): SettingValues {
	if (values) return values;
	if (!listening && typeof window !== 'undefined') {
		listening = true;
		window.addEventListener('storage', onStorage);
	}
	return open(browserStorage());
}

function changed(ids: SettingId[]): void {
	if (!ids.length) return;
	for (const id of ids) versions.set(id, (versions.get(id) ?? 0) + 1);
	for (const listener of listeners) listener(ids);
}

function diff(prev: SettingValues, next: SettingValues): SettingId[] {
	return SETTING_IDS.filter(
		(id) => JSON.stringify(prev[id]) !== JSON.stringify(next[id]),
	);
}

function replace(next: SettingValues): void {
	const prev = load();
	values = next;
	if (storage && gate.allowed) writeValues(storage, next);
	changed(diff(prev, next));
}

/** stored values with legacy keys migrated, overridden by this visit's */
function adopt(memory: SettingValues): void {
	gate.allowed = true;
	replace({ ...migrateLegacy(storage!), ...memory });
}

/** another tab wrote dt:settings or ls-allowed, or cleared storage (key null) */
export function onStorage(event: StorageEvent): void {
	if (
		event.key !== null &&
		event.key !== STORAGE_KEY &&
		event.key !== ALLOWED_KEY
	)
		return;
	if (event.storageArea && storage && event.storageArea !== storage)
		return;
	const prev = load();
	if (event.key !== STORAGE_KEY) {
		const allowed = event.newValue === 'true';
		if (allowed === gate.allowed || !storage) return;
		if (allowed) adopt(prev);
		else gate.allowed = false;
		return;
	}
	if (!gate.allowed) return;
	values = parseStored(event.newValue);
	changed(diff(prev, values));
}

/** autotracked per id */
export function getSetting<K extends SettingId>(id: K): SettingValue<K> {
	versions.get(id);
	const value = load()[id];
	return (
		value === undefined ? SCHEMA[id].default : value
	) as SettingValue<K>;
}

/** invalid values are ignored */
export function setSetting<K extends SettingId>(
	id: K,
	value: SettingValue<K>,
): void {
	if (!SCHEMA[id].valid(value)) return;
	replace({ ...load(), [id]: value });
}

export function resetSetting(id?: SettingId): void {
	if (!id) return replace({});
	const next = { ...load() };
	delete next[id];
	replace(next);
}

export function subscribeSettings(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** the browser lets the app use localStorage */
export function settingsAvailable(): boolean {
	load();
	return storage !== null;
}

/** autotracked; false until the person enables storage */
export function settingsAllowed(): boolean {
	load();
	return gate.allowed;
}

/** false when the browser refuses the write */
export function enableStorage(): boolean {
	const memory = load();
	if (!storage) return false;
	if (gate.allowed) return true;
	try {
		storage.setItem(ALLOWED_KEY, 'true');
	} catch {
		return false;
	}
	adopt(memory);
	return true;
}

/** stored data stays; nothing is read or written until enabled again */
export function disableStorage(): void {
	load();
	gate.allowed = false;
	try {
		storage?.setItem(ALLOWED_KEY, 'false');
	} catch {
		// the key stays as it was; this visit still stops writing
	}
}

export function exportSettings(): string {
	return serialise(load(), 2);
}

/** replaces every setting with the valid ones in text */
export function importSettings(text: string): {
	ok: boolean;
	dropped: string[];
} {
	const { ok, values: next, dropped } = parseImport(text);
	if (ok) replace(next);
	return { ok, dropped };
}

export async function clearEverything(): Promise<void> {
	const prev = load();
	await clearStored(gate.allowed ? storage : null);
	values = {};
	changed(diff(prev, values));
}

export function settingsUsage(): Promise<StorageUsage> {
	load();
	return storageUsage(gate.allowed ? storage : null);
}

/** tests: swap the backing storage (null = unavailable) and drop the cache */
export function useStorageForTests(next: Storage | null | undefined): void {
	values = null;
	load();
	if (next !== undefined) open(next);
}
