import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	crop,
	leastFraction,
	platforms,
	resized,
	widest,
} from 'delphitools-v2/components/tools/social-cropper/crop';

const presets = platforms.flatMap(({ ratios }) =>
	ratios.map(({ width, height }) => width / height),
);
const side = fc.integer({ min: 1, max: 8000 });
const size = fc.record({ width: side, height: side });
const coord = fc.double({ min: -10000, max: 20000, noNaN: true });
const point = fc.record({ x: coord, y: coord });
const fraction = fc.double({ min: -1, max: 2, noNaN: true });
const aspect = fc.oneof(
	fc.constantFrom(...presets),
	fc.double({ min: 0.05, max: 20, noNaN: true }),
);

module('Property | fix social-cropper', function () {
	// 9d94dc76
	test('a crop of any share is whole pixels, at least one, inside the image', function (assert) {
		holds(
			assert,
			fc.property(
				aspect,
				size,
				point,
				fraction,
				(aspect, size, centre, fraction) => {
					const { x, y, width, height } = crop(
						aspect,
						size,
						centre,
						fraction,
					);
					return (
						[x, y, width, height].every(
							Number.isInteger,
						) &&
						width >= 1 &&
						height >= 1 &&
						x >= 0 &&
						y >= 0 &&
						x + width <= size.width &&
						y + height <= size.height &&
						(height === 1 ||
							Math.abs(
								height -
									Math.min(
										size.height,
										width /
											aspect,
									),
							) <= 0.5)
					);
				},
			),
			2000,
		);
	});

	test('the share is held between the least and the whole', function (assert) {
		holds(
			assert,
			fc.property(
				aspect,
				size,
				point,
				fraction,
				(aspect, size, centre, fraction) => {
					const held = Math.min(
						Math.max(
							fraction,
							leastFraction,
						),
						1,
					);
					assert.deepEqual(
						crop(
							aspect,
							size,
							centre,
							fraction,
						),
						crop(
							aspect,
							size,
							centre,
							held,
						),
					);
				},
			),
			500,
		);
	});

	test('the corner handle keeps the top-left and stays in the image', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(...presets),
				size,
				point,
				fraction,
				point,
				(aspect, size, centre, fraction, to) => {
					const from = crop(
						aspect,
						size,
						centre,
						fraction,
					);
					const most = widest(aspect, size);
					const next = resized(
						aspect,
						size,
						from,
						to,
					);
					const width = next.fraction * most;
					if (!(
						next.fraction > 0 &&
						next.fraction <= 1 + 1e-9
					))
						return false;
					if (
						Math.abs(
							next.centre.x -
								width / 2 -
								from.x,
						) > 1e-6 ||
						Math.abs(
							next.centre.y -
								width /
									aspect /
									2 -
								from.y,
						) > 1e-6
					)
						return false;
					if (next.fraction < leastFraction)
						return true;
					const again = crop(
						aspect,
						size,
						next.centre,
						next.fraction,
					);
					return (
						Math.abs(again.x - from.x) <=
							1 &&
						Math.abs(again.y - from.y) <= 1
					);
				},
			),
			2000,
		);
	});
});
