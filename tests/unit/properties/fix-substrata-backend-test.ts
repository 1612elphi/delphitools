import { module, test } from 'qunit';
import fc from 'fast-check';
import { config } from 'fabric';
import { holds } from '../../helpers/property';
import { initSubstrataFilterBackend } from 'delphitools-v2/lib/substrata/filter-backend';
import { clampToCap } from 'delphitools-v2/lib/substrata/webgl-limits';

module('Property | fix substrata backend', function () {
	test('6b000671 every clamped import fits the filter texture', function (assert) {
		initSubstrataFilterBackend();
		const side = fc.integer({ min: 1, max: 40000 });
		holds(
			assert,
			fc.property(side, side, (w, h) => {
				const c = clampToCap(w, h);
				return (
					Math.max(c.width, c.height) <=
					config.textureSize
				);
			}),
			1000,
		);
	});
});
