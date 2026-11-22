import { module, test } from 'qunit';
import {
	CONVERSIONS,
	conversionsFor,
	type Conversion,
} from 'delphitools-v2/lib/schemata/convert';
import { identityOf } from 'delphitools-v2/lib/schemata/identify';
import {
	MAX_STEPS,
	StepError,
	routesFor,
	stepCost,
	viaOf,
} from 'delphitools-v2/lib/schemata/routes';

const step = (
	from: string,
	to: string,
	extra: Partial<Conversion> = {},
): Conversion => ({
	id: `${from}>${to}`,
	label: to,
	ext: to,
	output: { mime: `x/${to}` },
	accepts: (identity) => identity.mime === `x/${from}`,
	settings: [],
	run: () => Promise.resolve(new Blob()),
	...extra,
});

const chains = (registry: Conversion[], from = 'a') => {
	const identity = identityOf(`x/${from}`);
	return routesFor(
		identity,
		registry.filter((c) => c.accepts(identity)),
		registry,
	).map((r) => r.steps!.map((s) => s.id).join(' '));
};

module('Unit | lib | schemata routes', function () {
	test('a direct conversion beats a route to the same type', function (assert) {
		assert.deepEqual(
			chains([
				step('a', 'b'),
				step('b', 'c'),
				step('a', 'c'),
			]),
			[],
		);
	});

	test('fewer steps first, then the cheaper route', function (assert) {
		const registry = [
			step('a', 'b', {
				output: { mime: 'x/b', lossy: true },
			}),
			step('a', 'd'),
			step('b', 'c'),
			step('d', 'c'),
			step('c', 'e'),
		];
		assert.deepEqual(chains(registry), ['a>d d>c', 'a>d d>c c>e']);
		assert.true(
			stepCost('x/a', registry[0]!) >
				stepCost('x/a', registry[1]!),
		);
	});

	test('inspection outputs and waterfalls take no part', function (assert) {
		const registry = [
			step('a', 'b'),
			step('a', 'i', { inspection: true }),
			step('i', 'j'),
			step('b', 'k', { inspection: true }),
			step('b', 'w', { waterfall: () => true }),
		];
		assert.deepEqual(chains(registry), []);
	});

	test('no route returns to a type it passed', function (assert) {
		const registry = [
			step('a', 'b'),
			step('b', 'a'),
			step('b', 'c'),
			step('c', 'b'),
		];
		assert.deepEqual(chains(registry), ['a>b b>c']);
	});

	test('routes stop at three steps', function (assert) {
		const registry = ['a', 'b', 'c', 'd', 'e'].map((from, i, all) =>
			step(from, all[i + 1] ?? 'f'),
		);
		const found = chains(registry);
		assert.deepEqual(found, ['a>b b>c', 'a>b b>c c>d']);
		assert.strictEqual(MAX_STEPS, 3);
	});

	test('the registry routes PDF to Word through text, DOCX to Markdown directly', function (assert) {
		const pdf = identityOf('application/pdf');
		const word = routesFor(pdf, conversionsFor(pdf)).find(
			(r) => r.id === 'route:text+docx',
		);
		assert.deepEqual(viaOf(word!), ['TXT']);
		const docx = identityOf(
			'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		);
		assert.true(
			conversionsFor(docx).some((c) => c.id === 'markdown'),
		);
		assert.false(
			routesFor(docx, conversionsFor(docx)).some(
				(r) => r.output?.mime === 'text/markdown',
			),
		);
	});

	test('registry routes are short, acyclic and free of inspection steps', function (assert) {
		for (const mime of [
			'video/mp4',
			'audio/mpeg',
			'application/pdf',
			'text/csv',
			'application/json',
			'font/ttf',
			'model/stl',
		]) {
			const identity = identityOf(mime);
			for (const route of routesFor(
				identity,
				conversionsFor(identity),
			)) {
				const steps = route.steps!;
				const mimes = [
					mime,
					...steps.map((s) => s.output!.mime),
				];
				const ok =
					steps.length >= 2 &&
					steps.length <= MAX_STEPS &&
					new Set(mimes).size === mimes.length &&
					!steps.some((s) => s.inspection);
				assert.true(ok, route.id);
			}
		}
	});
	test('no route ends in the input format, aliases included', function (assert) {
		for (const alias of [
			'audio/x-m4a',
			'text/xml',
			'text/rtf',
			'application/x-sqlite3',
		]) {
			const identity = identityOf(alias);
			const ends = routesFor(
				identity,
				conversionsFor(identity),
			).map((r) => r.output!.mime);
			assert.false(ends.includes(identity.mime), alias);
		}
	});

	test('no route takes audio from a step without audio', function (assert) {
		for (const mime of ['model/stl', 'model/obj', 'image/gif']) {
			const identity = identityOf(mime);
			const audio = routesFor(
				identity,
				conversionsFor(identity),
			)
				.filter((r) =>
					r.output!.mime.startsWith('audio/'),
				)
				.map((r) => r.id);
			assert.deepEqual(audio, [], mime);
		}
	});

	test('the via text names the step that made a picture', function (assert) {
		const via = (mime: string) => {
			const identity = identityOf(mime);
			return routesFor(identity, conversionsFor(identity))
				.filter((r) => r.output!.mime === 'image/jpeg')
				.map((r) => viaOf(r).join());
		};
		assert.deepEqual(via('audio/wav'), ['spectrogram']);
		assert.deepEqual(via('font/ttf'), ['specimen']);
		assert.deepEqual(via('model/stl'), ['render']);
		assert.deepEqual(via('video/mp4'), ['contact sheet']);
	});

	test('a route run passes prefixed values, splits progress and names a failing step', async function (assert) {
		const seen: unknown[] = [];
		const quality = (initial: number) => ({
			id: 'q',
			label: 'Q',
			type: 'number' as const,
			min: 0,
			max: 10,
			step: 1,
			initial,
		});
		const fake = (
			from: string,
			to: string,
			initial: number,
			check?: Conversion['check'],
		) =>
			step(from, to, {
				settings: [quality(initial)],
				check,
				run: (_file, _identity, values, progress) => {
					seen.push(values['q']);
					progress(0.5);
					progress(1);
					return Promise.resolve(new Blob([to]));
				},
			});
		const run = (registry: Conversion[], signal: AbortSignal) => {
			const identity = identityOf('x/a');
			const [route] = routesFor(
				identity,
				registry.filter((c) => c.accepts(identity)),
				registry,
			);
			const fractions: number[] = [];
			return {
				fractions,
				work: route!.run(
					new File(['a'], 'in.a'),
					identity,
					{ '1.q': 7, q: 9 },
					(f) => fractions.push(f),
					signal,
				),
			};
		};

		const ok = run(
			[fake('a', 'b', 1), fake('b', 'c', 5)],
			new AbortController().signal,
		);
		const out = await ok.work;
		assert.strictEqual(await out.text(), 'c');
		assert.deepEqual(seen, [7, 9]);
		assert.deepEqual(ok.fractions, [0.25, 0.5, 0.75, 1]);

		const failed = await run(
			[
				fake('a', 'b', 1),
				fake('b', 'c', 5, () => Promise.resolve(false)),
			],
			new AbortController().signal,
		).work.catch((error: unknown) => error);
		assert.true(failed instanceof StepError);
		assert.strictEqual((failed as StepError).step, 2);
		assert.strictEqual((failed as StepError).stepLabel, 'c');

		const controller = new AbortController();
		const stuck = run(
			[
				fake('a', 'b', 1),
				fake('b', 'c', 5, () => new Promise(() => {})),
			],
			controller.signal,
		).work.catch((error: unknown) => error);
		setTimeout(() => controller.abort(), 0);
		assert.strictEqual(((await stuck) as Error).name, 'AbortError');
	});

	test('after an animated step only frame variants follow', function (assert) {
		const first = (list: Conversion[]) => [
			...list.filter((c) => c.id === 'turntable-gif'),
			...list.filter((c) => c.id !== 'turntable-gif'),
		];
		const ids = new Set(CONVERSIONS.map((c) => c.id));
		const stills: string[] = [];
		for (const mime of ['model/stl', 'video/mp4']) {
			const identity = identityOf(mime);
			const routes = routesFor(
				identity,
				first(conversionsFor(identity)).filter(
					(c) => c.id !== 'sheet',
				),
				first(CONVERSIONS),
			);
			assert.true(routes.length > 0);
			for (const { steps } of routes)
				for (const [i, s] of steps!.entries())
					if (
						i > 0 &&
						steps![i - 1]!.output!
							.animated &&
						ids.has(`${s.id}-animated`)
					)
						stills.push(
							steps!
								.map(
									(x) =>
										x.id,
								)
								.join(' '),
						);
		}
		assert.deepEqual(stills, []);
	});
});
