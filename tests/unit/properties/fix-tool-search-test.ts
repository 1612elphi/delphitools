import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { allTools } from 'delphitools-v2/lib/tools';
import { matchesQuery } from 'delphitools-v2/lib/tool-search';
import { MIME } from 'delphitools-v2/lib/workflows';

function extensions(types: string[] = []): string[] {
	return Object.keys(MIME).filter(
		(ext) => types.includes(ext) || types.includes(MIME[ext]!),
	);
}

const listed = allTools.flatMap((tool) =>
	[
		...new Set([
			...extensions(tool.accepts),
			...extensions(tool.produces),
		]),
	].map((ext) => ({ tool, ext })),
);
const converts = allTools.flatMap((tool) =>
	extensions(tool.accepts).flatMap((from) =>
		extensions(tool.produces).map((to) => ({ tool, from, to })),
	),
);
const dot = fc.constantFrom('', '.');
const cased = fc.constantFrom(
	(s: string) => s,
	(s: string) => s.toUpperCase(),
	(s: string) => ` ${s} `,
);

module('Property | fix tool-search', function () {
	test('5579d26e a file type finds every tool that lists it', function (assert) {
		assert.true(listed.length > 0);
		holds(
			assert,
			fc.property(
				fc.constantFrom(...listed),
				dot,
				cased,
				({ tool, ext }, lead, typed) =>
					matchesQuery(
						tool,
						typed(lead + ext.slice(1)),
					),
			),
			1000,
		);
	});

	test('5579d26e "x to y" finds every tool that takes x and makes y', function (assert) {
		assert.true(converts.length > 0);
		holds(
			assert,
			fc.property(
				fc.constantFrom(...converts),
				fc.constantFrom(' to ', '->', ' -> ', '→'),
				dot,
				cased,
				({ tool, from, to }, arrow, lead, typed) =>
					matchesQuery(
						tool,
						typed(
							lead +
								from.slice(1) +
								arrow +
								lead +
								to.slice(1),
						),
					),
			),
			1000,
		);
	});
});
