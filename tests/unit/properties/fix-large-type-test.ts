import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	cell,
	fit,
	frames,
} from 'delphitools-v2/components/tools/large-type/layout';

module('Property | fix large-type', function () {
	// 65efb288
	test('fit: no word that fits at 1 px is split across rows', function (assert) {
		const word = fc.stringMatching(/^[a-z]{1,45}$/);
		holds(
			assert,
			fc.property(
				fc.array(word, { minLength: 1, maxLength: 8 }),
				fc.integer({ min: 1, max: 3 }),
				fc.double({ min: 0.3, max: 1.2, noNaN: true }),
				fc.integer({ min: 40, max: 2400 }),
				fc.integer({ min: 40, max: 1600 }),
				fc.boolean(),
				(
					words,
					gap,
					widest,
					width,
					height,
					positions,
				) => {
					const text = words.join(
						' '.repeat(gap),
					);
					const glyphs = Array.from(text);
					const longest = Math.max(
						...words.map((w) => w.length),
					);
					fc.pre(
						width /
							cell(1, widest, false)
								.width >=
							longest,
					);
					const size = fit(
						glyphs,
						widest,
						width,
						height,
						positions,
					);
					const placed = frames(
						glyphs,
						size,
						widest,
						width,
						positions,
					);
					return [...text.matchAll(/\S+/g)].every(
						(found) =>
							placed[found.index]!
								.y ===
							placed[
								found.index +
									found[0]
										.length -
									1
							]!.y,
					);
				},
			),
		);
	});
});
