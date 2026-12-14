import type SettingsService from 'delphitools-v2/services/settings';
import type {
	SettingId,
	SettingValue,
} from 'delphitools-v2/lib/settings/schema';

type Live = Pick<SettingsService, 'get' | 'set'>;

/**
 * The settings sheet's session: changes write through at once, and the
 * value each id had before its first change is kept so Cancel can put it
 * back. Ids the session never touched are never rewritten.
 */
export class SettingsDraft {
	#settings: Live;
	#before = new Map<SettingId, unknown>();

	constructor(settings: Live) {
		this.#settings = settings;
	}

	get<K extends SettingId>(id: K): SettingValue<K> {
		return this.#settings.get(id);
	}

	set<K extends SettingId>(id: K, v: SettingValue<K>): void {
		if (!this.#before.has(id))
			this.#before.set(id, this.#settings.get(id));
		this.#settings.set(id, v);
	}

	/** the session changed this id */
	touched(id: SettingId): boolean {
		return this.#before.has(id);
	}

	/** Cancel: every touched id back to its value before the session */
	discard(): void {
		for (const [id, v] of this.#before)
			this.#settings.set(id, v as SettingValue<typeof id>);
		this.#before.clear();
	}

	/** OK: keep the changes */
	keep(): void {
		this.#before.clear();
	}
}
