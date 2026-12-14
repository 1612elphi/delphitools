import {
	getSetting,
	setSetting,
	subscribeSettings,
} from 'delphitools-v2/lib/settings/store';

/** persist only after opt-in */

type Listener = () => void;

export function persistencePref(key: string) {
	const listeners = new Set<Listener>();
	return {
		get: (): boolean => {
			if (typeof localStorage === 'undefined') return false;
			try {
				return localStorage.getItem(key) === '1';
			} catch {
				return false;
			}
		},
		set: (enabled: boolean): void => {
			if (typeof localStorage !== 'undefined') {
				try {
					if (enabled)
						localStorage.setItem(key, '1');
					else localStorage.removeItem(key);
				} catch {
					// ignore storage errors
				}
			}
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
