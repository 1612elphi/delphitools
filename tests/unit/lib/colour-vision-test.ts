import { module, test } from 'qunit';
import { simulateHex } from 'delphitools-v2/lib/colour-vision';

module('Unit | Lib | colour-vision', function () {
	test('normal vision is the identity', function (assert) {
		assert.strictEqual(simulateHex('#2e7d32', 'normal'), '#2e7d32');
	});

	test('achromatopsia is the BT.709 relative luminance grey', function (assert) {
		assert.strictEqual(
			simulateHex('#2e7d32', 'achromatopsia'),
			'#6e6e6e',
		);
	});

	test('protanopia matches the Machado 2009 reference', function (assert) {
		assert.strictEqual(
			simulateHex('#ff0000', 'protanopia'),
			'#6d5f00',
		);
	});

	test('null for an unparseable hex', function (assert) {
		assert.strictEqual(simulateHex('nope', 'protanopia'), null);
	});
});
