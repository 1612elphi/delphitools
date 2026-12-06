import { strFromU8, unzipSync } from 'fflate';
import { module, test } from 'qunit';
import type { FontFacts } from 'delphitools-v2/components/tools/font-explorer/sfnt';
import { detectFont, detectModel } from 'delphitools-v2/lib/schemata/detect';
import { specimenLines } from 'delphitools-v2/lib/schemata/fonts';
import { write3mf } from 'delphitools-v2/lib/schemata/model-3mf';

module('Unit | lib | schemata models', function () {
	test('write3mf welds equal positions and drops degenerate triangles', function (assert) {
		// shared edge, repeated corner
		const quad = [
			0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0,
		];
		const files = unzipSync(
			write3mf([[...quad, 0, 0, 0, 0, 0, 0, 5, 5, 5], quad]),
		);
		assert.deepEqual(Object.keys(files).sort(), [
			'3D/3dmodel.model',
			'[Content_Types].xml',
			'_rels/.rels',
		]);
		const model = strFromU8(files['3D/3dmodel.model']!);
		assert.strictEqual(model.match(/<object /g)?.length, 2);
		assert.strictEqual(model.match(/<vertex /g)?.length, 4 + 1 + 4);
		assert.strictEqual(model.match(/<triangle /g)?.length, 4);
		assert.true(model.includes('<triangle v1="0" v2="2" v3="3"/>'));
		assert.strictEqual(model.match(/<item /g)?.length, 2);
	});

	test('write3mf refuses a model with no triangles', function (assert) {
		assert.throws(() => write3mf([[]]), /no triangles/);
	});

	test('detect: text starting "true" is not a font', function (assert) {
		const bytes = (text: string) => new TextEncoder().encode(text);
		assert.strictEqual(
			detectFont(bytes('true_colour: yes\n')),
			null,
		);
		const sfnt = new Uint8Array(12);
		sfnt.set(bytes('true'));
		sfnt[5] = 14;
		assert.strictEqual(detectFont(sfnt), 'font/ttf');
	});

	test('detect: glTF needs a version and a scene graph', function (assert) {
		const json = (text: string) => {
			const head = new TextEncoder().encode(text);
			return detectModel(
				head,
				new File([head], 'a.json'),
				'application/json',
			);
		};
		assert.strictEqual(
			json('{"asset": {"id": 3}, "price": 2}'),
			null,
		);
		assert.strictEqual(
			json('{"asset": {"version": "2.0"}, "nodes": []}'),
			'model/gltf+json',
		);
	});

	test('specimen lines: a hostile cmap scans in bounded time', function (assert) {
		// tag characters are invisible
		const ranges: [number, number][] = [
			...Array.from(
				{ length: 50000 },
				(): [number, number] => [0xe0001, 0xe007f],
			),
			[0x110000, 0xffffffff],
		];
		const facts = {
			ranges,
			covers: (code: number) =>
				ranges.some(([a, b]) => code >= a && code <= b),
			fullName: 'x',
			family: '',
		} as unknown as FontFacts;
		const started = performance.now();
		assert.deepEqual(specimenLines(facts), []);
		assert.true(performance.now() - started < 1000);
		assert.deepEqual(
			specimenLines({
				...facts,
				ranges: [
					[0x3b1, 0x3c9],
					[0x3b1, 0x3b5],
				],
				covers: (code: number) =>
					code >= 0x3b1 && code <= 0x3c9,
			}),
			['αβγδεζηθικλμν', 'ξοπρςστυφχψω'],
		);
	});
});
