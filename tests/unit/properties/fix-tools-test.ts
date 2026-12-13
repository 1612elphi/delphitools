import { module, test } from 'qunit';
import { allTools } from 'delphitools-v2/lib/tools';

module('Property | fix tools', function () {
	// 1df31b48
	test('every href under /tools/ is /tools/<id>', function (assert) {
		const routed = allTools.filter((tool) =>
			tool.href.startsWith('/tools/'),
		);
		assert.true(
			routed.length > 50,
			`${routed.length} routed tools`,
		);
		assert.deepEqual(
			routed
				.filter(
					(tool) =>
						tool.href !==
						`/tools/${tool.id}`,
				)
				.map((tool) => `${tool.id} ${tool.href}`),
			[],
		);
	});
});
