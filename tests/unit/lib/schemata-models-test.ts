import { strFromU8, unzipSync } from 'fflate';
import { module, test } from 'qunit';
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
});
