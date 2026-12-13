import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { cells } from 'delphitools-v2/components/tools/image-splitter/split';
import { splitterGrid } from 'delphitools-v2/components/tools/image-stitcher/stitch';

module('Property | fix image-splitter', function () {
	// 8e93bd80
	test('tile names in any order give image-stitcher the grid back', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 8 }),
				fc.integer({ min: 1, max: 8 }),
				fc.stringMatching(/^[a-z0-9 -]{0,8}$/),
				fc.infiniteStream(fc.nat()),
				(rows, cols, stem, keys) => {
					const labels = cells(rows, cols).map(
						(c) => c.label,
					);
					const order = [
						...keys.take(labels.length),
					];
					const shuffled = labels
						.map((label, i) => ({
							label,
							key: order[i]!,
						}))
						.sort((a, b) => a.key - b.key)
						.map((entry) => entry.label);
					const grid = splitterGrid(
						shuffled.map(
							(label) =>
								`${stem}-${label}`,
						),
					);
					return (
						grid?.rows === rows &&
						grid.columns === cols &&
						grid.order.every(
							(at, i) =>
								shuffled[at] ===
								labels[i],
						)
					);
				},
			),
		);
	});
});
