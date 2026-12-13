import { module, test } from 'qunit';
import fc from 'fast-check';
import { holdsAsync } from '../../helpers/property';
import { convert, stopEngine } from 'delphitools-v2/lib/pandoc/client';

class FakeWorker extends EventTarget {
	static made: FakeWorker[] = [];
	posted: { id: number }[] = [];
	terminated = false;
	constructor() {
		super();
		FakeWorker.made.push(this);
	}
	postMessage(message: { id: number }) {
		this.posted.push(message);
	}
	terminate() {
		this.terminated = true;
	}
}

type Op =
	| { kind: 'call' }
	| { kind: 'reply'; pick: number; ok: boolean }
	| { kind: 'crash'; message: string };

const op: fc.Arbitrary<Op> = fc.oneof(
	fc.constant<Op>({ kind: 'call' }),
	fc.record({
		kind: fc.constant('reply' as const),
		pick: fc.nat(),
		ok: fc.boolean(),
	}),
	fc.record({
		kind: fc.constant('crash' as const),
		message: fc.constantFrom('', 'boom'),
	}),
);

type Outcome = 'pending' | 'resolved' | 'rejected';

module('Property | fix doc-converter', function (hooks) {
	let saved: typeof Worker;
	hooks.beforeEach(function () {
		saved = globalThis.Worker;
		globalThis.Worker = FakeWorker as unknown as typeof Worker;
	});
	hooks.afterEach(function () {
		stopEngine(new Error('done'));
		globalThis.Worker = saved;
	});

	test('27fad20d a crashed engine settles every call and the next call starts a new one', async function (assert) {
		await holdsAsync(
			assert,
			fc.asyncProperty(
				fc.array(op, { maxLength: 30 }),
				async (ops) => {
					stopEngine(new Error('reset'));
					FakeWorker.made = [];
					let live: FakeWorker | null = null;
					const calls: {
						worker: FakeWorker;
						id: number;
						want: Outcome;
						got: Outcome;
						error?: unknown;
					}[] = [];
					for (const step of ops) {
						if (step.kind === 'call') {
							const before =
								FakeWorker.made
									.length;
							const promise = convert(
								{},
								'',
							);
							const worker =
								FakeWorker.made.at(
									-1,
								)!;
							if (live === null) {
								if (
									FakeWorker
										.made
										.length !==
									before +
										1
								)
									return false;
								live = worker;
							} else if (
								worker !== live
							)
								return false;
							const entry = {
								worker,
								id: worker.posted.at(
									-1,
								)!.id,
								want: 'pending' as Outcome,
								got: 'pending' as Outcome,
								error: undefined as unknown,
							};
							calls.push(entry);
							promise.then(
								() =>
									(entry.got =
										'resolved'),
								(error) => {
									entry.got =
										'rejected';
									entry.error =
										error;
								},
							);
						} else if (
							step.kind === 'reply'
						) {
							const waiting =
								calls.filter(
									(c) =>
										c.want ===
										'pending',
								);
							if (
								!live ||
								!waiting.length
							)
								continue;
							const call =
								waiting[
									step.pick %
										waiting.length
								]!;
							live.dispatchEvent(
								new MessageEvent(
									'message',
									{
										data: {
											type: 'result',
											id: call.id,
											ok: step.ok,
											data: null,
											error: 'failed',
										},
									},
								),
							);
							call.want = step.ok
								? 'resolved'
								: 'rejected';
						} else if (live) {
							live.dispatchEvent(
								new ErrorEvent(
									'error',
									{
										message: step.message,
										cancelable: true,
									},
								),
							);
							for (const c of calls)
								if (
									c.want ===
									'pending'
								)
									c.want =
										'rejected';
							if (!live.terminated)
								return false;
							live = null;
						}
					}
					await new Promise((resolve) =>
						setTimeout(resolve, 0),
					);
					return calls.every(
						(c) =>
							c.got === c.want &&
							(c.got !== 'rejected' ||
								(c.error instanceof
									Error &&
									c.error
										.message !==
										'')),
					);
				},
			),
			200,
		);
	});
});
