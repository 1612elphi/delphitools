import { module, test } from 'qunit';
import { allTools } from 'delphitools-v2/lib/tools';

module('Property | fix shell', function () {
	// b7334c23
	test('a tool that borrows a component borrows it from a tool with its own', function (assert) {
		const own = new Set(
			allTools
				.filter(({ component }) => !component)
				.map(({ id }) => id),
		);
		const borrowers = allTools.filter(({ component }) => component);
		assert.true(borrowers.length > 0);
		for (const { id, component } of borrowers)
			assert.true(
				own.has(component!),
				`${id} -> ${component}`,
			);
	});
});
