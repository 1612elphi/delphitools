import { getSetting } from 'delphitools-v2/lib/settings/store';
import { INPUT_PREFIX } from 'delphitools-v2/lib/settings/storage';
import { allowedStorage } from 'delphitools-v2/lib/local-storage';

/** UTF-16 chars a tool may keep; a larger input is not remembered */
export const INPUT_CAP = 100_000;

const keyOf = (toolId: string) => `${INPUT_PREFIX}${toolId}`;

/** the tool's last input; null when none or privacy.rememberInputs is off */
export function recallInput(toolId: string): string | null {
	if (!getSetting('privacy.rememberInputs')) return null;
	try {
		return allowedStorage()?.getItem(keyOf(toolId)) ?? null;
	} catch {
		return null;
	}
}

/** '' or an input over INPUT_CAP removes the stored one */
export function rememberInput(toolId: string, value: string): void {
	if (!getSetting('privacy.rememberInputs')) return;
	try {
		if (value && value.length <= INPUT_CAP)
			allowedStorage()?.setItem(keyOf(toolId), value);
		else allowedStorage()?.removeItem(keyOf(toolId));
	} catch {
		// quota: the input is not remembered
	}
}

/** every tool's stored input; for privacy.rememberInputs turning off */
export function forgetInputs(): void {
	const storage = allowedStorage();
	if (!storage) return;
	try {
		const keys: string[] = [];
		for (let i = 0; i < storage.length; i++) {
			const key = storage.key(i);
			if (key?.startsWith(INPUT_PREFIX)) keys.push(key);
		}
		for (const key of keys) storage.removeItem(key);
	} catch {
		// ignore
	}
}
