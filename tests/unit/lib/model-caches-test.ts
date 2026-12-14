import { module, test } from 'qunit';
import {
	clearModelCaches,
	listModelCaches,
} from 'delphitools-v2/lib/model-caches';

const NAME = 'dt-test-model-cache';

module('Unit | lib | model-caches', function (hooks) {
	hooks.afterEach(async function () {
		await caches.delete(NAME);
	});

	test('lists entries with sizes and model ids, then clears', async function (assert) {
		const cache = await caches.open(NAME);
		await cache.put(
			'https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model.onnx',
			new Response(new Uint8Array(1000), {
				headers: { 'content-length': '1000' },
			}),
		);
		await cache.put(
			'https://example.test/other.bin',
			new Response(new Uint8Array(24)),
		);
		const entries = await listModelCaches([NAME]);
		assert.deepEqual(
			entries.map((e) => [e.model, e.bytes]).sort(),
			[
				['briaai/RMBG-1.4', 1000],
				['https://example.test/other.bin', 24],
			],
		);
		await clearModelCaches([NAME]);
		assert.false(await caches.has(NAME));
		assert.deepEqual(await listModelCaches([NAME]), []);
	});
});
