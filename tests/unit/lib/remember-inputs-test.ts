import { module, test } from 'qunit';
import { allowLocalStorage } from 'delphitools-v2/tests/helpers';
import {
	INPUT_CAP,
	forgetInputs,
	recallInput,
	rememberInput,
} from 'delphitools-v2/lib/remember-inputs';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';

module('Unit | lib | remember-inputs', function (hooks) {
	allowLocalStorage(hooks);
	hooks.beforeEach(function () {
		useStorageForTests(null);
		forgetInputs();
	});
	hooks.afterEach(function () {
		forgetInputs();
		useStorageForTests(undefined);
	});

	test('remembers per tool, empty or oversized input removes', function (assert) {
		rememberInput('a', 'one');
		rememberInput('b', 'two');
		assert.strictEqual(recallInput('a'), 'one');
		assert.strictEqual(recallInput('b'), 'two');
		rememberInput('a', '');
		assert.strictEqual(recallInput('a'), null);
		rememberInput('b', 'x'.repeat(INPUT_CAP + 1));
		assert.strictEqual(recallInput('b'), null);
	});

	test('no-op while privacy.rememberInputs is off', function (assert) {
		rememberInput('a', 'kept');
		setSetting('privacy.rememberInputs', false);
		assert.strictEqual(recallInput('a'), null, 'not read');
		rememberInput('a', 'new');
		setSetting('privacy.rememberInputs', true);
		assert.strictEqual(recallInput('a'), 'kept', 'not written');
	});

	test('nothing stored or read until storage is allowed', function (assert) {
		rememberInput('a', 'kept');
		localStorage.removeItem('ls-allowed');
		assert.strictEqual(recallInput('a'), null, 'not read');
		rememberInput('a', 'new');
		localStorage.setItem('ls-allowed', 'true');
		assert.strictEqual(recallInput('a'), 'kept', 'not written');
	});

	test('forgetInputs clears every tool', function (assert) {
		rememberInput('a', 'one');
		rememberInput('b', 'two');
		forgetInputs();
		assert.strictEqual(recallInput('a'), null);
		assert.strictEqual(recallInput('b'), null);
	});
});
