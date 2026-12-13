import { TrackedMap } from 'tracked-built-ins';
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
	probeStorage,
	serialise,
	storageUsage,
	writeValues,
	type StorageUsage,
} from './storage';

type Listener = (ids: SettingId[]) => void;

let storage: Storage | null = null;
let values: SettingValues | null = null;
const versions = new TrackedMap<SettingId, number>();
const listeners = new Set<Listener>();
let listening = false;

function load(): SettingValues {
	if (values) return values;
	storage = probeStorage();
	values = storage ? migrateLegacy(storage) : {};
	if (!listening && typeof window !== 'undefined') {
		listening = true;
		window.addEventListener('storage', onStorage);
	}
	return values;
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
	if (storage) writeValues(storage, next);
	changed(diff(prev, next));
}

/** another tab wrote dt:settings, or cleared storage (key null) */
export function onStorage(event: StorageEvent): void {
	if (event.key !== null && event.key !== STORAGE_KEY) return;
	if (event.storageArea && storage && event.storageArea !== storage)
		return;
	const prev = load();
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

export function settingsAvailable(): boolean {
	load();
	return storage !== null;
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
	await clearStored(storage);
	values = {};
	changed(diff(prev, values));
}

export function settingsUsage(): Promise<StorageUsage> {
	load();
	return storageUsage(storage);
}

/** tests: swap the backing storage (null = unavailable) and drop the cache */
export function useStorageForTests(next: Storage | null | undefined): void {
	values = null;
	load();
	if (next !== undefined) {
		storage = next;
		values = next ? migrateLegacy(next) : {};
	}
}
