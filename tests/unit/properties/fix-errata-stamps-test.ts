import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	blankPage,
	type TextObject,
} from 'delphitools-v2/lib/errata/doc-model';
import { ANCHORS } from 'delphitools-v2/lib/pdf-stamp';
import { stampObjects, textWidth } from 'delphitools-v2/lib/errata/stamps';

const doc = () => ({
	name: 't',
	pages: [blankPage(400, 500), blankPage(400, 500), blankPage(600, 300)],
});
const indices = fc.uniqueArray(fc.integer({ min: 0, max: 2 }), {
	minLength: 1,
});
const size = fc.integer({ min: 6, max: 72 });
const letters = fc.string({
	unit: fc.constantFrom(...'AaBbMmWwil19 .'),
	minLength: 1,
	maxLength: 20,
});

module('Property | fix errata stamps', function () {
	test('97594a04 a blank stamp label stamps nothing', function (assert) {
		holds(
			assert,
			fc.property(
				fc.string({
					unit: fc.constantFrom(' ', '\t', '\n'),
				}),
				indices,
				fc.constantFrom(...ANCHORS),
				size,
				fc.boolean(),
				(label, pages, anchor, pt, bold) =>
					stampObjects(
						doc(),
						pages,
						label,
						anchor,
						pt,
						'#0550ae',
						bold,
					).length === 0,
			),
		);
	});

	test('97594a04 a stamp is boxed at the width of the face it is written in', function (assert) {
		holds(
			assert,
			fc.property(
				letters.filter((s) => s.trim() !== ''),
				indices,
				fc.constantFrom(...ANCHORS),
				size,
				fc.boolean(),
				(label, pages, anchor, pt, bold) => {
					const stamped = stampObjects(
						doc(),
						pages,
						label,
						anchor,
						pt,
						'#0550ae',
						bold,
					);
					return (
						stamped.length ===
							pages.length &&
						stamped.every(({ object }) => {
							const o =
								object as TextObject;
							return (
								o.colour ===
									'#0550ae' &&
								!!o.bold ===
									bold &&
								o.w ===
									textWidth(
										label,
										pt,
										bold,
									) &&
								(!anchor.endsWith(
									'-left',
								) ||
									Math.abs(
										o.cx -
											o.w /
												2 -
											24,
									) <
										1e-9)
							);
						})
					);
				},
			),
		);
	});
});
