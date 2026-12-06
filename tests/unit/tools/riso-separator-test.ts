import { module, test } from 'qunit';
import { byHue } from 'delphitools-v2/components/tools/riso-separator/inks';
import {
	composite,
	curve,
	greyPng,
	moved,
	movedIndex,
	plateName,
	screen,
	separateRange,
	shrinkSquare,
	separationTable,
	solve,
	toLinear,
	type Layer,
	type Rgb,
} from 'delphitools-v2/components/tools/riso-separator/separate';

const WHITE: Rgb = [1, 1, 1];
const BLACK: Rgb = [0, 0, 0];

const layer = (change: Partial<Layer> = {}): Layer => ({
	gamma: 1,
	screen: 'solid',
	angle: 15,
	lpi: 60,
	algorithm: 'floyd-steinberg',
	grain: 0,
	...change,
});

const share = (plate: Uint8Array) =>
	plate.reduce((sum, v) => sum + v, 0) / (255 * plate.length);

const flat = (value: number, n: number) => new Uint8Array(n).fill(value);

module('Unit | Tool | riso-separator', function () {
	test('black ink covers the light a grey takes away', function (assert) {
		for (const grey of [0, 0.2, 0.5, 0.9, 1]) {
			const [d] = solve([grey, grey, grey], WHITE, [BLACK]);
			assert.true(
				Math.abs(d! - (1 - grey)) < 1e-4,
				`${grey}: ${d}`,
			);
		}
	});

	test('two inks are recovered from their own overprint', function (assert) {
		const blue: Rgb = [0.0, 0.18, 0.52];
		const pink: Rgb = [1, 0.06, 0.43];
		const [a, b] = [0.35, 0.7];
		const target = [0, 1, 2].map(
			(c) =>
				(1 - a * (1 - blue[c]!)) *
				(1 - b * (1 - pink[c]!)),
		) as unknown as Rgb;
		const [da, db] = solve(target, WHITE, [blue, pink]);
		assert.true(Math.abs(da! - a) < 1e-3, `blue ${da}`);
		assert.true(Math.abs(db! - b) < 1e-3, `pink ${db}`);
	});

	test('coverage stays within 0 and 1', function (assert) {
		const yellow: Rgb = [1, 0.8, 0];
		assert.deepEqual(
			solve([0, 0, 0], WHITE, [yellow]).map(Math.round),
			[1],
		);
		assert.deepEqual(solve([1, 1, 1], WHITE, [yellow]), [0]);
		const cream: Rgb = [0.9, 0.85, 0.7];
		assert.deepEqual(solve([1, 1, 1], cream, [BLACK]), [0]);
	});

	test('the lattice separates 8-bit pixels', function (assert) {
		const table = separationTable(WHITE, [BLACK]);
		const rgba = Uint8ClampedArray.from([
			255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255, 0,
			0, 0, 0,
		]);
		const plate = new Uint8Array(4);
		separateRange(rgba, table, WHITE, [plate], 0, 4);
		const mid = Math.round(255 * (1 - toLinear(128 / 255)));
		assert.strictEqual(plate[0], 0, 'white takes no ink');
		assert.strictEqual(plate[1], 255, 'black takes all');
		assert.true(
			Math.abs(plate[2]! - mid) <= 2,
			`grey ${plate[2]} near ${mid}`,
		);
		assert.strictEqual(plate[3], 0, 'transparent shows the paper');
	});

	test('the gamma curve', function (assert) {
		assert.deepEqual(
			[...curve(1)],
			Array.from({ length: 256 }, (_, i) => i),
		);
		assert.strictEqual(curve(2)[128], 64);
		assert.strictEqual(curve(0.5)[64], 128);
	});

	test('halftone dots cover the share they are given', function (assert) {
		const side = 300;
		const n = side * side;
		for (const value of [0, 64, 128, 191, 255]) {
			const plate = screen(
				flat(value, n),
				side,
				side,
				layer({ screen: 'halftone' }),
				300,
				0,
			);
			assert.true(
				plate.every((v) => v === 0 || v === 255),
				'binary',
			);
			assert.true(
				Math.abs(share(plate) - value / 255) < 0.03,
				`${value}: ${share(plate)}`,
			);
		}
	});

	test('a halftone turns with its angle', function (assert) {
		const n = 200 * 200;
		const at = (angle: number) =>
			screen(
				flat(100, n),
				200,
				200,
				layer({ screen: 'halftone', angle }),
				300,
				0,
			);
		assert.notDeepEqual(at(0), at(45));
	});

	test('dither keeps the mean coverage', function (assert) {
		const n = 200 * 200;
		const plate = screen(
			flat(77, n),
			200,
			200,
			layer({ screen: 'dither' }),
			300,
			0,
		);
		assert.true(plate.every((v) => v === 0 || v === 255));
		assert.true(
			Math.abs(share(plate) - 77 / 255) < 0.01,
			`${share(plate)}`,
		);
	});

	test('grain moves pixels, not the mean', function (assert) {
		const n = 200 * 200;
		const plain = screen(flat(128, n), 200, 200, layer(), 300, 0);
		const grainy = screen(
			flat(128, n),
			200,
			200,
			layer({ grain: 0.5 }),
			300,
			0,
		);
		assert.true(plain.every((v) => v === 128));
		assert.true(new Set(grainy).size > 20, 'values spread');
		assert.true(Math.abs(share(grainy) - share(plain)) < 0.01);
		const other = screen(
			flat(128, n),
			200,
			200,
			layer({ grain: 0.5 }),
			300,
			1,
		);
		assert.notDeepEqual(
			grainy,
			other,
			'each plate has its own grain',
		);
	});

	test('the composite multiplies the inks over the paper', function (assert) {
		const blue: Rgb = [0, 120 / 255, 191 / 255];
		const cream: Rgb = [1, 230 / 255, 204 / 255];
		const plates = [
			Uint8Array.from([0, 255, 255]),
			Uint8Array.from([0, 0, 255]),
		];
		const out = composite(plates, 3, 1, cream, [blue, BLACK]);
		assert.deepEqual(
			[...out.slice(0, 4)],
			[255, 230, 204, 255],
			'bare paper',
		);
		assert.deepEqual(
			[...out.slice(4, 8)],
			[0, 108, 152, 255],
			'blue on cream',
		);
		assert.deepEqual(
			[...out.slice(8, 12)],
			[0, 0, 0, 255],
			'black over all',
		);
	});

	test('a plate is a greyscale PNG, black where it inks', async function (assert) {
		const plate = Uint8Array.from([0, 255, 128, 64, 200, 10]);
		const png = greyPng(plate, 3, 2, 600);
		assert.strictEqual(png[25], 0, 'colour type grey');
		const bitmap = await createImageBitmap(
			new Blob([png], { type: 'image/png' }),
		);
		const canvas = new OffscreenCanvas(3, 2);
		const context = canvas.getContext('2d')!;
		context.drawImage(bitmap, 0, 0);
		const { data } = context.getImageData(0, 0, 3, 2);
		assert.deepEqual(
			[...data].filter((_, i) => i % 4 === 0),
			[...plate].map((v) => 255 - v),
		);
	});

	test('plate files are named by place and ink', function (assert) {
		assert.strictEqual(
			plateName(0, 'Fluorescent Pink'),
			'1-fluorescent-pink.png',
		);
		assert.strictEqual(plateName(2, '#3A7BD5'), '3-3a7bd5.png');
		assert.strictEqual(plateName(3, '!!'), '4-ink.png');
	});

	test('a dragged ink lands where it is dropped, the rest close up', function (assert) {
		const list = ['a', 'b', 'c', 'd'];
		assert.deepEqual(moved(list, 0, 2), ['b', 'c', 'a', 'd']);
		assert.deepEqual(moved(list, 3, 1), ['a', 'd', 'b', 'c']);
		assert.deepEqual(moved(list, 1, 1), list);
		for (const [from, to] of [
			[0, 2],
			[3, 1],
			[2, 2],
		] as const) {
			const next = moved(list, from, to);
			assert.deepEqual(
				list.map(
					(_, i) => next[movedIndex(i, from, to)],
				),
				list,
				`every item followed ${from} to ${to}`,
			);
		}
	});

	test('inks run by hue, then the greys from light to dark', function (assert) {
		const ink = (name: string, hex: string) => ({ name, hex });
		assert.deepEqual(
			byHue([
				ink('black', '#000000'),
				ink('blue', '#0078BF'),
				ink('white', '#FFFFFF'),
				ink('pink', '#FF48B0'),
				ink('red', '#FF665E'),
				ink('grey', '#88898A'),
				ink('yellow', '#FFE800'),
			]).map(({ name }) => name),
			[
				'red',
				'yellow',
				'blue',
				'pink',
				'white',
				'grey',
				'black',
			],
		);
	});

	test('a tile preview is the centre square, averaged down or picked up', function (assert) {
		// 4 x 2: the centre square is columns 1 and 2
		const plane = Uint8Array.from([0, 10, 30, 255, 0, 50, 70, 255]);
		assert.deepEqual([...shrinkSquare(plane, 4, 2, 1)], [40]);
		assert.deepEqual(
			[...shrinkSquare(plane, 4, 2, 4)],
			[
				10, 10, 30, 30, 10, 10, 30, 30, 50, 50, 70, 70,
				50, 50, 70, 70,
			],
		);
	});
});
