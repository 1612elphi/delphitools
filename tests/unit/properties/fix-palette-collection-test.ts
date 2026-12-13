import { module, test } from 'qunit';
import fc from 'fast-check';
import { fanIn } from 'delphitools-v2/components/tools/palette-collection/fan';
import { holds } from '../../helpers/property';

function box(fan: ReturnType<typeof fanIn>) {
	const xs: number[] = [];
	const ys: number[] = [];
	for (const deg of fan.angles) {
		const a = (deg * Math.PI) / 180;
		for (const [x, y] of [
			[-fan.width / 2, -fan.length],
			[fan.width / 2, -fan.length],
			[-fan.width / 2, fan.tail],
			[fan.width / 2, fan.tail],
		] as const) {
			xs.push(fan.x + x * Math.cos(a) - y * Math.sin(a));
			ys.push(fan.y + x * Math.sin(a) + y * Math.cos(a));
		}
	}
	return {
		left: Math.min(...xs),
		top: Math.min(...ys),
		right: Math.max(...xs),
		bottom: Math.max(...ys),
	};
}

module('Property | fix palette-collection', function () {
	// 90cf2813
	test('the fan fits any room and splits the spare room evenly', function (assert) {
		holds(
			assert,
			fc.property(
				fc.double({ min: 40, max: 3000, noNaN: true }),
				fc.double({ min: 40, max: 3000, noNaN: true }),
				fc.integer({ min: 1, max: 16 }),
				(width, height, count) => {
					const fan = fanIn(width, height, count);
					const b = box(fan);
					const eps =
						1e-6 * Math.max(width, height);
					return (
						fan.angles.length === count &&
						b.left >= -eps &&
						b.top >= -eps &&
						b.right <= width + eps &&
						b.bottom <= height + eps &&
						Math.abs(
							b.left -
								(width -
									b.right),
						) <= eps &&
						Math.abs(
							b.top -
								(height -
									b.bottom),
						) <= eps
					);
				},
			),
		);
	});
});
