import { getSetting } from 'delphitools-v2/lib/settings/store';

/** Dev builds are always in developer mode; production follows system.developerMode. Autotracked. */
export function developerMode(): boolean {
	return import.meta.env.DEV || getSetting('system.developerMode');
}
