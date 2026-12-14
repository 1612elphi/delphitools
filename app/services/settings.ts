import Service from '@ember/service';
import type {
	SettingId,
	SettingValue,
} from 'delphitools-v2/lib/settings/schema';
import {
	clearEverything,
	disableStorage,
	enableStorage,
	exportSettings,
	getSetting,
	importSettings,
	resetSetting,
	setSetting,
	settingsAllowed,
	settingsAvailable,
	settingsUsage,
} from 'delphitools-v2/lib/settings/store';

export default class SettingsService extends Service {
	get available(): boolean {
		return settingsAvailable();
	}

	get allowed(): boolean {
		return settingsAllowed();
	}

	enable = enableStorage;
	disable = disableStorage;

	get<K extends SettingId>(id: K): SettingValue<K> {
		return getSetting(id);
	}

	set<K extends SettingId>(id: K, value: SettingValue<K>): void {
		setSetting(id, value);
	}

	reset(id?: SettingId): void {
		resetSetting(id);
	}

	exportJSON(): string {
		return exportSettings();
	}

	importJSON(text: string) {
		return importSettings(text);
	}

	clearEverything = clearEverything;
	usage = settingsUsage;
}

declare module '@ember/service' {
	interface Registry {
		settings: SettingsService;
	}
}
