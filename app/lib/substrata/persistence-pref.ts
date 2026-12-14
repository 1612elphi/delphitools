import {
	getSetting,
	setSetting,
	subscribeSettings,
} from 'delphitools-v2/lib/settings/store';
import { lsGet, lsRemove, lsSet } from 'delphitools-v2/lib/local-storage';

/** persist only after opt-in */

type Listener = () => void;

export function persistencePref(key: string) {
	const listeners = new Set<Listener>();
	// lasts the visit when storage is not allowed
	let memory: boolean | undefined;
	return {
		get: (): boolean => memory ?? lsGet(key) === '1',
		set: (enabled: boolean): void => {
			memory = enabled;
			if (enabled) lsSet(key, '1');
			else lsRemove(key);
			for (const l of listeners) l();
		},
		subscribe: (listener: Listener): (() => void) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}

/** persistencePref's shape over a dt:settings boolean */
export function settingPref(
	id: 'tools.substrataAutosave' | 'tools.errataAutosave',
) {
	return {
		get: (): boolean => getSetting(id),
		set: (enabled: boolean): void => setSetting(id, enabled),
		subscribe: (listener: Listener): (() => void) =>
			subscribeSettings((ids) => {
				if (ids.includes(id)) listener();
			}),
	};
}

const pref = settingPref('tools.substrataAutosave');

export const getPersistenceEnabled = pref.get;
export const setPersistenceEnabled = pref.set;
export const subscribePersistence = pref.subscribe;
