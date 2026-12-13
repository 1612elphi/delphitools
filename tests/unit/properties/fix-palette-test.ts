import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	generateShades,
	GENERATION_MODES,
} from 'delphitools-v2/components/tools/tailwind-shades/shades';
import { maxOklchChroma } from 'delphitools-v2/lib/colour-maths';

const hex = fc
	.integer({ min: 0, max: 0xffffff })
	.map((n) => `#${n.toString(16).padStart(6, '0')}`);
const mode = fc.constantFrom(...GENERATION_MODES.map(({ value }) => value));

module('Property | fix palette', function () {
	// c7c26244
	test('every mode gives eleven in-gamut shades with a hue in [0, 360)', function (assert) {
		holds(
			assert,
			fc.property(hex, mode, (hex, mode) => {
				const shades = generateShades(hex, mode);
				return (
					shades?.length === 11 &&
					shades.every(
						({ hex, oklch: [l, c, h] }) =>
							/^#[\da-f]{6}$/.test(
								hex,
							) &&
							l > 0 &&
							l < 1 &&
							h >= 0 &&
							h < 360 &&
							c >= 0 &&
							c <=
								maxOklchChroma(
									l,
									h,
								) +
									1e-6,
					)
				);
			}),
			1000,
		);
	});
});
