import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { COLOUR_OUTPUT } from 'delphitools-v2/lib/tools';
import {
	SLOTS,
	START_TOOLS,
	customWorkflow,
	nextTools,
} from 'delphitools-v2/lib/workflows';

const chain = fc
	.tuple(
		fc.constantFrom(...START_TOOLS),
		fc.array(fc.nat(), { minLength: 1, maxLength: SLOTS - 1 }),
	)
	.map(([first, picks]) => {
		const tools = [first];
		for (const pick of picks) {
			const next = nextTools(tools.at(-1)!);
			if (!next.length) break;
			tools.push(next[pick % next.length]!);
		}
		return tools;
	})
	.filter((tools) => tools.length >= 2);

module('Property | fix workflows', function () {
	test('85223b7b a linked chain is a workflow only when its last step makes a file', function (assert) {
		holds(
			assert,
			fc.property(chain, (tools) => {
				const steps = tools.map((tool) => tool.id);
				const finishes = tools
					.at(-1)!
					.produces!.some(
						(p) => p !== COLOUR_OUTPUT,
					);
				const workflow = customWorkflow(steps);
				return finishes
					? workflow?.steps.join() ===
							steps.join()
					: workflow === undefined;
			}),
			1000,
		);
	});
});
