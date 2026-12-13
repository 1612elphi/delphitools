import { module, test } from 'qunit';
import fc from 'fast-check';
import * as math from 'mathjs';
import { holds } from '../../helpers/property';
import {
	calculate,
	type AngleMode,
} from 'delphitools-v2/components/tools/sci-calc/entry';

const mode = fc.constantFrom<AngleMode>('deg', 'rad');
const near = (got: unknown, want: number) =>
	typeof got === 'number' &&
	Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want));

module('Property | fix sci-calc', function () {
	test('4e7c8ab7 an exponent e is not Euler e', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 9999 }),
				fc.integer({ min: -20, max: 20 }),
				mode,
				(mantissa, power, angle) => {
					const typed = `${mantissa}e${power}`;
					return (
						near(
							calculate(
								math,
								typed,
								angle,
							),
							Number(typed),
						) &&
						near(
							calculate(
								math,
								`${mantissa}×e`,
								angle,
							),
							mantissa * Math.E,
						)
					);
				},
			),
		);
	});

	test('ee6dee6b 340a76f1 inverse trig in degrees takes a ratio and gives degrees', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: -1000, max: 1000 }),
				fc.constantFrom('sin', 'cos', 'tan'),
				(thousandths, name) => {
					const v = thousandths / 1000;
					const fn = (x: number) =>
						Math[`a${name}`](x);
					const want = (fn(v) * 180) / Math.PI;
					return (
						near(
							calculate(
								math,
								`a${name}(${v})`,
								'deg',
							),
							want,
						) &&
						near(
							calculate(
								math,
								`${name}(a${name}(${v}))`,
								'deg',
							),
							v,
						) &&
						near(
							calculate(
								math,
								`a${name}(${v})`,
								'rad',
							),
							fn(v),
						)
					);
				},
			),
		);
	});
});
