import { module, test } from 'qunit';
import { SCHEMA } from 'delphitools-v2/lib/settings/schema';
import { TAPES } from 'delphitools-v2/lib/tapes';

module('Unit | settings | appearance.tape', function () {
	test('shuffle by default; accepts shuffle and tape ids only', function (assert) {
		const def = SCHEMA['appearance.tape'];
		assert.strictEqual(def.default, 'shuffle');
		assert.true(def.valid('shuffle'));
		for (const id of TAPES) assert.true(def.valid(id), id);
		assert.false(def.valid('random'));
		assert.false(def.valid('benedict.webp'));
		assert.false(def.valid(''));
		assert.false(def.valid(3));
		assert.false(def.valid(null));
	});
});
