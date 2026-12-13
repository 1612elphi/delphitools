import { module, test } from 'qunit';
import fc from 'fast-check';
import { render } from '@ember/test-helpers';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import SchemataShell from 'delphitools-v2/components/schemata/schemata-shell';
import { holds } from '../../helpers/property';

class Probe extends SchemataShell {
	static last: Probe;
	constructor(...args: ConstructorParameters<typeof SchemataShell>) {
		super(...args);
		Probe.last = this;
	}
}

const pool = ['a.txt', 'b.txt', 'c.txt'].map(
	(name) => new File([name], name, { type: 'text/plain' }),
);

type Step =
	| { drop: File[]; delivered: boolean }
	| { mode: 0 | 1 }
	| { clear: true };

const step: fc.Arbitrary<Step> = fc.oneof(
	fc.record({
		drop: fc.subarray(pool, { minLength: 1 }),
		delivered: fc.boolean(),
	}),
	fc.record({ mode: fc.constantFrom<0 | 1>(0, 1) }),
	fc.constant({ clear: true as const }),
);

module('Property | fix schemata', function (hooks) {
	setupRenderingTest(hooks);

	test('f3da360b a drop lands once, mode switches keep each input, clear empties only the current one', async function (assert) {
		await render(<template><Probe /></template>);
		const tool = Probe.last;
		holds(
			assert,
			fc.property(
				fc.array(step, { maxLength: 8 }),
				(steps) => {
					tool.setMode(1);
					tool.clear();
					tool.setMode(0);
					tool.clear();
					let batch = false;
					let queue: File[] = [];
					let file: File | null = null;
					for (const s of steps) {
						if ('drop' in s) {
							const data =
								new DataTransfer();
							for (const f of s.drop)
								data.items.add(
									f,
								);
							const event =
								new DragEvent(
									'drop',
									{
										cancelable: true,
										dataTransfer:
											data,
									},
								);
							// inner zone claimed it
							if (s.delivered)
								event.preventDefault();
							tool.dropped(event);
							if (s.delivered)
								continue;
							if (batch)
								queue = [
									...queue,
									...s.drop,
								];
							else file = s.drop[0]!;
						} else if ('mode' in s) {
							tool.setMode(s.mode);
							const next =
								s.mode === 1;
							if (
								next !==
									batch &&
								next &&
								file &&
								!queue.includes(
									file,
								)
							)
								queue = [
									...queue,
									file,
								];
							batch = next;
						} else {
							tool.clear();
							if (batch) queue = [];
							else file = null;
						}
					}
					return (
						tool.batch === batch &&
						tool.file === file &&
						tool.queue.length ===
							queue.length &&
						tool.queue.every(
							(job, i) =>
								job.file ===
								queue[i],
						)
					);
				},
			),
			100,
		);
	});
});
