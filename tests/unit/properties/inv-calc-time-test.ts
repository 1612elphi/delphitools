import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { ValidationErrorsIBAN, countrySpecs, validateIBAN } from 'ibantools';
import * as smpte from 'delphitools-v2/components/tools/timecode-calc/smpte';
import {
	FIELD_RULES,
	describeCron,
	nextRuns,
	parseCron,
	parseField,
	type FieldParse,
	type FieldRule,
} from 'delphitools-v2/lib/cron';
import {
	boundsOf,
	initialState,
	modeOf,
	modes,
	parseOf,
	withMode,
	withSub,
	type Mode,
	type SubKey,
} from 'delphitools-v2/components/tools/cron-builder/cron';
import {
	NANOID_ALPHABET,
	clampCount,
	nanoid,
	uuid4,
	uuid7,
	uuid7Timestamp,
	type IdentifierKind,
} from 'delphitools-v2/lib/uuid';
import {
	bitCounts,
	columns,
	type Field,
} from 'delphitools-v2/components/tools/uuid-genny/anatomy';
import {
	AMBIGUOUS_CHARS,
	CHARSET_DIGITS,
	CHARSET_SYMBOLS,
	PASSWORD_MAX_LENGTH,
	PASSWORD_MIN_LENGTH,
	buildCharset,
	charKind,
	generatePassword,
	strengthBand,
} from 'delphitools-v2/lib/password';
import {
	HTTP_STATUSES,
	STATUS_CLASSES,
	filterStatuses,
	lookupStatus,
	type StatusClass,
} from 'delphitools-v2/lib/http-status';
import {
	categories,
	convert,
} from 'delphitools-v2/components/tools/unit-converter/units';
import {
	STUPID_CATEGORIES,
	convertStupid,
	formatStupid,
} from 'delphitools-v2/lib/stupid-units';
import {
	expectedCheck,
	mod97,
	partsOf,
} from 'delphitools-v2/components/tools/iban-checker/anatomy';
import { formatAmount, parseNumber } from 'delphitools-v2/lib/recipe-scale';
import {
	MATH_CONSTANTS,
	formatScientific,
} from 'delphitools-v2/lib/math-constants';
import {
	difference,
	read,
	rewrite,
	type Reading,
} from 'delphitools-v2/components/tools/time-calc/time';
import { allTools } from 'delphitools-v2/lib/tools';
import { searchTools } from 'delphitools-v2/lib/omni';

class Sweep {
	cases = 0;
	failure: string | null = null;

	check(ok: boolean, describe: () => string) {
		this.cases++;
		if (!ok && this.failure === null) this.failure = describe();
	}

	settle(assert: Assert, count: number) {
		assert.strictEqual(
			this.failure,
			null,
			`counterexample: ${this.failure}`,
		);
		assert.strictEqual(this.cases, count, 'domain size');
	}
}

const span = (lo: number, hi: number, step = 1) => {
	const out: number[] = [];
	for (let v = lo; v <= hi; v += step) out.push(v);
	return out;
};

function cronItem(rule: FieldRule, lo = rule.min, hi = rule.max) {
	const value = fc.integer({ min: lo, max: hi });
	const step = fc.integer({ min: 1, max: rule.rangeMax - rule.min + 2 });
	const ordered = fc
		.tuple(value, value)
		.map(([a, b]) => (a <= b ? [a, b] : [b, a]));
	return fc.oneof(
		value.map(String),
		fc.tuple(value, step).map(([v, s]) => `${v}/${s}`),
		ordered.map(([a, b]) => `${a}-${b}`),
		fc.tuple(ordered, step).map(([[a, b], s]) => `${a}-${b}/${s}`),
		...(lo === rule.min && hi >= rule.rangeMax
			? [fc.constant('*'), step.map((s) => `*/${s}`)]
			: []),
	);
}
const cronField = (rule: FieldRule, lo?: number, hi?: number) =>
	fc
		.array(cronItem(rule, lo, hi), { minLength: 1, maxLength: 3 })
		.map((items) => items.join(','));
const cronExpression = (hours = cronField(FIELD_RULES[1]!)) =>
	fc
		.tuple(
			cronField(FIELD_RULES[0]!),
			hours,
			cronField(FIELD_RULES[2]!),
			cronField(FIELD_RULES[3]!),
			cronField(FIELD_RULES[4]!),
		)
		.map((fields) => fields.join(' '));

type Ok = Extract<FieldParse, { ok: true }>;
const FROM = new Date(2026, 4, 1, 12, 7);

function withBytes<T>(byte: number, run: () => T): T {
	crypto.getRandomValues = <A extends ArrayBufferView | null>(
		array: A,
	) => {
		new Uint8Array(array!.buffer).fill(byte);
		return array;
	};
	try {
		return run();
	} finally {
		// restores prototype method
		delete (crypto as Partial<Crypto>).getRandomValues;
	}
}

module('Property | inv calc time', function () {
	module('timecode', function () {
		test('frames(parts(n)) = n for every frame of the first hour at every rate', function (assert) {
			const sweep = new Sweep();
			let count = 0;
			for (const rate of smpte.rates) {
				const hour = smpte.frames(
					{ h: 1, m: 0, s: 0, f: 0 },
					rate,
				);
				for (let n = 0; n < hour; n++) {
					const back = smpte.frames(
						smpte.parts(n, rate),
						rate,
					);
					sweep.check(
						back === n,
						() =>
							`${rate.id} ${n} -> ${back}`,
					);
				}
				count += hour;
			}
			sweep.settle(assert, count);
		});

		test('parse(format(parts(n))) = n without a snap, every frame of a ten-minute drop cycle', function (assert) {
			const sweep = new Sweep();
			let count = 0;
			for (const rate of smpte.rates.filter((r) => r.drop)) {
				const cycle = smpte.frames(
					{ h: 0, m: 10, s: 0, f: 0 },
					rate,
				);
				for (let n = 0; n < cycle; n++) {
					const label = smpte.format(
						smpte.parts(n, rate),
						rate,
					);
					const r = smpte.parse(label, rate);
					sweep.check(
						r.ok &&
							r.frames === n &&
							r.snappedFrom ===
								undefined,
						() =>
							`${rate.id} ${n} ${label}`,
					);
				}
				count += cycle;
			}
			sweep.settle(assert, count);
		});

		test('register(digitsOf(register(d))) = register(d), every digit string up to five long', function (assert) {
			const sweep = new Sweep();
			const visit = (digits: string) => {
				for (const drop of [false, true]) {
					const shown = smpte.register(
						digits,
						drop,
					);
					const back = smpte.digitsOf(shown);
					sweep.check(
						digits === ''
							? shown === ''
							: back ===
									digits.padStart(
										8,
										'0',
									) &&
									smpte.register(
										back,
										drop,
									) ===
										shown,
						() =>
							`${digits} ${drop} ${shown}`,
					);
				}
			};
			const grow = (prefix: string) => {
				visit(prefix);
				if (prefix.length < 5)
					for (let d = 0; d < 10; d++)
						grow(prefix + d);
			};
			grow('');
			sweep.settle(assert, 2 * 111_111);
		});

		test('clock reads back to the millisecond', function (assert) {
			holds(
				assert,
				fc.property(
					fc.double({
						min: -1e11,
						max: 1e11,
						noNaN: true,
					}),
					(value) => {
						const m =
							/^(-?)(\d{2,}):(\d{2}):(\d{2})\.(\d{3})$/.exec(
								smpte.clock(
									value,
								),
							);
						if (!m) return false;
						const back =
							Number(m[2]) * 3600 +
							Number(m[3]) * 60 +
							Number(m[4]) +
							Number(m[5]) / 1000;
						return (
							Number(m[3]) < 60 &&
							Number(m[4]) < 60 &&
							back * 1000 ===
								Math.round(
									Math.abs(
										value,
									) *
										1000,
								)
						);
					},
				),
			);
		});
	});

	module('cron', function () {
		test('month and weekday names in any case parse as their numbers', function (assert) {
			const sweep = new Sweep();
			const names = [
				[
					3,
					[
						'jan',
						'feb',
						'mar',
						'apr',
						'may',
						'jun',
						'jul',
						'aug',
						'sep',
						'oct',
						'nov',
						'dec',
					],
					1,
				],
				[
					4,
					[
						'sun',
						'mon',
						'tue',
						'wed',
						'thu',
						'fri',
						'sat',
					],
					0,
				],
			] as const;
			for (const [index, list, first] of names) {
				const rule = FIELD_RULES[index]!;
				list.forEach((name, i) => {
					const want = parseField(
						String(first + i),
						rule,
					) as Ok;
					for (const typed of [
						name,
						name.toUpperCase(),
						name[0]!.toUpperCase() +
							name.slice(1),
					]) {
						const r = parseField(
							typed,
							rule,
						);
						sweep.check(
							r.ok &&
								r.values.join() ===
									want.values.join() &&
								r.canon ===
									want.canon,
							() => typed,
						);
					}
				});
			}
			sweep.settle(assert, 3 * 19);
		});

		test('the canonical expression is a fixed point and runs at the same times', function (assert) {
			holds(
				assert,
				fc.property(cronExpression(), (expr) => {
					const p = parseCron(expr);
					if (!p.ok) return false;
					const again = parseCron(p.expression);
					if (
						!again.ok ||
						again.expression !==
							p.expression
					)
						return false;
					const a = nextRuns(p, 8, FROM).map(
						Number,
					);
					const b = nextRuns(again, 8, FROM).map(
						Number,
					);
					return a.join() === b.join();
				}),
				150,
			);
		});

		test('describeCron never prints undefined or NaN', function (assert) {
			holds(
				assert,
				fc.property(cronExpression(), (expr) => {
					const p = parseCron(expr);
					const text = p.ok
						? describeCron(p.fields)
						: '';
					return (
						text !== '' &&
						!/undefined|NaN/.test(text)
					);
				}),
				500,
			);
		});

		test('nextRuns: later than the start, strictly increasing, each a time the fields allow (hours 4-20, clear of DST shifts)', function (assert) {
			holds(
				assert,
				fc.property(
					cronExpression(
						cronField(
							FIELD_RULES[1]!,
							4,
							20,
						),
					),
					(expr) => {
						const p = parseCron(expr);
						if (!p.ok) return false;
						const [
							minute,
							hour,
							dom,
							month,
							dow,
						] = p.fields as Ok[];
						const runs = nextRuns(
							p,
							8,
							FROM,
						);
						return runs.every((t, i) => {
							const domHit =
								dom!.values.includes(
									t.getDate(),
								);
							const dowHit =
								dow!.values.includes(
									t.getDay(),
								);
							const day =
								dom!.any ||
								dow!.any
									? (dom!
											.any ||
											domHit) &&
										(dow!
											.any ||
											dowHit)
									: domHit ||
										dowHit;
							return (
								t >
									(i === 0
										? FROM
										: runs[
												i -
													1
											]!) &&
								minute!.values.includes(
									t.getMinutes(),
								) &&
								hour!.values.includes(
									t.getHours(),
								) &&
								month!.values.includes(
									t.getMonth() +
										1,
								) &&
								day
							);
						});
					},
				),
				150,
			);
		});

		// berlin 2026-03-29 repeats 03:30
		test.todo(
			'nextRuns never lists a time twice or out of order across a DST gap in the local zone',
			function (assert) {
				let gap: Date | undefined;
				for (let d = 0; d < 366 && !gap; d++) {
					const day = new Date(2026, 0, 1 + d);
					const next = new Date(2026, 0, 2 + d);
					if (
						next.getTime() - day.getTime() <
						86_400_000
					)
						gap = day;
				}
				assert.ok(
					gap,
					'the local zone has a spring-forward day in 2026',
				);
				const p = parseCron('0,30 * * * *');
				if (!gap || !p.ok) return;
				const runs = nextRuns(p, 96, gap);
				assert.true(
					runs.every(
						(t, i) =>
							i === 0 ||
							t > runs[i - 1]!,
					),
				);
			},
		);

		test('cron-builder: every mode and every sub-value a control can set leaves a parsing field in that mode', function (assert) {
			const sweep = new Sweep();
			const keys: SubKey[] = ['value', 'lo', 'hi', 'step'];
			let count = 0;
			for (const rule of FIELD_RULES) {
				const kind = rule.kind;
				for (const mode of modes) {
					const start = withMode(
						initialState(),
						kind,
						mode,
					);
					sweep.check(
						modeOf(parseOf(start, kind)) ===
							mode,
						() => `${kind} ${mode}`,
					);
					count++;
					for (const key of keys) {
						const [low, high] = boundsOf(
							kind,
							key,
						);
						for (
							let raw = low - 3;
							raw <= high + 3;
							raw++
						) {
							const next = withSub(
								start,
								kind,
								key,
								raw,
							);
							const s =
								next.subs[kind];
							// withMode makes step 2
							const inside =
								keys.every(
									(k) => {
										const [
											l,
											h,
										] =
											boundsOf(
												kind,
												k,
											);
										return k ===
											'step'
											? s.step >=
													1 &&
													s.step <=
														h
											: s[
													k
												] >=
													l &&
													s[
														k
													] <=
														h;
									},
								);
							sweep.check(
								inside &&
									s.lo <=
										s.hi &&
									modeOf(
										parseOf(
											next,
											kind,
										),
									) ===
										mode &&
									parseCron(
										next.box,
									).ok,
								() =>
									`${kind} ${mode} ${key} ${raw} ${next.fields[kind]}`,
							);
							count++;
						}
					}
				}
			}
			sweep.settle(assert, count);
		});

		test('cron-builder: withMode from every sub-value lands in that mode with the values it names', function (assert) {
			const sweep = new Sweep();
			let count = 0;
			for (const rule of FIELD_RULES) {
				const kind = rule.kind;
				const norm = (v: number) =>
					kind === 'dow' && v === 7 ? 0 : v;
				const run = (
					subs: object,
					mode: Mode,
					want: number[],
				) => {
					const state = initialState();
					state.subs[kind] = {
						...state.subs[kind],
						...subs,
					};
					const p = parseOf(
						withMode(state, kind, mode),
						kind,
					);
					const got = p.ok ? p.values.join() : '';
					sweep.check(
						modeOf(p) === mode &&
							got ===
								[
									...new Set(
										want.map(
											norm,
										),
									),
								]
									.sort(
										(
											a,
											b,
										) =>
											a -
											b,
									)
									.join(),
						() =>
							`${kind} ${mode} ${JSON.stringify(subs)} ${got}`,
					);
					count++;
				};
				const [vl, vh] = boundsOf(kind, 'value');
				for (let v = vl; v <= vh; v++)
					run({ value: v }, 'value', [v]);
				const [rl, rh] = boundsOf(kind, 'lo');
				for (let lo = rl; lo <= rh; lo++)
					for (let hi = lo; hi <= rh; hi++)
						run(
							{ lo, hi },
							'range',
							span(lo, hi),
						);
				const [sl, sh] = boundsOf(kind, 'step');
				for (let step = sl; step <= sh; step++)
					run(
						{ step },
						'step',
						span(
							rule.min,
							rule.rangeMax,
							step,
						),
					);
			}
			sweep.settle(assert, count);
		});
	});

	module('identifiers', function () {
		test('every byte value in the version and variant positions gives RFC 9562 bits; nanoid maps each byte to alphabet[byte % 64]', function (assert) {
			const sweep = new Sweep();
			const hits = new Map<string, number>();
			for (let byte = 0; byte < 256; byte++) {
				const [v4, v7, nano] = withBytes(byte, () => [
					uuid4(),
					uuid7(0),
					nanoid(),
				]);
				for (const [id, version] of [
					[v4, '4'],
					[v7, '7'],
				] as const) {
					sweep.check(
						id[14] === version &&
							'89ab'.includes(
								id[19]!,
							) &&
							id[15] ===
								(
									byte &
									0x0f
								).toString(
									16,
								) &&
							parseInt(id[19]!, 16) %
								4 ===
								(byte >> 4) % 4,
						() => `${byte} ${id}`,
					);
				}
				const char = NANOID_ALPHABET[byte % 64]!;
				sweep.check(
					nano === char.repeat(21),
					() => `${byte} ${nano}`,
				);
				hits.set(char, (hits.get(char) ?? 0) + 1);
			}
			sweep.settle(assert, 256 * 3);
			assert.true(
				[...NANOID_ALPHABET].every(
					(c) => hits.get(c) === 4,
				),
				'each nanoid character from exactly 4 byte values',
			);
		});

		test('uuid7 carries any 48-bit timestamp and sorts by it', function (assert) {
			holds(
				assert,
				fc.property(
					fc.integer({
						min: 0,
						max: 2 ** 48 - 1,
					}),
					fc.integer({
						min: 0,
						max: 2 ** 48 - 1,
					}),
					(a, b) => {
						const ia = uuid7(a);
						const ib = uuid7(b);
						return (
							uuid7Timestamp(ia) ===
								a &&
							(a < b
								? ia < ib
								: a > b
									? ia >
										ib
									: true)
						);
					},
				),
			);
		});

		test('anatomy columns hold the bits bitCounts names, and each column decodes to its character', function (assert) {
			const sweep = new Sweep();
			const kinds: [IdentifierKind, () => string][] = [
				['uuid4', uuid4],
				['uuid7', () => uuid7()],
				['nanoid', () => nanoid()],
			];
			for (let i = 0; i < 50; i++)
				for (const [kind, make] of kinds) {
					const id = make();
					const cols = columns(id, kind).filter(
						(c) => c !== null,
					);
					const counts = new Map<Field, number>();
					for (const c of cols)
						for (const f of c.fields)
							counts.set(
								f,
								(counts.get(
									f,
								) ?? 0) + 1,
							);
					const decoded = cols.every((c) => {
						const n = c.bits.reduce(
							(acc, b) =>
								acc * 2 +
								Number(b),
							0,
						);
						return kind === 'nanoid'
							? NANOID_ALPHABET[n] ===
									c.character
							: n ===
									parseInt(
										c.character,
										16,
									);
					});
					sweep.check(
						decoded &&
							bitCounts(kind).every(
								([f, n]) =>
									counts.get(
										f,
									) === n,
							) &&
							counts.size ===
								bitCounts(kind)
									.length,
						() => `${kind} ${id}`,
					);
				}
			sweep.settle(assert, 150);
		});

		test('clampCount stays in 1..100 and keeps whole counts inside it, every integer -10..210', function (assert) {
			const sweep = new Sweep();
			for (let n = -10; n <= 210; n++) {
				const c = clampCount(n);
				sweep.check(
					c === Math.min(100, Math.max(1, n)),
					() => `${n} -> ${c}`,
				);
			}
			sweep.settle(assert, 221);
		});
	});

	module('password', function () {
		test('charKind over every UTF-16 code unit: digit and symbol exactly for their sets', function (assert) {
			const sweep = new Sweep();
			for (let code = 0; code < 0x10000; code++) {
				const ch = String.fromCharCode(code);
				const want = CHARSET_DIGITS.includes(ch)
					? 'digit'
					: CHARSET_SYMBOLS.includes(ch)
						? 'symbol'
						: 'letter';
				sweep.check(
					charKind(ch) === want,
					() => `${code}`,
				);
			}
			sweep.settle(assert, 0x10000);
		});

		test('every class mix and every length 0..200: the password is drawn from the pool at the clamped length', function (assert) {
			const sweep = new Sweep();
			let source = 0;
			const next = () =>
				(source = (source * 1103515245 + 12345) >>> 0);
			for (let mask = 0; mask < 32; mask++) {
				const spec = {
					lowercase: !!(mask & 1),
					uppercase: !!(mask & 2),
					digits: !!(mask & 4),
					symbols: !!(mask & 8),
					excludeAmbiguous: !!(mask & 16),
				};
				if ((mask & 15) === 0) {
					sweep.check(
						(() => {
							try {
								buildCharset(
									spec,
								);
								return false;
							} catch {
								return true;
							}
						})(),
						() => `${mask} built a pool`,
					);
					continue;
				}
				const pool = buildCharset(spec);
				sweep.check(
					new Set(pool).size === pool.length &&
						(!spec.excludeAmbiguous ||
							![
								...AMBIGUOUS_CHARS,
							].some((c) =>
								pool.includes(
									c,
								),
							)),
					() => `${mask} ${pool}`,
				);
				for (let length = 0; length <= 200; length++) {
					const out = generatePassword(
						{ ...spec, length },
						next,
					);
					const want = Math.min(
						PASSWORD_MAX_LENGTH,
						Math.max(
							PASSWORD_MIN_LENGTH,
							length,
						),
					);
					sweep.check(
						out.length === want &&
							[...out].every((c) =>
								pool.includes(
									c,
								),
							),
						() =>
							`${mask} ${length} ${out}`,
					);
				}
			}
			sweep.settle(assert, 2 + 30 * 202);
		});

		test('strengthBand never falls as bits rise, every half bit 0..1000', function (assert) {
			const order = ['Weak', 'Fair', 'Strong', 'Very strong'];
			const sweep = new Sweep();
			let last = 0;
			for (let b = 0; b <= 2000; b++) {
				const rank = order.indexOf(strengthBand(b / 2));
				sweep.check(rank >= last, () => `${b / 2}`);
				last = rank;
			}
			sweep.settle(assert, 2001);
		});
	});

	module('lookup tables', function () {
		test('lookupStatus over every code 0..999 finds exactly the table row, in its class', function (assert) {
			const sweep = new Sweep();
			for (let code = 0; code < 1000; code++) {
				const rows = HTTP_STATUSES.filter(
					(s) => s.code === code,
				);
				const hit = lookupStatus(code);
				sweep.check(
					rows.length <= 1 &&
						hit === (rows[0] ?? null) &&
						(!hit ||
							hit.class ===
								Math.floor(
									code /
										100,
								)),
					() => `${code}`,
				);
			}
			sweep.settle(assert, 1000);
		});

		test('filterStatuses, every 1-3 digit query by every class filter: exactly the matching rows, grouped in class order', function (assert) {
			const sweep = new Sweep();
			const classes: (StatusClass | null)[] = [
				null,
				...STATUS_CLASSES.map((c) => c.class),
			];
			let count = 0;
			for (let len = 1; len <= 3; len++)
				for (let n = 0; n < 10 ** len; n++) {
					const query = String(n).padStart(
						len,
						'0',
					);
					for (const cls of classes) {
						const groups = filterStatuses(
							query,
							cls,
						);
						const got = groups.flatMap(
							(g) => g.items,
						);
						const want =
							HTTP_STATUSES.filter(
								(s) =>
									(cls ===
										null ||
										s.class ===
											cls) &&
									(String(
										s.code,
									).includes(
										query,
									) ||
										s.phrase
											.toLowerCase()
											.includes(
												query,
											)),
							).sort(
								(a, b) =>
									a.class -
									b.class,
							);
						sweep.check(
							got.length ===
								want.length &&
								got.every(
									(
										s,
										i,
									) =>
										s ===
										want[
											i
										],
								) &&
								groups.every(
									(
										g,
										i,
									) =>
										g
											.items
											.length >
											0 &&
										g.items.every(
											(
												s,
											) =>
												s.class ===
												g.class,
										) &&
										(i ===
											0 ||
											g.class >
												groups[
													i -
														1
												]!
													.class),
								),
							() => `${query} ${cls}`,
						);
						count++;
					}
				}
			sweep.settle(assert, count);
		});

		test('unit converter: every pair of units in every category converts there and back, and through a third unit, to twelve figures', function (assert) {
			const sweep = new Sweep();
			const values = [
				-40, -1, 0, 1e-6, 0.5, 1, 37, 1234.5678, 1e9,
			];
			const near = (a: number, b: number) =>
				Math.abs(a - b) <=
				1e-12 * Math.max(1, Math.abs(a), Math.abs(b));
			let count = 0;
			for (const { name, units } of categories) {
				sweep.check(
					new Set(units.map((u) => u.symbol))
						.size === units.length,
					() => `${name} symbols`,
				);
				count++;
				for (const a of units)
					for (const b of units)
						for (const v of values) {
							const there = convert(
								v,
								a,
								b,
							);
							const via = convert(
								convert(
									v,
									a,
									units[0]!,
								),
								units[0]!,
								b,
							);
							sweep.check(
								Number.isFinite(
									there,
								) &&
									near(
										convert(
											there,
											b,
											a,
										),
										v,
									) &&
									near(
										via,
										there,
									),
								() =>
									`${name} ${v} ${a.symbol} -> ${b.symbol}`,
							);
							count++;
						}
			}
			sweep.settle(assert, count);
		});

		test('stupid units: keys unique, factors positive and sorted; every pair converts there and back and formats as a number', function (assert) {
			const sweep = new Sweep();
			let count = 0;
			for (const cat of STUPID_CATEGORIES) {
				const keys = cat.units.map((u) => u.key);
				sweep.check(
					new Set(keys).size === keys.length &&
						cat.units.every(
							(u, i) =>
								Number.isFinite(
									u.factor,
								) &&
								u.factor > 0 &&
								(i === 0 ||
									cat
										.units[
										i -
											1
									]!
										.factor <=
										u.factor),
						),
					() => cat.key,
				);
				count++;
				for (const a of cat.units)
					for (const b of cat.units) {
						const there = convertStupid(
							1,
							a,
							b,
						);
						const back = convertStupid(
							there,
							b,
							a,
						);
						const text =
							formatStupid(there);
						sweep.check(
							Math.abs(back - 1) <=
								1e-12 &&
								text !== '' &&
								!/NaN|Infinity/.test(
									text,
								),
							() =>
								`${cat.key} ${a.key} -> ${b.key} ${text}`,
						);
						count++;
					}
			}
			sweep.settle(assert, count);
		});
	});

	module('iban', function () {
		const tiles = (iban: string) => {
			const parts = partsOf(iban);
			return (
				parts[0]!.start === 0 &&
				parts.at(-1)!.end === iban.length &&
				parts.every(
					(p, j) =>
						p.end > p.start &&
						p.text ===
							iban.slice(
								p.start,
								p.end,
							) &&
						(j === 0 ||
							p.start ===
								parts[j - 1]!
									.end),
				)
			);
		};
		const filler = 'X'.repeat(64);

		test('partsOf tiles the IBAN without gap or overlap, every two-letter country but JO by every length 9..64', function (assert) {
			const sweep = new Sweep();
			const A = 'A'.charCodeAt(0);
			for (let i = 0; i < 26 * 26; i++) {
				const cc =
					String.fromCharCode(
						A + Math.floor(i / 26),
					) + String.fromCharCode(A + (i % 26));
				if (cc === 'JO') continue;
				for (let length = 9; length <= 64; length++)
					sweep.check(
						tiles(
							(
								cc +
								'00' +
								filler
							).slice(0, length),
						),
						() => `${cc} ${length}`,
					);
			}
			sweep.settle(assert, 675 * 56);
		});

		// ibantools: jo bank/branch overlap
		test.todo('partsOf tiles a Jordanian IBAN', function (assert) {
			assert.true(tiles(`JO00${filler}`.slice(0, 30)));
		});

		test('expectedCheck is the check ibantools wants, and gives mod97 = 1', function (assert) {
			const countries = Object.keys(countrySpecs).filter(
				(cc) => countrySpecs[cc]!.chars,
			);
			holds(
				assert,
				fc.property(
					fc.constantFrom(...countries),
					fc.string({
						unit: fc.constantFrom(
							...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ',
						),
						minLength: 5,
						maxLength: 30,
					}),
					fc.integer({ min: 0, max: 99 }),
					fc.boolean(),
					(cc, bban, typed, fix) => {
						const want = expectedCheck(
							`${cc}00${bban}`,
						)!;
						const check = fix
							? want
							: String(
									typed,
								).padStart(
									2,
									'0',
								);
						const iban = `${cc}${check}${bban}`;
						const codes =
							validateIBAN(
								iban,
							).errorCodes;
						const flagged = codes.includes(
							ValidationErrorsIBAN.WrongIBANChecksum,
						);
						const format = codes.includes(
							ValidationErrorsIBAN.WrongBBANFormat,
						);
						return (
							mod97(
								`${cc}${want}${bban}`,
							) === 1 &&
							expectedCheck(iban) ===
								want &&
							flagged ===
								(format ||
									check !==
										want)
						);
					},
				),
				500,
			);
		});
	});

	module('numbers', function () {
		test('formatAmount glyphs read back to themselves, every whole 0..99 with each glyph', function (assert) {
			const sweep = new Sweep();
			const glyphs = [
				'⅛',
				'¼',
				'⅓',
				'⅜',
				'½',
				'⅝',
				'⅔',
				'¾',
				'⅞',
			];
			for (let whole = 0; whole <= 99; whole++)
				for (const g of glyphs) {
					const text = whole ? `${whole}${g}` : g;
					sweep.check(
						formatAmount(
							parseNumber(text),
						) === text,
						() => text,
					);
				}
			sweep.settle(assert, 900);
		});

		test('formatScientific: normalised mantissa, reads back to six figures, any finite non-zero double', function (assert) {
			const back = (text: string) => {
				const m =
					/^(-?[\d.]+)(?: × 10\^(-?\d+))?$/.exec(
						text,
					);
				if (!m) return { value: NaN, mantissa: NaN };
				return {
					value: Number(
						m[2] === undefined
							? m[1]
							: `${m[1]}e${m[2]}`,
					),
					mantissa:
						m[2] === undefined
							? 1
							: Math.abs(
									Number(
										m[1],
									),
								),
				};
			};
			const ok = (value: number) => {
				const { value: read, mantissa } = back(
					formatScientific(value),
				);
				return (
					mantissa >= 1 &&
					mantissa < 10 &&
					Math.abs(read - value) <=
						5e-6 * Math.abs(value)
				);
			};
			assert.true(
				ok(9999999.6),
				'9999999.6, once "10 × 10^6"',
			);
			assert.true(
				ok(5e-324),
				'5e-324, once "Infinity × 10^-324"',
			);
			assert.true(
				MATH_CONSTANTS.every((c) => ok(c.value)),
				'every constant',
			);
			holds(
				assert,
				fc.property(
					fc
						.double({
							noNaN: true,
							noDefaultInfinity: true,
						})
						.filter((v) => v !== 0),
					ok,
				),
				1000,
			);
		});
	});

	module('time', function () {
		test('difference splits a span into whole days, hours, minutes and seconds that add back up', function (assert) {
			holds(
				assert,
				fc.property(
					fc.integer({
						min: -8.64e15,
						max: 8.64e15,
					}),
					fc.integer({
						min: -8.64e15,
						max: 8.64e15,
					}),
					(a, b) => {
						const d = difference(
							new Date(a),
							new Date(b),
						);
						return (
							d.hours < 24 &&
							d.minutes < 60 &&
							d.seconds < 60 &&
							d.days * 86_400 +
								d.hours * 3600 +
								d.minutes * 60 +
								d.seconds ===
								Math.floor(
									Math.abs(
										b -
											a,
									) /
										1000,
								)
						);
					},
				),
			);
		});

		// 1e11 reads as ms
		test('rewrite then read returns the instant at the precision of the typed format, 1973 to 5000', function (assert) {
			const formats: [Reading['format'], number][] = [
				['unix', 1000],
				['unixMs', 1],
				['iso', 1],
				['rfc822', 1000],
			];
			holds(
				assert,
				fc.property(
					fc.integer({
						min: 1e11,
						max: Date.UTC(5000, 0, 1),
					}),
					fc.constantFrom(...formats),
					(ms, [format, precision]) => {
						const date = new Date(ms);
						const text = rewrite(date, {
							date,
							format,
							floating: false,
						});
						return (
							read(
								text,
								'UTC',
							)?.date.getTime() ===
							Math.floor(
								ms / precision,
							) *
								precision
						);
					},
				),
			);
		});
	});

	module('tools', function () {
		test('searchTools never throws, and returns registered tools in registry order without repeats', function (assert) {
			const order = new Map(allTools.map((t, i) => [t, i]));
			holds(
				assert,
				fc.property(
					fc.string({
						unit: 'binary',
						maxLength: 12,
					}),
					(q) => {
						const hits = searchTools(q);
						return hits.every(
							(t, i) =>
								order.has(t) &&
								(i === 0 ||
									order.get(
										t,
									)! >
										order.get(
											hits[
												i -
													1
											]!,
										)!),
						);
					},
				),
				200,
			);
		});
	});
});
