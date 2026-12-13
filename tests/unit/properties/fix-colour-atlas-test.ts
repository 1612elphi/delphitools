import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { hex, type Rgb } from 'delphicanon/lib/colour';
import {
	harmonies,
	launchFlags,
	readColour,
	scale,
} from 'delphitools-v2/components/tools/colour-atlas/atlas';

const channel = fc.integer({ min: 0, max: 255 }).map((v) => v / 255);
const colour = fc.tuple(channel, channel, channel) as fc.Arbitrary<Rgb>;

module('Property | fix colour-atlas', function () {
	test('1639b16e a colour reads back from its hex', function (assert) {
		holds(
			assert,
			fc.property(colour, (rgb) => {
				const code = hex(rgb);
				const back = readColour(code);
				return (
					code === code.toUpperCase() &&
					!!back &&
					back.every(
						(v, i) =>
							Math.abs(v - rgb[i]!) <
							1e-9,
					)
				);
			}),
		);
	});

	test('1639b16e tints and shades step evenly from the colour to the target', function (assert) {
		holds(
			assert,
			fc.property(
				colour,
				fc.constantFrom(0, 1),
				(rgb, target) => {
					const steps = scale(rgb, target);
					return (
						steps.length === 9 &&
						steps[0]!.every(
							(v, i) => v === rgb[i],
						) &&
						steps.every((step, n) =>
							step.every(
								(v, i) =>
									Math.abs(
										v -
											(rgb[
												i
											]! +
												((target -
													rgb[
														i
													]!) *
													n) /
													9),
									) <
									1e-9,
							),
						)
					);
				},
			),
		);
	});

	test('1639b16e launch flags take indices in range only', function (assert) {
		holds(
			assert,
			fc.property(
				fc.oneof(
					fc
						.integer({ min: -3, max: 12 })
						.map(String),
					fc.double({ noNaN: true }).map(String),
					fc.string(),
				),
				colour,
				(text, rgb) => {
					const query = new URLSearchParams({
						atlasHarmony: text,
						atlasRow: text,
						color: hex(rgb),
					});
					const flags = launchFlags(`?${query}`);
					const n = Number(text);
					const index =
						Number.isInteger(n) && n >= 0;
					return (
						flags.harmony ===
							(index &&
							n < harmonies.length
								? n
								: undefined) &&
						flags.row ===
							(index
								? n
								: undefined) &&
						!flags.ortho &&
						!!flags.colour &&
						hex(flags.colour) === hex(rgb)
					);
				},
			),
		);
	});
});
