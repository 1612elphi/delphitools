import { module, test } from 'qunit';
import fc from 'fast-check';
import {
	compute,
	loadEngines,
} from 'delphitools-v2/components/tools/algebra-calc/algebra';
import { holds } from '../../helpers/property';

const polynomial = fc
	.tuple(
		fc
			.integer({ min: 1, max: 9 })
			.chain((a) => fc.constantFrom(a, -a)),
		fc.array(fc.integer({ min: -9, max: 9 }), {
			minLength: 1,
			maxLength: 3,
		}),
	)
	.map(([lead, rest]) =>
		[lead, ...rest]
			.map((c, i) => `${c}*x^${rest.length - i}`)
			.join(' + '),
	);

const SAMPLES = [-2.5, -0.75, 0.5, 1.25, 3];
const same = (a: number, b: number) =>
	Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

module('Property | fix algebra-calc', function () {
	test('88d0dbab the integral of any polynomial differentiates back to it', async function (assert) {
		const engines = await loadEngines();
		const { math } = engines;
		holds(
			assert,
			fc.property(polynomial, (p) => {
				const integral = compute(
					engines,
					'integral',
					p,
					'x',
				);
				if (!integral.endsWith(' + C')) return false;
				const slope = math.derivative(
					integral.slice(0, -4),
					'x',
				);
				return SAMPLES.every((x) =>
					same(
						slope.evaluate({ x }) as number,
						math.evaluate(p, {
							x,
						}) as number,
					),
				);
			}),
			100,
		);
	});

	// nerdamer 1.1.13 sign bug
	test.todo(
		'88d0dbab the factored form is the same polynomial',
		async function (assert) {
			const engines = await loadEngines();
			const { math } = engines;
			holds(
				assert,
				fc.property(polynomial, (p) => {
					const factored = compute(
						engines,
						'factor',
						p,
						'x',
					);
					return SAMPLES.every((x) =>
						same(
							math.evaluate(
								factored,
								{ x },
							) as number,
							math.evaluate(p, {
								x,
							}) as number,
						),
					);
				}),
				100,
			);
		},
	);

	test('88d0dbab an answer does not depend on what was computed before it', async function (assert) {
		const engines = await loadEngines();
		holds(
			assert,
			fc.property(
				fc.array(
					fc.tuple(
						fc.constantFrom<
							'factor' | 'integral'
						>('factor', 'integral'),
						fc.oneof(
							polynomial,
							fc
								.tuple(
									fc.constantFrom(
										'x',
										'y',
									),
									fc.integer(
										{
											min: -9,
											max: 9,
										},
									),
								)
								.map(
									([
										v,
										k,
									]) =>
										`${v} = ${k}`,
								),
						),
					),
					{ minLength: 1, maxLength: 4 },
				),
				fc.constantFrom<'factor' | 'integral'>(
					'factor',
					'integral',
				),
				polynomial,
				(before, op, p) => {
					const fresh = compute(
						engines,
						op,
						p,
						'x',
					);
					for (const [prior, input] of before)
						compute(
							engines,
							prior,
							input,
							'x',
						);
					return (
						compute(engines, op, p, 'x') ===
						fresh
					);
				},
			),
			100,
		);
	});
});
