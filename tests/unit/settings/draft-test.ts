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

	test('reads fall back to the live setting', function (assert) {
		const draft = new SettingsDraft(live);
		assert.strictEqual(draft.get('appearance.theme'), 'default');
		setSetting('colour.notation', 'oklch');
		assert.strictEqual(draft.get('colour.notation'), 'oklch');
		assert.false(draft.dirty);
	});

	test('set stays in the draft until apply', function (assert) {
		const draft = new SettingsDraft(live);
		draft.set('appearance.mode', 'dark');
		assert.strictEqual(draft.get('appearance.mode'), 'dark');
		assert.strictEqual(getSetting('appearance.mode'), 'system');
		assert.true(draft.dirty);
		draft.apply();
		assert.strictEqual(getSetting('appearance.mode'), 'dark');
		assert.false(draft.dirty);
	});

	test('discard drops changes', function (assert) {
		const draft = new SettingsDraft(live);
		draft.set('a11y.sounds', true);
		draft.discard();
		assert.false(draft.get('a11y.sounds'));
		assert.false(draft.dirty);
		draft.apply();
		assert.false(getSetting('a11y.sounds'));
	});

	test('setting back to the live value is not dirty', function (assert) {
		const draft = new SettingsDraft(live);
		draft.set('drawer.categoryOrder', ['colour']);
		assert.true(draft.dirty);
		draft.set('drawer.categoryOrder', []);
		assert.false(draft.dirty);
	});

	test('apply writes only changed ids', function (assert) {
		const writes: string[] = [];
		const draft = new SettingsDraft({
			get: getSetting,
			set: (id, v) => {
				writes.push(id);
				setSetting(id, v);
			},
		});
		draft.set('output.clock', '24');
		draft.set('colour.hexHash', false);
		draft.apply();
		assert.deepEqual(writes.sort(), [
			'colour.hexHash',
			'output.clock',
		]);
	});
});
