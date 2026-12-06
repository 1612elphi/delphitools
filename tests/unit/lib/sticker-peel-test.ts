import { module, test } from 'qunit';
import {
	clip,
	peelGeometry,
	turnOver,
	type Matrix,
	type Point,
} from 'delphitools-v2/lib/sticker-peel';

const square = [
	{ x: 0, y: 0 },
	{ x: 2, y: 0 },
	{ x: 2, y: 2 },
	{ x: 0, y: 2 },
];
const inward = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };

const area = (points: Point[]) =>
	Math.abs(
		points.reduce((sum, a, i) => {
			const b = points[(i + 1) % points.length]!;
			return sum + a.x * b.y - b.x * a.y;
		}, 0),
	) / 2;

const apply = ([a, b, c, d, e, f]: Matrix, { x, y }: Point) => ({
	x: a * x + c * y + e,
	y: b * x + d * y + f,
});

module('Unit | Lib | sticker-peel', function () {
	test('clip halves the square on the diagonal', function (assert) {
		assert.ok(
			Math.abs(
				area(clip(square, { x: 1, y: 1 }, inward)) - 2,
			) < 1e-9,
		);
		const corner = clip(
			square,
			{ x: 1.5, y: 1.5 },
			{
				x: -inward.x,
				y: -inward.y,
			},
		);
		assert.ok(Math.abs(area(corner) - 0.5) < 1e-9);
	});

	test('a flat fold lands the corner on the far one', function (assert) {
		const flat = apply(turnOver({ x: 1, y: 1 }, inward, 1), {
			x: 2,
			y: 2,
		});
		assert.ok(Math.hypot(flat.x, flat.y) < 1e-9);
	});

	test('points on the fold stay put', function (assert) {
		const hinge = apply(turnOver({ x: 1, y: 1 }, inward, 0.9), {
			x: 2,
			y: 0,
		});
		assert.ok(Math.hypot(hinge.x - 2, hinge.y) < 1e-9);
	});

	test('the fold starts at the lower right corner', function (assert) {
		const geometry = peelGeometry(300, 100, 0);
		assert.deepEqual(geometry.fold, { x: 300, y: 100 });
		assert.ok(Math.abs(area(geometry.stuck) - 30000) < 1e-6);
		assert.ok(area(geometry.flap) < 1e-9);
	});
});
