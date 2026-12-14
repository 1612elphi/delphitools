import { module, test } from 'qunit';
import { apcaContrast, rgbToCmyk } from 'delphitools-v2/lib/colour-maths';

module('Unit | Lib | colour-maths', function () {
	test('rgbToCmyk converts the primaries and white', function (assert) {
		assert.deepEqual(
			rgbToCmyk(255, 255, 255),
			[0, 0, 0, 0],
			'white',
		);
		assert.deepEqual(rgbToCmyk(255, 0, 0), [0, 100, 100, 0], 'red');
		assert.deepEqual(
			rgbToCmyk(0, 255, 0),
			[100, 0, 100, 0],
			'green',
		);
		assert.deepEqual(
			rgbToCmyk(0, 0, 255),
			[100, 100, 0, 0],
			'blue',
		);
	});

	test('rgbToCmyk pulls black out of a mid grey', function (assert) {
		assert.deepEqual(rgbToCmyk(128, 128, 128), [0, 0, 0, 50]);
	});

	test('rgbToCmyk short-circuits pure black', function (assert) {
		assert.deepEqual(rgbToCmyk(0, 0, 0), [0, 0, 0, 100]);
	});

	test('apcaContrast matches the apca-w3 reference pairs', function (assert) {
		// apca-w3 README reference values, APCA-W3 0.0.98G-4g
		const pairs: [
			[number, number, number],
			[number, number, number],
			number,
		][] = [
			[[136, 136, 136], [255, 255, 255], 63.056469930209424],
			[[255, 255, 255], [136, 136, 136], -68.54146436644962],
			[[0, 0, 0], [170, 170, 170], 58.146262578561334],
			[[170, 170, 170], [0, 0, 0], -56.24113336839742],
			[[17, 34, 51], [221, 238, 255], 91.66830811481631],
			[[221, 238, 255], [17, 34, 51], -93.06770049484275],
			[[17, 34, 51], [68, 68, 68], 8.32326136957393],
			[[68, 68, 68], [17, 34, 51], -7.526878460278154],
		];
		for (const [text, background, lc] of pairs)
			assert.ok(
				Math.abs(apcaContrast(text, background) - lc) <
					1e-9,
				`${text.join()} on ${background.join()}`,
			);
		assert.strictEqual(
			apcaContrast([120, 120, 120], [120, 120, 120]),
			0,
			'same colour',
		);
	});
});
