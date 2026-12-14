import { TrackedMap } from 'tracked-built-ins';
import type SettingsService from 'delphitools-v2/services/settings';
import type {
	SettingId,
	SettingValue,
} from 'delphitools-v2/lib/settings/schema';

/** pending edits in the settings sheet; reads fall back to the live setting */
export class SettingsDraft {
	#settings: Pick<SettingsService, 'get' | 'set'>;
	#changes = new TrackedMap<SettingId, unknown>();

	constructor(settings: Pick<SettingsService, 'get' | 'set'>) {
		this.#settings = settings;
	}

	get<K extends SettingId>(id: K): SettingValue<K> {
		return this.#changes.has(id)
			? (this.#changes.get(id) as SettingValue<K>)
			: this.#settings.get(id);
	}

	set<K extends SettingId>(id: K, v: SettingValue<K>): void {
		if (
			JSON.stringify(v) ===
			JSON.stringify(this.#settings.get(id))
		)
			this.#changes.delete(id);
		else this.#changes.set(id, v);
	}

	get dirty(): boolean {
		return this.#changes.size > 0;
	}

	apply(): void {
		for (const [id, v] of this.#changes)
			this.#settings.set(id, v as SettingValue<typeof id>);
		this.#changes.clear();
	}

	discard(): void {
		this.#changes.clear();
	}
}
