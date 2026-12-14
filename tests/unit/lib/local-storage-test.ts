import { module, test } from 'qunit';
import { allowLocalStorage } from 'delphitools-v2/tests/helpers';
import {
	ALLOWED_KEY,
	lsGet,
	lsRemove,
	lsSet,
	storageAllowed,
} from 'delphitools-v2/lib/local-storage';

const KEY = 'dt-test:local-storage';

module('Unit | lib | local-storage', function (hooks) {
	allowLocalStorage(hooks);
	hooks.afterEach(() => localStorage.removeItem(KEY));

	test('get, set and remove while allowed', function (assert) {
		assert.true(storageAllowed());
		assert.true(lsSet(KEY, 'a'));
		assert.strictEqual(lsGet(KEY), 'a');
		lsRemove(KEY);
		assert.strictEqual(localStorage.getItem(KEY), null);
	});

	for (const flag of [null, 'false']) {
		test(`ls-allowed ${flag}: no reads, writes or removes`, function (assert) {
			localStorage.setItem(KEY, 'kept');
			if (flag === null) localStorage.removeItem(ALLOWED_KEY);
			else localStorage.setItem(ALLOWED_KEY, flag);
			assert.false(storageAllowed());
			assert.strictEqual(lsGet(KEY), null);
			assert.false(lsSet(KEY, 'new'));
			lsRemove(KEY);
			assert.strictEqual(localStorage.getItem(KEY), 'kept');
		});
	}

	test('a storage that throws counts as not allowed', function (assert) {
		const blocked = {
			getItem() {
				throw new DOMException(
					'blocked',
					'SecurityError',
				);
			},
		} as unknown as Storage;
		assert.false(storageAllowed(blocked));
		assert.false(storageAllowed(null));
	});
});
