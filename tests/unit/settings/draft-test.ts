import { module, test } from 'qunit';
import { SettingsDraft } from 'delphitools-v2/components/settings/draft';
import {
	getSetting,
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';

const live = { get: getSetting, set: setSetting };

module('Unit | settings | draft', function (hooks) {
	hooks.beforeEach(function () {
		useStorageForTests(null);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('set writes through at once', function (assert) {
		const draft = new SettingsDraft(live);
		draft.set('appearance.mode', 'dark');
		assert.strictEqual(getSetting('appearance.mode'), 'dark');
		assert.strictEqual(draft.get('appearance.mode'), 'dark');
		assert.true(draft.touched('appearance.mode'));
		assert.false(draft.touched('a11y.sounds'));
	});

	test('discard restores the value before the first change', function (assert) {
		setSetting('colour.notation', 'oklch');
		const draft = new SettingsDraft(live);
		draft.set('colour.notation', 'rgb');
		draft.set('colour.notation', 'hsl');
		draft.discard();
		assert.strictEqual(getSetting('colour.notation'), 'oklch');
		assert.false(draft.touched('colour.notation'));
	});

	test('keep ends the session; a later discard changes nothing', function (assert) {
		const draft = new SettingsDraft(live);
		draft.set('a11y.sounds', true);
		draft.keep();
		draft.discard();
		assert.true(getSetting('a11y.sounds'));
	});

	test('discard rewrites only touched ids', function (assert) {
		const writes: string[] = [];
		const draft = new SettingsDraft({
			get: getSetting,
			set: (id, v) => {
				writes.push(id);
				setSetting(id, v);
			},
		});
		draft.set('output.clock', '24');
		setSetting('colour.hexHash', false);
		writes.length = 0;
		draft.discard();
		assert.deepEqual(writes, ['output.clock']);
		assert.false(
			getSetting('colour.hexHash'),
			'untouched id keeps the other change',
		);
	});
});
