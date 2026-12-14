/** 'true' once the person enables storage (decision 17); absent = not allowed */
export const ALLOWED_KEY = 'ls-allowed';

/** null when the browser blocks localStorage */
export function browserStorage(): Storage | null {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		return null;
	}
}

export function storageAllowed(storage = browserStorage()): boolean {
	try {
		return storage?.getItem(ALLOWED_KEY) === 'true';
	} catch {
		return false;
	}
}

/** localStorage, or null until the person enables storage */
export function allowedStorage(): Storage | null {
	const storage = browserStorage();
	return storageAllowed(storage) ? storage : null;
}

export function lsGet(key: string): string | null {
	try {
		return allowedStorage()?.getItem(key) ?? null;
	} catch {
		return null;
	}
}

/** false when not allowed or the write failed (quota) */
export function lsSet(key: string, value: string): boolean {
	const storage = allowedStorage();
	if (!storage) return false;
	try {
		storage.setItem(key, value);
		return true;
	} catch {
		return false;
	}
}

export function lsRemove(key: string): void {
	try {
		allowedStorage()?.removeItem(key);
	} catch {
		// ignore
	}
}
