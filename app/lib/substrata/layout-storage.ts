import { lsGet, lsSet } from 'delphitools-v2/lib/local-storage';

/* layout persists independently */

const PREFIX = 'substrata:layout:';

export function loadLayout<T>(key: string, fallback: T): T {
	try {
		const raw = lsGet(PREFIX + key);
		if (raw == null) return fallback;
		return JSON.parse(raw) as T;
	} catch {
		return fallback;
	}
}

export function saveLayout(key: string, value: unknown): void {
	lsSet(PREFIX + key, JSON.stringify(value));
}
