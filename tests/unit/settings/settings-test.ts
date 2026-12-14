import { module, test } from 'qunit';
import { createCache, getValue } from '@glimmer/tracking/primitives/cache';
import { setupTest } from 'delphitools-v2/tests/helpers';
import type SettingsService from 'delphitools-v2/services/settings';
import { SCHEMA, validate } from 'delphitools-v2/lib/settings/schema';
import {
	STORAGE_KEY,
	clearStored,
	migrateLegacy,
	parseImport,
	storageUsage,
} from 'delphitools-v2/lib/settings/storage';
import {
	exportSettings,
	getSetting,
	importSettings,
	onStorage,
	resetSetting,
	setSetting,
	settingsAvailable,
	subscribeSettings,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import { settingPref } from 'delphitools-v2/lib/substrata/persistence-pref';

class MemoryStorage implements Storage {
	map = new Map<string, string>();
	get length() {
		return this.map.size;
	}
	key(i: number) {
		return [...this.map.keys()][i] ?? null;
	}
	getItem(key: string) {
		return this.map.get(key) ?? null;
	}
	setItem(key: string, value: string) {
		this.map.set(key, String(value));
	}
	removeItem(key: string) {
		this.map.delete(key);
	}
	clear() {
		this.map.clear();
	}
}

const stored = (storage: Storage) =>
	JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null') as {
		v: number;
		values: Record<string, unknown>;
	} | null;

module('Unit | settings | schema', function () {
	test('every default passes its own validator', function (assert) {
		for (const [id, def] of Object.entries(SCHEMA))
			assert.true(def.valid(def.default), id);
	});

	test('validate drops unknown ids and invalid values', function (assert) {
		const { values, dropped } = validate({
			'appearance.mode': 'dark',
			'appearance.monoFont': 'comic-sans',
			'colour.notation': 'oklch',
			'output.imageQuality': 101,
			'drawer.favourites': ['qr-genny', 3],
			'nope.nothing': true,
		});
		assert.deepEqual(values, {
			'appearance.mode': 'dark',
			'colour.notation': 'oklch',
		});
		assert.deepEqual(dropped.sort(), [
			'appearance.monoFont',
			'drawer.favourites',
			'nope.nothing',
			'output.imageQuality',
		]);
	});

	test('object settings need the exact shape', function (assert) {
		const guides = SCHEMA['tools.substrataGuides'];
		assert.true(
			guides.valid({
				rulers: true,
				guides: true,
				grid: false,
				snap: true,
			}),
		);
		assert.false(
			guides.valid({
				rulers: true,
				guides: true,
				grid: false,
			}),
		);
		assert.false(
			guides.valid({
				rulers: true,
				guides: true,
				grid: false,
				snap: 'yes',
			}),
		);
	});

	test('tool settings reject values the tools cannot use', function (assert) {
		const calc = SCHEMA['tools.calculatorPrecision'];
		assert.true(calc.valid('auto'));
		assert.true(calc.valid(1));
		assert.true(calc.valid(17));
		assert.false(calc.valid(0));
		assert.false(calc.valid(18));
		assert.true(SCHEMA['colour.precision'].valid(0));

		const model = SCHEMA['tools.bgRemovalModel'];
		assert.true(model.valid('briaai/RMBG-1.4'));
		assert.true(model.valid('onnx-community/BiRefNet_lite'));
		assert.false(model.valid(''));
		assert.false(model.valid('RMBG-1.4'));
		assert.false(model.valid('a/b/c'));
		assert.false(model.valid('https://x.test/a'));

		const qr = SCHEMA['tools.qrStyle'];
		const style = {
			dotType: 'classy-rounded',
			cornerSquareType: 'shield',
			cornerDotType: 'cushion',
		};
		assert.true(qr.valid(style));
		assert.false(qr.valid({ ...style, dotType: 'nonsense' }));
		assert.false(
			qr.valid({ ...style, cornerSquareType: 'cushion' }),
		);
		assert.false(qr.valid({ ...style, cornerDotType: 'shield' }));

		const language = SCHEMA['tools.whisperLanguage'];
		assert.true(language.valid(''));
		assert.true(language.valid('de'));
		assert.false(language.valid('xx'));
		assert.false(language.valid(3));

		const art = SCHEMA['appearance.heroArt'];
		assert.true(art.valid('random'));
		assert.true(art.valid('rowan-oats-1'));
		assert.false(art.valid('garbajtools'));
		assert.false(art.valid('/heroes/olive.webp'));

		const angle = SCHEMA['tools.angleUnit'];
		assert.strictEqual(angle.default, 'auto');
		assert.true(angle.valid('deg'));
		assert.true(angle.valid('rad'));
		assert.false(angle.valid('grad'));
	});

	test('non-objects validate to nothing', function (assert) {
		assert.deepEqual(validate(null).values, {});
		assert.deepEqual(validate(['appearance.mode']).values, {});
	});
});

module('Unit | settings | migration', function () {
	const cases: [string, string, string, unknown][] = [
		['theme', 'dark', 'appearance.mode', 'dark'],
		['theme', 'light', 'appearance.mode', 'light'],
		['colour-notation', 'oklch', 'colour.notation', 'oklch'],
		['paperSizeUnit', '3', 'output.units', 'pt'],
		['paperSizeUnit', 'in', 'output.units', 'eighths'],
		[
			'errata:comment-author',
			'Ruby',
			'tools.commentAuthor',
			'Ruby',
		],
		['substrata:forceWasm', '1', 'tools.forceWasm', true],
		['substrata:persist', '1', 'tools.substrataAutosave', true],
		['errata:persist', '1', 'tools.errataAutosave', true],
		[
			'dt-canon-expanded',
			'["qr-genny","paper-sizes"]',
			'ui.canonExpanded',
			['qr-genny', 'paper-sizes'],
		],
		[
			'substrata:guides',
			'{"rulers":true,"guides":false,"grid":true,"snap":false}',
			'tools.substrataGuides',
			{
				rulers: true,
				guides: false,
				grid: true,
				snap: false,
			},
		],
		// pre-guides prefs: rulers were on
		[
			'substrata:guides',
			'{"grid":true}',
			'tools.substrataGuides',
			{ rulers: true, guides: true, grid: true, snap: true },
		],
	];

	for (const [key, raw, id, value] of cases) {
		test(`${key}=${raw} moves to ${id}`, function (assert) {
			const storage = new MemoryStorage();
			storage.setItem(key, raw);
			const values = migrateLegacy(storage) as Record<
				string,
				unknown
			>;
			assert.deepEqual(values[id], value);
			assert.deepEqual(stored(storage)?.values[id], value);
			assert.strictEqual(
				storage.getItem(key),
				null,
				'legacy key removed',
			);
		});
	}

	test('invalid legacy values are dropped and removed', function (assert) {
		const storage = new MemoryStorage();
		storage.setItem('theme', 'sepia');
		storage.setItem('paperSizeUnit', '9');
		storage.setItem('dt-canon-expanded', '{broken');
		storage.setItem('substrata:forceWasm', '');
		assert.deepEqual(migrateLegacy(storage), {});
		assert.strictEqual(storage.length, 1, 'only dt:settings left');
	});

	test('an id already in dt:settings wins over its legacy key', function (assert) {
		const storage = new MemoryStorage();
		storage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				v: 1,
				values: { 'appearance.mode': 'light' },
			}),
		);
		storage.setItem('theme', 'dark');
		assert.strictEqual(
			migrateLegacy(storage)['appearance.mode'],
			'light',
		);
		assert.strictEqual(storage.getItem('theme'), null);
	});

	test('nothing to migrate writes nothing', function (assert) {
		const storage = new MemoryStorage();
		migrateLegacy(storage);
		assert.strictEqual(storage.length, 0);
	});
});

module('Unit | settings | store', function (hooks) {
	let storage: MemoryStorage;

	hooks.beforeEach(function () {
		storage = new MemoryStorage();
		useStorageForTests(storage);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('defaults until set; set persists; reset restores', function (assert) {
		assert.strictEqual(getSetting('appearance.mode'), 'system');
		setSetting('appearance.mode', 'dark');
		assert.strictEqual(getSetting('appearance.mode'), 'dark');
		assert.deepEqual(stored(storage), {
			v: 1,
			values: { 'appearance.mode': 'dark' },
		});
		resetSetting('appearance.mode');
		assert.strictEqual(getSetting('appearance.mode'), 'system');
		assert.deepEqual(stored(storage)?.values, {});
	});

	test('autosave opt-in writes dt:settings only', function (assert) {
		const pref = settingPref('tools.errataAutosave');
		let calls = 0;
		const off = pref.subscribe(() => calls++);
		assert.false(pref.get());
		pref.set(true);
		setSetting('appearance.mode', 'dark');
		off();
		assert.true(pref.get());
		assert.strictEqual(calls, 1, 'listener fires for its id');
		assert.true(stored(storage)?.values['tools.errataAutosave']);
		assert.strictEqual(storage.getItem('errata:persist'), null);
	});

	test('set ignores invalid values', function (assert) {
		// @ts-expect-error not a mode
		setSetting('appearance.mode', 'sepia');
		assert.strictEqual(getSetting('appearance.mode'), 'system');
	});

	test('reset() clears every id', function (assert) {
		setSetting('appearance.mode', 'dark');
		setSetting('colour.notation', 'rgb');
		resetSetting();
		assert.strictEqual(getSetting('colour.notation'), 'hex');
		assert.strictEqual(getSetting('appearance.mode'), 'system');
	});

	test('export and import round trip', function (assert) {
		setSetting('appearance.mode', 'dark');
		setSetting('drawer.favourites', ['qr-genny']);
		const json = exportSettings();
		resetSetting();
		assert.deepEqual(importSettings(json), {
			ok: true,
			dropped: [],
		});
		assert.strictEqual(getSetting('appearance.mode'), 'dark');
		assert.deepEqual(getSetting('drawer.favourites'), ['qr-genny']);
	});

	test('import reports dropped ids and keeps the rest', function (assert) {
		const result = importSettings(
			JSON.stringify({
				v: 1,
				values: {
					'colour.notation': 'lab',
					'colour.hexCase': 'mixed',
					'old.setting': 1,
				},
			}),
		);
		assert.true(result.ok);
		assert.deepEqual(result.dropped.sort(), [
			'colour.hexCase',
			'old.setting',
		]);
		assert.strictEqual(getSetting('colour.notation'), 'lab');
	});

	test('import of non-JSON fails and changes nothing', function (assert) {
		setSetting('colour.notation', 'rgb');
		assert.false(importSettings('{nope').ok);
		assert.false(parseImport('[1]').ok);
		assert.strictEqual(getSetting('colour.notation'), 'rgb');
	});

	test('import accepts a bare values object', function (assert) {
		assert.deepEqual(
			parseImport('{"appearance.mode":"light"}').values,
			{
				'appearance.mode': 'light',
			},
		);
	});

	test('a storage event from another tab updates and notifies', function (assert) {
		const seen: string[][] = [];
		const off = subscribeSettings((ids) => seen.push(ids));
		const next = JSON.stringify({
			v: 1,
			values: { 'colour.notation': 'oklab' },
		});
		storage.setItem(STORAGE_KEY, next);
		window.dispatchEvent(
			new StorageEvent('storage', {
				key: STORAGE_KEY,
				newValue: next,
			}),
		);
		off();
		assert.strictEqual(getSetting('colour.notation'), 'oklab');
		assert.deepEqual(seen, [['colour.notation']]);
	});

	test('storage events for other keys are ignored', function (assert) {
		const seen: string[][] = [];
		const off = subscribeSettings((ids) => seen.push(ids));
		onStorage(
			new StorageEvent('storage', {
				key: 'theme',
				newValue: 'dark',
			}),
		);
		off();
		assert.deepEqual(seen, []);
	});

	test('a storage clear in another tab resets to defaults', function (assert) {
		setSetting('appearance.mode', 'dark');
		onStorage(
			new StorageEvent('storage', {
				key: null,
				newValue: null,
			}),
		);
		assert.strictEqual(getSetting('appearance.mode'), 'system');
	});

	test('autotracking is per id', function (assert) {
		let runs = 0;
		const cache = createCache(() => {
			runs++;
			return getSetting('colour.notation');
		});
		getValue(cache);
		setSetting('appearance.mode', 'dark');
		getValue(cache);
		assert.strictEqual(runs, 1, 'other id does not invalidate');
		setSetting('colour.notation', 'hsl');
		assert.strictEqual(getValue(cache), 'hsl');
		assert.strictEqual(runs, 2);
	});

	test('unavailable storage: in-memory values, available is false', function (assert) {
		useStorageForTests(null);
		assert.false(settingsAvailable());
		setSetting('appearance.mode', 'light');
		assert.strictEqual(getSetting('appearance.mode'), 'light');
		assert.strictEqual(storage.length, 0);
	});

	test('available with a working storage', function (assert) {
		assert.true(settingsAvailable());
	});
});

module('Unit | settings | clear and usage', function () {
	test('clearStored removes settings, legacy and document keys only', async function (assert) {
		const storage = new MemoryStorage();
		storage.setItem(STORAGE_KEY, '{}');
		storage.setItem('theme', 'dark');
		storage.setItem('errata:signatures', '[]');
		storage.setItem('substrata:layout:ringPosition', '1');
		storage.setItem('sidebar-unrelated', 'keep');
		await clearStored(storage);
		assert.deepEqual(
			[...storage.map.keys()],
			['sidebar-unrelated'],
		);
	});

	test('usage groups bytes by key', async function (assert) {
		const storage = new MemoryStorage();
		storage.setItem(STORAGE_KEY, 'ab');
		storage.setItem('dt-recipe-text', 'abcd');
		storage.setItem('x', 'y');
		const usage = await storageUsage(storage);
		assert.strictEqual(
			usage.settings,
			2 * (STORAGE_KEY.length + 2),
		);
		assert.strictEqual(
			usage.documents,
			2 * ('dt-recipe-text'.length + 4),
		);
		assert.strictEqual(usage.other, 4);
	});
});

module('Unit | Service | settings', function (hooks) {
	setupTest(hooks);

	hooks.beforeEach(function () {
		useStorageForTests(new MemoryStorage());
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('get, set and reset through the service', function (assert) {
		const settings = (
			this as unknown as {
				owner: { lookup(n: string): SettingsService };
			}
		).owner.lookup('service:settings');
		assert.true(settings.available);
		settings.set('output.units', 'px');
		const units: 'mm' | 'in' | 'eighths' | 'pt' | 'px' =
			settings.get('output.units');
		assert.strictEqual(units, 'px');
		settings.reset('output.units');
		assert.strictEqual(settings.get('output.units'), 'mm');
		assert.true(settings.importJSON(settings.exportJSON()).ok);
	});
});
