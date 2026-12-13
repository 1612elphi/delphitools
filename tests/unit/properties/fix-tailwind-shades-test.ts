import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	generateShades,
	GENERATION_MODES,
} from 'delphitools-v2/components/tools/tailwind-shades/shades';
import {
	hexToRgb,
	maxOklchChroma,
	rgbToOklch,
} from 'delphitools-v2/lib/colour-maths';

const hex = fc
	.integer({ min: 0, max: 0xffffff })
	.map((n) => `#${n.toString(16).padStart(6, '0')}`);
const mode = fc.constantFrom(...GENERATION_MODES.map(({ value }) => value));

module('Property | fix tailwind-shades', function () {
	test('c41ad3d7 saturation rises to one peak and falls, never jumping more than a quarter', function (assert) {
		holds(
			assert,
			fc.property(hex, mode, (base, mode) => {
				const sat = generateShades(base, mode)!.map(
					({ oklch: [l, c, h] }) =>
						c / maxOklchChroma(l, h),
				);
				const peak = sat.indexOf(Math.max(...sat));
				return sat.every((s, i) => {
					if (i === 0) return true;
					const step = s - sat[i - 1]!;
					return (
						Math.abs(step) <= 0.25 + 1e-9 &&
						(i <= peak
							? step >= -1e-9
							: step <= 1e-9)
					);
				});
			}),
			500,
		);
	});

	test('c41ad3d7 the oklch numbers are the colour the hex shows', function (assert) {
		holds(
			assert,
			fc.property(hex, mode, (base, mode) =>
				generateShades(base, mode)!.every(
					({ hex, oklch: [l, c, h] }) => {
						const [L, C, H] = rgbToOklch(
							...hexToRgb(hex)!,
						);
						const turn =
							Math.abs(H - h) % 360;
						return (
							Math.abs(L - l) <=
								0.01 &&
							Math.abs(C - c) <=
								0.01 &&
							(c < 0.03 ||
								Math.min(
									turn,
									360 -
										turn,
								) <= 5)
						);
					},
				),
			),
			500,
		);
	});
});
