import { module, test } from 'qunit';
import {
	diffPixels,
	frameFor,
	share,
	sideAspect,
	stacks,
} from 'delphitools-v2/components/tools/image-diff/diff';

function solid(width: number, height: number, rgba: number[]) {
	const data = new Uint8ClampedArray(width * height * 4);
	for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
	return data;
}

function paint(
	data: Uint8ClampedArray,
	width: number,
	rect: { x: number; y: number; width: number; height: number },
	rgba: number[],
) {
	for (let y = rect.y; y < rect.y + rect.height; y++)
		for (let x = rect.x; x < rect.x + rect.width; x++)
			data.set(rgba, (y * width + x) * 4);
}

module('Unit | Tool | image-diff', function () {
	test('a changed rectangle gives its count, box and max delta', function (assert) {
		const a = solid(20, 10, [0, 0, 255, 255]);
		const b = solid(20, 10, [0, 0, 255, 255]);
		paint(
			b,
			20,
			{ x: 3, y: 2, width: 5, height: 4 },
			[200, 0, 255, 255],
		);
		const out = new Uint8ClampedArray(a.length);
		const stats = diffPixels(a, b, 20, 10, out);
		assert.deepEqual(stats, {
			changed: 20,
			total: 200,
			max: 200,
			box: { x: 3, y: 2, width: 5, height: 4 },
		});
		assert.strictEqual(share(stats), '10%');
		const inside = (2 * 20 + 3) * 4;
		assert.deepEqual(
			[...out.slice(inside, inside + 4)],
			[255, 47, 0, 255],
		);
		assert.strictEqual(
			out[3],
			85,
			'unchanged pixels dim to a third',
		);
	});

	test('the threshold is exclusive and alpha counts', function (assert) {
		const a = solid(2, 1, [10, 10, 10, 255]);
		const b = new Uint8ClampedArray([
			20, 10, 10, 255, 10, 10, 10, 0,
		]);
		assert.strictEqual(diffPixels(a, b, 2, 10).changed, 1);
		assert.strictEqual(diffPixels(a, b, 2, 9).changed, 2);
		assert.strictEqual(diffPixels(a, b, 2, 255).box, null);
	});

	test('identical buffers report nothing', function (assert) {
		const a = solid(4, 4, [1, 2, 3, 4]);
		const stats = diffPixels(a, a.slice(), 4, 0);
		assert.deepEqual(stats, {
			changed: 0,
			total: 16,
			max: 0,
			box: null,
		});
		assert.strictEqual(share(stats), '0%');
	});

	test('a tiny share does not round to zero', function (assert) {
		assert.strictEqual(
			share({
				changed: 1,
				total: 1_000_000,
				max: 1,
				box: null,
			}),
			'<0.01%',
		);
	});

	test('frames align top-left, centre, or scale B to A', function (assert) {
		const a = { width: 100, height: 50 };
		const b = { width: 41, height: 80 };
		assert.deepEqual(frameFor(a, b, 'top-left'), {
			width: 100,
			height: 80,
			a: { x: 0, y: 0, width: 100, height: 50 },
			b: { x: 0, y: 0, width: 41, height: 80 },
		});
		assert.deepEqual(frameFor(a, b, 'centre'), {
			width: 100,
			height: 80,
			a: { x: 0, y: 15, width: 100, height: 50 },
			b: { x: 29, y: 0, width: 41, height: 80 },
		});
		assert.deepEqual(frameFor(a, b, 'scale'), {
			width: 100,
			height: 50,
			a: { x: 0, y: 0, width: 100, height: 50 },
			b: { x: 0, y: 0, width: 100, height: 50 },
		});
	});

	test('side by side stacks landscape and square, rows portrait', function (assert) {
		assert.true(stacks({ width: 200, height: 100 }));
		assert.true(stacks({ width: 100, height: 100 }));
		assert.false(stacks({ width: 100, height: 200 }));
		assert.strictEqual(sideAspect({ width: 200, height: 100 }), 1);
		assert.strictEqual(sideAspect({ width: 100, height: 200 }), 1);
		assert.strictEqual(
			sideAspect({ width: 300, height: 100 }),
			1.5,
		);
	});
});
