import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	categories,
	convert,
	easeOutCubic,
} from 'delphitools-v2/components/tools/unit-converter/units';

const unit = (symbol: string) => {
	const found = categories
		.flatMap((category) => category.units)
		.find((candidate) => candidate.symbol === symbol);
	if (!found) throw new Error(`no unit ${symbol}`);
	return found;
};

// exact by definition
const ratios: [string, string, number][] = [
	['mi', 'yd', 1760],
	['yd', 'ft', 3],
	['ft', 'in', 12],
	['in', 'mm', 25.4],
	['st', 'lb', 14],
	['lb', 'oz', 16],
	['lb', 'g', 453.59237],
	['yd²', 'ft²', 9],
	['ac', 'ft²', 43_560],
	['ac', 'yd²', 4840],
	['mi²', 'ac', 640],
	['gal', 'qt', 4],
	['qt', 'pt', 2],
	['pt', 'cup', 2],
	['cup', 'fl oz', 8],
	['fl oz', 'tbsp', 2],
	['tbsp', 'tsp', 3],
];

module('Property | fix unit-converter', function () {
	// 8a0967ce
	test('the settle curve never falls back and never leaves 0 to 1', function (assert) {
		const progress = fc.double({ min: -1, max: 2, noNaN: true });
		holds(
			assert,
			fc.property(progress, progress, (a, b) => {
				const [lo, hi] = a <= b ? [a, b] : [b, a];
				const [from, to] = [
					easeOutCubic(lo),
					easeOutCubic(hi),
				];
				return from >= 0 && from <= to && to <= 1;
			}),
			2000,
		);
		assert.strictEqual(easeOutCubic(0), 0);
		assert.strictEqual(easeOutCubic(1), 1);
	});

	// d924769a
	test('defined unit ratios hold to twelve figures, both ways', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(...ratios),
				fc.double({ min: 1e-6, max: 1e9, noNaN: true }),
				([large, small, ratio], value) => {
					const down = convert(
						value,
						unit(large),
						unit(small),
					);
					const up = convert(
						value,
						unit(small),
						unit(large),
					);
					return (
						Math.abs(
							down - value * ratio,
						) <=
							1e-12 * value * ratio &&
						Math.abs(up - value / ratio) <=
							(1e-12 * value) / ratio
					);
				},
			),
			1000,
		);
	});
});
