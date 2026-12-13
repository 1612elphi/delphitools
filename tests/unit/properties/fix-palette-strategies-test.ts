import { module, test } from 'qunit';
import fc from 'fast-check';
import {
	STRATEGY_INFO,
	generatePalette,
	type PaletteStrategy,
} from 'delphitools-v2/lib/palette-strategies';
import { holds } from '../../helpers/property';

const HEX = /^#[0-9a-f]{6}$/;
const STRATEGIES = Object.keys(STRATEGY_INFO) as PaletteStrategy[];

const hex = fc
	.integer({ min: 0, max: 0xffffff })
	.map((n) => '#' + n.toString(16).padStart(6, '0'));
const seeds = fc.oneof(
	fc.constant(undefined),
	fc.array(fc.oneof(hex, fc.string({ maxLength: 8 })), { maxLength: 4 }),
);

function withRandom<T>(value: number, run: () => T): T {
	const random = Math.random;
	Math.random = () => value;
	try {
		return run();
	} finally {
		Math.random = random;
	}
}

module('Property | fix palette-strategies', function () {
	// 9af2027d (#63, #64)
	test('every strategy returns count valid hex colours, count 1 included', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(...STRATEGIES),
				fc.integer({ min: 1, max: 12 }),
				seeds,
				(strategy, count, seedHexes) => {
					const palette = generatePalette(
						count,
						strategy,
						seedHexes,
					);
					return (
						palette.length === count &&
						palette.every((c) =>
							HEX.test(c),
						)
					);
				},
			),
			1000,
		);
	});

	// cf34e783
	test('a seeded mono ramp differs between regenerates', function (assert) {
		holds(
			assert,
			fc.property(
				hex,
				fc.integer({ min: 1, max: 12 }),
				(seed, count) => {
					const ramp = (random: number) =>
						withRandom(random, () =>
							generatePalette(
								count,
								'monochromatic',
								[seed],
							).join(),
						);
					return ramp(0) !== ramp(0.999999);
				},
			),
		);
	});
});
