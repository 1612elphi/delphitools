import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { contrastRatio, type Rgb } from 'delphicanon/lib/colour';
import {
	adjust,
	grade,
	share,
	suggest,
	targets,
} from 'delphitools-v2/components/tools/contrast-checker/contrast';

const channel = fc.integer({ min: 0, max: 255 }).map((v) => v / 255);
const colour = fc.tuple(channel, channel, channel) as fc.Arbitrary<Rgb>;
const levels = ['Fail', 'AA Large', 'AA', 'AAA'];

module('Property | fix contrast-checker', function () {
	test('35066804 a suggestion reaches its level and is absent once it passes', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(...targets),
				colour,
				colour,
				(target, foreground, background) => {
					const passes =
						contrastRatio(
							foreground,
							background,
						) >= target.ratio;
					const moved = suggest(
						target,
						foreground,
						background,
					);
					if (!moved) {
						if (passes) return true;
						const fixed = target.background
							? foreground
							: background;
						return (
							contrastRatio(
								[0, 0, 0],
								fixed,
							) < target.ratio &&
							contrastRatio(
								[1, 1, 1],
								fixed,
							) < target.ratio
						);
					}
					const [f, b] = target.background
						? [foreground, moved]
						: [moved, background];
					return (
						!passes &&
						contrastRatio(f, b) >=
							target.ratio
					);
				},
			),
		);
	});

	test('35066804 adjust keeps a colour that passes already', function (assert) {
		holds(
			assert,
			fc.property(
				colour,
				colour,
				fc.constantFrom(3, 4.5, 7),
				(moving, fixed, ratio) => {
					const moved = adjust(
						moving,
						fixed,
						ratio,
					);
					return contrastRatio(moving, fixed) >=
						ratio
						? contrastRatio(moved, fixed) >=
								ratio
						: moved === moving ||
								contrastRatio(
									moved,
									fixed,
								) >= ratio;
				},
			),
		);
	});

	test('35066804 grade and scale share rise with the ratio', function (assert) {
		holds(
			assert,
			fc.property(
				fc.double({ min: 1, max: 21, noNaN: true }),
				fc.double({ min: 1, max: 21, noNaN: true }),
				(one, two) => {
					const [low, high] =
						one < two
							? [one, two]
							: [two, one];
					return (
						levels.indexOf(grade(low)) <=
							levels.indexOf(
								grade(high),
							) &&
						levels.includes(grade(low)) &&
						share(low) <= share(high) &&
						share(low) >= 0 &&
						share(high) <= 1
					);
				},
			),
		);
	});
});
