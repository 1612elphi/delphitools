import { module, test } from 'qunit';
import fc from 'fast-check';
import qrcode from 'qrcode-generator';
import * as math from 'mathjs';
import { holds } from '../../helpers/property';
import {
	SheetMotion,
	duration,
	shareAt,
	order,
	place,
	sizeOf,
	overhang,
	zigzag,
	type CodeSheet,
	type Sweep,
} from 'delphitools-v2/components/tools/qr-genny/code-sheet';
import {
	eventString,
	type EventData,
} from 'delphitools-v2/components/tools/qr-genny/event';
import { qrMatrix } from 'delphitools-v2/components/tools/qr-genny/qr';
import {
	BARCODE_TYPES,
	TYPE_LIST,
	filterContent,
	isContentCompatible,
	mod10CheckDigit,
} from 'delphitools-v2/components/tools/code-genny/barcode';
import {
	arrangement,
	calculate,
	formatNumber,
	groupBreaks,
	join,
	keyIds,
	kind,
	openParens,
	parts,
	pieces,
	printfG,
	text as keyText,
	toggledSign,
	typed,
	withExact,
} from 'delphitools-v2/components/tools/sci-calc/entry';
import {
	blend,
	curveName,
	format as graphFormat,
	loadMathjs,
	nextColour,
	niceCeil,
	niceFloor,
	number as graphNumber,
	palette,
	runs,
	spread,
	stepStep,
	stepTrace,
	steps,
	tickLabel,
	zoomed,
	spanX,
	spanY,
	spans,
	type Plane,
} from 'delphitools-v2/components/tools/graph-calc/graph';
import {
	equationToPolynomial,
	solutionName,
	solveRoots,
} from 'delphitools-v2/components/tools/algebra-calc/algebra';
import { parse, type Input, type Step } from 'delphitools-v2/lib/recipe-parse';
import {
	formatAmount,
	parseNumber,
	scaleIngredient,
} from 'delphitools-v2/lib/recipe-scale';
import { render, type Rendered } from 'delphitools-v2/lib/recipe-layout';
import { toHtml, toText } from 'delphitools-v2/lib/recipe-export';
import {
	syntaxLines,
	type Run,
} from 'delphitools-v2/components/tools/recipe-table/syntax';
import { createHistoryStore } from 'delphitools-v2/lib/history-store';
import { shortcutKey } from 'delphitools-v2/lib/shortcut-key';

const double = fc.double({ noNaN: true, noDefaultInfinity: true });

const recipeLine = fc.oneof(
	fc.constantFrom(
		'Mix',
		'Bake | 20 min',
		'Fold | gently | well',
		'|',
		'Rest',
	),
	fc
		.tuple(
			fc.constantFrom('flour', 'eggs', 'salt', 'milk', ''),
			fc.constantFrom(
				'',
				': 200 g',
				': 2',
				': 1½ cups',
				': 3-4 tbsp',
				':',
			),
			fc.constantFrom('', ' | sifted', ' | cold | <b>&'),
			fc.constantFrom('', ' / chop', ' / beat | lightly'),
		)
		.map(
			([name, quantity, detail, prep]) =>
				`- ${name}${quantity}${detail}${prep}`,
		),
	fc.constantFrom(
		'= A',
		'= B',
		'@A',
		'@B | half',
		'x shells',
		'> rest overnight',
		'>',
		'',
	),
	fc.constantFrom(
		'title: Bread',
		'serves: 4',
		'units: metric',
		'  title :  Pie  ',
	),
);
const recipeText = fc
	.array(recipeLine, { maxLength: 24 })
	.map((lines) => lines.join('\n'));
const views = fc.record({
	factor: fc.constantFrom(0.5, 1, 2, 3),
	display: fc.constantFrom(
		'written' as const,
		'metric' as const,
		'imperial' as const,
	),
});

const kindOf = (node: Input | Step): Step | null =>
	'kind' in node ? (node.kind === 'step' ? node.step : null) : node;

function ingredientCount(root: Step | null): number {
	if (!root) return 0;
	return root.inputs.reduce((sum, input) => {
		const step = kindOf(input);
		return (
			sum +
			(step
				? ingredientCount(step)
				: input.kind === 'ing'
					? 1
					: 0)
		);
	}, 0);
}

function htmlPlacement(
	html: string,
): { row: number; col: number; rows: number; cols: number }[] {
	const taken = new Set<string>();
	const out: { row: number; col: number; rows: number; cols: number }[] =
		[];
	const rows = [
		...html.matchAll(/<tr( class="[^"]*")?>(.*?)<\/tr>/g),
	].filter((m) => !m[1]);
	rows.forEach((m, row) => {
		let col = 0;
		for (const td of m[2]!.matchAll(/<td([^>]*)>/g)) {
			const rowspan = Number(
				/rowspan="(\d+)"/.exec(td[1]!)?.[1] ?? 1,
			);
			const colspan = Number(
				/colspan="(\d+)"/.exec(td[1]!)?.[1] ?? 1,
			);
			while (taken.has(`${row},${col}`)) col++;
			for (let r = row; r < row + rowspan; r++)
				for (let c = col; c < col + colspan; c++)
					taken.add(`${r},${c}`);
			out.push({ row, col, rows: rowspan, cols: colspan });
			col += colspan;
		}
	});
	return out;
}

type Doc = { v: number };
type Op =
	| { op: 'update'; v: number }
	| { op: 'same' | 'undo' | 'redo' | 'begin' | 'commit' | 'rollback' }
	| { op: 'transient'; v: number };
const historyOp: fc.Arbitrary<Op> = fc.oneof(
	fc
		.integer({ min: 0, max: 9 })
		.map((v) => ({ op: 'update' as const, v })),
	fc
		.integer({ min: 0, max: 9 })
		.map((v) => ({ op: 'transient' as const, v })),
	fc.constantFrom<Op>(
		{ op: 'same' },
		{ op: 'undo' },
		{ op: 'redo' },
		{ op: 'begin' },
		{ op: 'commit' },
		{ op: 'rollback' },
	),
);

module('Property | inv gaps calc', function (hooks) {
	hooks.before(async function () {
		await loadMathjs();
	});

	test('zigzag numbers every module of every n x n code once, 0 to n*n - 1', function (assert) {
		const bad: number[] = [];
		for (let n = 0; n <= 181; n++) {
			const table = zigzag(n);
			const seen = new Uint8Array(n * n);
			for (const index of table)
				seen[index] = (seen[index] ?? 0) + 1;
			if (
				n <= 1
					? table.length !== 0
					: !seen.every((count) => count === 1)
			)
				bad.push(n);
		}
		assert.deepEqual(bad, [], 'n 0..181');
	});

	test('order puts every module of every QR size, sweep and clamp in [0, 1], zigzag hitting both ends', function (assert) {
		const sweeps: Sweep[] = ['zigzag', 'columns', 'rings'];
		for (let v = 1; v <= 40; v += 13) {
			const n = v * 4 + 17;
			for (const sweep of sweeps) {
				const sheet = {
					modules: Array.from({ length: n }, () =>
						new Array<boolean>(n).fill(
							false,
						),
					),
					margin: {
						top: 0,
						left: 0,
						bottom: 0,
						right: 0,
					},
					ink: '#000',
					sweep,
					anchor: 'none',
				} satisfies CodeSheet;
				let low = Infinity;
				let high = -Infinity;
				for (let r = -2; r < n + 2; r++)
					for (let c = -2; c < n + 2; c++) {
						const t = order(sheet, r, c);
						low = Math.min(low, t);
						high = Math.max(high, t);
					}
				assert.strictEqual(
					low,
					0,
					`${sweep} ${n}: ${low}..${high}`,
				);
				assert.strictEqual(
					high,
					1,
					`${sweep} ${n}: ${low}..${high}`,
				);
			}
		}
	});

	test('place fits the sheet and its quiet zone overhang inside the area, whole device pixels a module from 2 px', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 60 }),
				fc.integer({ min: 0, max: 12 }),
				fc.integer({ min: 0, max: 12 }),
				fc.integer({ min: 0, max: 12 }),
				fc.record({
					x: fc.integer({ min: -50, max: 50 }),
					y: fc.integer({ min: -50, max: 50 }),
					width: fc.integer({
						min: 1,
						max: 2000,
					}),
					height: fc.integer({
						min: 1,
						max: 2000,
					}),
				}),
				fc.constantFrom(1, 2, 3),
				(n, margin, zone, footer, area, scale) => {
					const sheet: CodeSheet = {
						modules: Array.from(
							{ length: n },
							() =>
								new Array<boolean>(
									n,
								).fill(true),
						),
						margin: {
							top: margin,
							left: margin,
							bottom: margin,
							right: margin,
						},
						footer,
						quietZone: zone,
						ink: '#000',
						sweep: 'columns',
						anchor: 'leading',
					};
					const placed = place(
						sheet,
						area,
						scale,
					)!;
					const over = overhang(sheet);
					const { pitch } = placed;
					const size = sizeOf(sheet);
					const eps = 1 / scale + 1e-9;
					const whole =
						pitch * scale < 2 ||
						Number.isInteger(
							Math.round(
								pitch *
									scale *
									1e9,
							) / 1e9,
						);
					return (
						whole &&
						Math.abs(
							placed.sheet.width -
								size.width *
									pitch,
						) < 1e-9 &&
						placed.sheet.x -
							over.left * pitch >=
							area.x - eps &&
						placed.sheet.y -
							over.top * pitch >=
							area.y - eps &&
						placed.sheet.x +
							placed.sheet.width +
							over.right * pitch <=
							area.x +
								area.width +
								eps &&
						placed.sheet.y +
							placed.sheet.height +
							over.bottom * pitch <=
							area.y +
								area.height +
								eps
					);
				},
			),
		);
	});

	test('a sweep starts from what was on screen and, once settled, shows exactly the new modules', function (assert) {
		const grid = (rows: number, columns: number) =>
			fc.array(
				fc.array(fc.boolean(), {
					minLength: columns,
					maxLength: columns,
				}),
				{
					minLength: rows,
					maxLength: rows,
				},
			);
		const sheetOf = (
			modules: boolean[][],
			sweep: Sweep,
			anchor: CodeSheet['anchor'],
		): CodeSheet => ({
			modules,
			margin: { top: 1, left: 1, bottom: 1, right: 1 },
			ink: '#000',
			sweep,
			anchor,
		});
		const sizes = fc.tuple(
			fc.integer({ min: 1, max: 7 }),
			fc.integer({ min: 1, max: 7 }),
		);
		holds(
			assert,
			fc.property(
				sizes.chain(([r, c]) => grid(r, c)),
				sizes.chain(([r, c]) => grid(r, c)),
				sizes.chain(([r, c]) => grid(r, c)),
				fc.constantFrom<Sweep>(
					'zigzag',
					'columns',
					'rings',
				),
				fc.constantFrom<CodeSheet['anchor']>(
					'none',
					'leading',
					'centre',
				),
				fc.double({ min: 0, max: 1, noNaN: true }),
				(a, b, c, sweep, anchor, mid) => {
					const motion = new SheetMotion();
					const placer = () => ({
						sheet: {
							x: 0,
							y: 0,
							width: 10,
							height: 10,
						},
						origin: { x: 1, y: 1 },
						pitch: 1,
					});
					motion.reset(sheetOf(a, sweep, anchor));
					motion.sweep(
						sheetOf(b, sweep, anchor),
						placer,
						10,
					);
					const now = 10 + mid * duration;
					const before = motion.target!;
					const shares = Array.from(
						{
							length:
								before.rows *
								before.columns,
						},
						(_, i) => {
							const row =
								before.top +
								Math.floor(
									i /
										before.columns,
								);
							const column =
								before.left +
								(i %
									before.columns);
							return [
								row,
								column,
								before,
							] as const;
						},
					);
					motion.sweep(
						sheetOf(c, sweep, anchor),
						placer,
						now,
					);
					const after = motion.target!;
					if (
						anchor !== 'none' ||
						(c.length === b.length &&
							c[0]!.length ===
								b[0]!.length)
					) {
						for (const [
							row,
							column,
							layer,
						] of shares) {
							const i =
								(row -
									layer.top) *
									layer.columns +
								(column -
									layer.left);
							const shift =
								anchor ===
								'centre'
									? [
											Math.trunc(
												(c.length -
													b.length) /
													2,
											),
											Math.trunc(
												(c[0]!
													.length -
													b[0]!
														.length) /
													2,
											),
										]
									: [
											0,
											0,
										];
							const j =
								(row +
									shift[0]! -
									after.top) *
									after.columns +
								(column +
									shift[1]! -
									after.left);
							const was = shareAt(
								layer,
								i,
								now,
							);
							if (
								Math.abs(
									after
										.from[
										j
									]! -
										was,
								) > 1e-6
							)
								return false;
						}
					}
					const end = now + duration;
					return after.from.every((_, i) => {
						const row =
							after.top +
							Math.floor(
								i /
									after.columns,
							);
						const column =
							after.left +
							(i % after.columns);
						const target =
							c[row]?.[column] ===
							true
								? 1
								: 0;
						return (
							Math.abs(
								shareAt(
									after,
									i,
									end,
								) - target,
							) < 1e-6
						);
					});
				},
			),
			200,
		);
	});

	test('qr byte mode carries the UTF-8 bytes iOS writes: é is C3 A9', function (assert) {
		const utf8 = new TextEncoder();
		holds(
			assert,
			fc.property(
				fc
					.string({
						unit: 'binary',
						minLength: 1,
						maxLength: 12,
					})
					.filter((text) =>
						/[\u0080-\uffff]/.test(text),
					),
				(text) => {
					const raw = qrcode(0, 'L');
					raw.addData(
						String.fromCharCode(
							...utf8.encode(text),
						),
						'Byte',
					);
					raw.make();
					const matrix = qrMatrix(text, 'L')!;
					return (
						matrix.length ===
							raw.getModuleCount() &&
						matrix.every((row, r) =>
							row.every(
								(dark, c) =>
									dark ===
									raw.isDark(
										r,
										c,
									),
							),
						)
					);
				},
			),
			200,
		);
	});

	test('an all-day event ends the day after its last day; text fields escape back to themselves', function (assert) {
		const field = fc.string({
			unit: fc.constantFrom(
				'a',
				';',
				',',
				'\\',
				'\n',
				' ',
				'é',
			),
			maxLength: 10,
		});
		holds(
			assert,
			fc.property(
				fc.date({
					min: new Date('1990-01-01'),
					max: new Date('2090-12-31'),
					noInvalidDate: true,
				}),
				fc.integer({ min: 0, max: 400 }),
				field.filter((t) => t.trim() !== ''),
				field,
				field,
				(start, days, title, location, notes) => {
					const day = (d: Date) =>
						d.toISOString().slice(0, 10);
					const end = new Date(
						start.getTime() +
							days * 86_400_000,
					);
					const data: EventData = {
						title,
						location,
						notes,
						allDay: true,
						start: day(start),
						end: day(end),
					};
					const lines =
						eventString(data).split('\n');
					const value = (key: string) =>
						lines
							.find((l) =>
								l.startsWith(
									key,
								),
							)
							?.slice(key.length);
					const unescape = (
						s: string | undefined,
					) =>
						s?.replace(
							/\\(n|.)/g,
							(_, c: string) =>
								c === 'n'
									? '\n'
									: c,
						);
					const next = new Date(
						end.getTime() + 86_400_000,
					);
					return (
						value('DTSTART;VALUE=DATE:') ===
							day(start).replaceAll(
								'-',
								'',
							) &&
						value('DTEND;VALUE=DATE:') ===
							day(next).replaceAll(
								'-',
								'',
							) &&
						unescape(value('SUMMARY:')) ===
							title &&
						(location
							? unescape(
									value(
										'LOCATION:',
									),
								) === location
							: value('LOCATION:') ===
								undefined) &&
						(notes
							? unescape(
									value(
										'DESCRIPTION:',
									),
								) === notes
							: value(
									'DESCRIPTION:',
								) === undefined)
					);
				},
			),
		);
	});

	test('check digits: the auto-filled EAN-13 and UPC-A number validates, and every single wrong digit is caught', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(
					'ean13' as const,
					'upca' as const,
				),
				fc.array(fc.integer({ min: 0, max: 9 }), {
					minLength: 12,
					maxLength: 12,
				}),
				fc.nat(),
				fc.integer({ min: 1, max: 9 }),
				(type, digits, at, by) => {
					const ean = type === 'ean13';
					const body = digits
						.join('')
						.slice(ean ? 0 : 1);
					const full =
						body +
						String(
							mod10CheckDigit(
								body,
								ean ? 1 : 3,
								ean ? 3 : 1,
							),
						);
					const validate =
						BARCODE_TYPES[type].validate!;
					const i = at % full.length;
					const wrong =
						full.slice(0, i) +
						String(
							(Number(full[i]) + by) %
								10,
						) +
						full.slice(i + 1);
					return (
						validate(full) === null &&
						validate(wrong) !== null
					);
				},
			),
			1000,
		);
	});

	test('filterContent leaves content its type accepts, is idempotent, and isContentCompatible says so', function (assert) {
		holds(
			assert,
			fc.property(
				fc.string({ maxLength: 16 }),
				fc.constantFrom(
					...TYPE_LIST.map(([type]) => type),
				),
				(content, type) => {
					const kept = filterContent(
						content,
						type,
					);
					return (
						isContentCompatible(
							kept,
							type,
						) &&
						filterContent(kept, type) ===
							kept &&
						(!isContentCompatible(
							content,
							type,
						) ||
							kept === content)
					);
				},
			),
			1000,
		);
	});

	test('printfG at 17 figures reads back to the same double; at 10 and 6 within half a unit of the last figure', function (assert) {
		holds(
			assert,
			fc.property(double, (v) => {
				const exact = Number(printfG(v, 17)) === v;
				const near = (p: number) => {
					const back = Number(printfG(v, p));
					return v === 0
						? back === 0
						: Math.abs(back - v) <=
								Math.abs(v) *
									5 *
									10 **
										-p *
									(1 +
										1e-12);
				};
				return exact && near(10) && near(6);
			}),
			2000,
		);
	});

	test('a carried answer swapped for its exact value evaluates to exactly that double', function (assert) {
		holds(
			assert,
			fc.property(
				double,
				fc.constantFrom('deg' as const, 'rad' as const),
				(v, mode) => {
					const shown = formatNumber(v);
					const exact = withExact(shown, [
						{
							at: 0,
							text: shown,
							value: v,
						},
					]);
					const value = calculate(
						math,
						exact,
						mode,
					);
					return (
						Object.is(value, v) ||
						(v === 0 && value === 0)
					);
				},
			),
			300,
		);
	});

	test('the written result reads back: parts of formatNumber recombine to the value within the figures shown', function (assert) {
		holds(
			assert,
			fc.property(double, (v) => {
				const text = formatNumber(v);
				const { mantissa, exponent } = parts(text);
				const back = Number(
					`${mantissa.replaceAll('−', '-')}${exponent ? `e${exponent.replace('−', '-')}` : ''}`,
				);
				const figures =
					Math.abs(v) >= 1e15 ||
					(v !== 0 && Math.abs(v) < 1e-10)
						? 6
						: 10;
				return v === 0
					? back === 0
					: Math.abs(back - v) <=
							Math.abs(v) *
								5 *
								10 ** -figures *
								(1 + 1e-12);
			}),
			1000,
		);
	});

	const keypad = [...keyIds].filter(
		(k) => !['C', '⌫', '=', 'Const', 'Ans', '±'].includes(k),
	);
	const keySequence = fc.array(fc.constantFrom(...keypad, '±', '⌫'), {
		maxLength: 14,
	});
	const typedOut = (sequence: string[]) => {
		let expression = '';
		for (const key of sequence)
			if (key === '±')
				expression =
					toggledSign(expression) ?? expression;
			else if (key === '⌫')
				expression = [...expression]
					.slice(0, -1)
					.join('');
			else
				expression = join(
					expression,
					keyText(key),
					kind(key),
				);
		return expression;
	};

	test('any key sequence leaves an expression the display can print and the evaluator answers without throwing', function (assert) {
		holds(
			assert,
			fc.property(
				keySequence,
				fc.constantFrom('deg' as const, 'rad' as const),
				(sequence, mode) => {
					const expression = typedOut(sequence);
					const closed =
						expression +
						')'.repeat(
							openParens(expression),
						);
					const value = calculate(
						math,
						closed,
						mode,
					);
					const shown = pieces(expression)
						.map((p) => p.text)
						.join('');
					return (
						openParens(closed) === 0 &&
						(value === undefined ||
							typeof value ===
								'number' ||
							typeof value ===
								'string') &&
						(expression === '' ||
							shown.length > 0)
					);
				},
			),
			500,
		);
	});

	test('toggling the sign twice gives an expression worth what it was', function (assert) {
		holds(
			assert,
			fc.property(keySequence, (sequence) => {
				const expression = typedOut(sequence);
				const once = toggledSign(expression);
				if (once === undefined) return true;
				const twice = toggledSign(once)!;
				const close = (e: string) =>
					calculate(
						math,
						e + ')'.repeat(openParens(e)),
						'deg',
					);
				const a = close(expression);
				const b = close(twice);
				return (
					Object.is(a, b) ||
					(typeof a === 'number' && a === b)
				);
			}),
			500,
		);
	});

	test('every keypad key sits in exactly one cell of a full grid, both arrangements', function (assert) {
		for (const wide of [false, true]) {
			const placed = arrangement(wide);
			const [rows, columns] = wide ? [5, 9] : [9, 5];
			const cells = new Map<string, string>();
			for (const p of placed)
				for (let r = p.row; r < p.row + p.rows; r++)
					for (
						let c = p.column;
						c < p.column + p.columns;
						c++
					) {
						assert.notOk(
							cells.has(`${r},${c}`),
							`overlap at ${r},${c}`,
						);
						cells.set(`${r},${c}`, p.key);
					}
			assert.strictEqual(
				cells.size,
				rows * columns,
				`${wide ? 'wide' : 'narrow'} fills ${rows} x ${columns}`,
			);
			assert.deepEqual(
				new Set(placed.map((p) => p.key)),
				keyIds,
				'every key once',
			);
			assert.strictEqual(
				placed.length,
				keyIds.size,
				'no key twice',
			);
		}
	});

	test('a typed character answers a keypad key or nothing, over every UTF-16 code unit', function (assert) {
		const bad: string[] = [];
		let count = 0;
		for (let u = 0; u < 0x10000; u++) {
			const key = typed(String.fromCharCode(u));
			if (key !== undefined && !keyIds.has(key))
				bad.push(`${u} -> ${key}`);
			if (key !== undefined) count++;
		}
		assert.deepEqual(bad, []);
		for (const name of ['Enter', 'Backspace', 'Escape'])
			assert.ok(keyIds.has(typed(name)!), name);
		assert.strictEqual(count, 24, 'characters with a key');
	});

	test('groupBreaks puts a gap after every third digit from the end, from five digits, either sign', function (assert) {
		for (let digits = 0; digits <= 22; digits++)
			for (const sign of ['', '−'])
				for (const tail of ['', '.5', '.123456'])
					for (const lead of ['1', '9']) {
						const mantissa =
							sign +
							(digits
								? lead.padEnd(
										digits,
										'0',
									)
								: '') +
							tail;
						const breaks =
							groupBreaks(mantissa);
						const expected =
							digits < 5
								? []
								: Array.from(
										{
											length:
												digits -
												1,
										},
										(
											_,
											i,
										) =>
											i,
									)
										.filter(
											(
												i,
											) =>
												(digits -
													1 -
													i) %
													3 ===
												0,
										)
										.map(
											(
												i,
											) =>
												i +
												sign.length,
										);
						assert.deepEqual(
							breaks,
							expected,
							mantissa,
						);
					}
	});

	test('stepStep walks the 1-2-5 ladder from the least step to the greatest and back, every rung', function (assert) {
		const ladder: number[] = [];
		for (let k = -4; k <= 4; k++)
			for (const d of [1, 2, 5])
				ladder.push(Number(`${d}e${k}`));
		const up = [steps.min];
		while (up.length < 40 && up.at(-1)! < steps.max)
			up.push(stepStep(up.at(-1)!, 1));
		assert.deepEqual(
			up,
			ladder.filter((s) => s <= steps.max),
			'up',
		);
		const down = [steps.max];
		while (down.length < 40 && down.at(-1)! > steps.min)
			down.push(stepStep(down.at(-1)!, -1));
		assert.deepEqual(down, [...up].reverse(), 'down');
		assert.strictEqual(
			stepStep(steps.max, 1),
			steps.max,
			'top clamps',
		);
		assert.strictEqual(
			stepStep(steps.min, -1),
			steps.min,
			'bottom clamps',
		);
	});

	test('tickLabel prints the exact decimal of count x step, every ladder step, counts -1000..1000', function (assert) {
		let s = steps.min;
		let checked = 0;
		const bad: string[] = [];
		for (;;) {
			const [d, k] = s
				.toExponential()
				.split('e')
				.map(Number) as [number, number];
			for (let count = -1000; count <= 1000; count++) {
				const n = BigInt(count * d);
				const neg = n < 0n;
				const abs = (neg ? -n : n).toString();
				let exact: string;
				if (n === 0n) exact = '0';
				else if (k >= 0) exact = abs + '0'.repeat(k);
				else {
					const padded = abs.padStart(
						-k + 1,
						'0',
					);
					exact =
						`${padded.slice(0, padded.length + k)}.${padded.slice(padded.length + k)}`.replace(
							/\.?0+$/,
							'',
						);
				}
				if (neg && exact !== '0') exact = `−${exact}`;
				if (tickLabel(count, s) !== exact)
					bad.push(
						`${count} x ${s}: ${tickLabel(count, s)} != ${exact}`,
					);
				checked++;
			}
			if (s >= steps.max) break;
			s = stepStep(s, 1);
		}
		assert.deepEqual(bad, []);
		assert.strictEqual(checked, 25 * 2001);
	});

	test('stepTrace from a grid point lands on the next one either way, every ladder step, counts -1000..1000', function (assert) {
		let s = steps.min;
		let checked = 0;
		const bad: string[] = [];
		for (;;) {
			for (let count = -1000; count <= 1000; count++) {
				const x = count * s;
				const up = stepTrace(x, s, 1);
				const down = stepTrace(x, s, -1);
				if (
					!up.onGrid ||
					Math.round(up.x / s) !== count + 1 ||
					Math.round(down.x / s) !== count - 1 ||
					stepTrace(up.x, s, -1).x !==
						Math.round(count) * s
				)
					bad.push(
						`${count} x ${s}: ${up.x}, ${down.x}`,
					);
				checked++;
			}
			if (s >= steps.max) break;
			s = stepStep(s, 1);
		}
		assert.deepEqual(bad, []);
		assert.strictEqual(checked, 25 * 2001);
	});

	test('niceCeil is a 1-2-5 value at least v, niceFloor one at most v, within a few ulps', function (assert) {
		holds(
			assert,
			fc.property(
				fc.double({
					min: 1e-12,
					max: 1e12,
					noNaN: true,
				}),
				(v) => {
					const ceil = niceCeil(v);
					const floor = niceFloor(v);
					const nice = (x: number) =>
						/^[125]e/.test(
							x.toExponential(0),
						) &&
						Math.abs(
							Number(
								x.toExponential(
									0,
								),
							) - x,
						) <=
							Math.abs(x) * 1e-15;
					return (
						nice(ceil) &&
						nice(floor) &&
						ceil >= v * (1 - 1e-9) &&
						floor <= v * (1 + 1e-9) &&
						ceil <= v * 2.5 * (1 + 1e-9) &&
						floor >= v / 2.5 / (1 + 1e-9)
					);
				},
			),
			1000,
		);
	});

	test('zoomed keeps the zoom point where it was and clamps both spans; blend runs from one plane to the other', function (assert) {
		const plane = fc
			.tuple(
				fc.double({ min: -1e3, max: 1e3, noNaN: true }),
				fc.double({ min: -1e3, max: 1e3, noNaN: true }),
				fc.double({ min: 1e-3, max: 1e5, noNaN: true }),
				fc.double({ min: 1e-3, max: 1e5, noNaN: true }),
			)
			.map(([x, y, w, h]): Plane => ({
				xMin: x,
				xMax: x + w,
				yMin: y,
				yMax: y + h,
			}));
		holds(
			assert,
			fc.property(
				plane,
				plane,
				fc.double({ min: 1e-3, max: 1e3, noNaN: true }),
				fc.double({ min: 0, max: 1, noNaN: true }),
				fc.double({ min: 0, max: 1, noNaN: true }),
				(p, q, factor, u, w) => {
					const x = p.xMin + u * spanX(p);
					const y = p.yMin + w * spanY(p);
					const z = zoomed(p, factor, x, y);
					const close = (
						a: number,
						b: number,
						scale: number,
					) => Math.abs(a - b) <= scale * 1e-9;
					const at0 = blend(p, q, 0);
					const at1 = blend(p, q, 1);
					const keys = [
						'xMin',
						'xMax',
						'yMin',
						'yMax',
					] as const;
					return (
						close(
							(x - z.xMin) / spanX(z),
							u,
							1,
						) &&
						close(
							(y - z.yMin) / spanY(z),
							w,
							1,
						) &&
						spanX(z) >=
							spans.min *
								(1 - 1e-9) &&
						spanY(z) <=
							Math.max(
								spans.max,
								spanY(p),
							) *
								(1 + 1e-9) &&
						keys.every((k) =>
							close(
								at0[k],
								p[k],
								1e3 +
									spanX(
										p,
									) +
									spanY(
										p,
									),
							),
						) &&
						keys.every((k) =>
							close(
								at1[k],
								q[k],
								1e3 +
									spanX(
										q,
									) +
									spanY(
										q,
									) +
									spanX(
										p,
									) +
									spanY(
										p,
									),
							),
						)
					);
				},
			),
		);
	});

	test('spread keeps the order of the wishes, at least the gap apart, none past high when they fit', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(fc.integer({ min: -100, max: 400 }), {
					maxLength: 8,
				}),
				fc.integer({ min: 1, max: 30 }),
				fc.integer({ min: 0, max: 400 }),
				(wishes, gap, high) => {
					const out = spread(wishes, gap, high);
					const order = wishes
						.map((_, i) => i)
						.sort(
							(a, b) =>
								wishes[a]! -
								wishes[b]!,
						);
					const sorted = order.map(
						(i) => out[i]!,
					);
					return (
						out.length === wishes.length &&
						sorted.every(
							(v, i) =>
								i === 0 ||
								v -
									sorted[
										i -
											1
									]! >=
									gap,
						) &&
						(wishes.length === 0 ||
							Math.max(...out) <=
								Math.max(
									high,
									Math.max(
										...wishes,
									),
								)) &&
						(Math.max(
							...wishes,
							-Infinity,
						) <= high
							? true
							: Math.max(...out) ===
								high)
					);
				},
			),
			1000,
		);
	});

	test('runs: each run has two points or more, left to right, inside the clamp', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(
					'tan(x)',
					'1/x',
					'sqrt(x)',
					'log(x)',
					'x^3 - x',
					'floor(x)',
				),
				fc.integer({ min: 1, max: 400 }),
				(source, samples) => {
					const f = (x: number) =>
						Number(
							math.evaluate(source, {
								x,
							}),
						);
					const out = runs(
						samples,
						0,
						400,
						20,
						(px) => px / 20 - 10,
						(y) => 200 - y * 20,
						[-10, 410],
						f,
					);
					return out.every(
						(run) =>
							run.length > 1 &&
							run.every(
								(p, i) =>
									(i ===
										0 ||
										p.x >
											run[
												i -
													1
											]!
												.x) &&
									p.y >=
										-10 &&
									p.y <=
										410,
							),
					);
				},
			),
			200,
		);
	});

	test('graph number reads any finite double back exactly, with a real minus or a decimal comma too', function (assert) {
		holds(
			assert,
			fc.property(double, (v) => {
				const text = String(v);
				return (
					graphNumber(text) === v &&
					graphNumber(text.replace('-', '−')) ===
						v &&
					(!/^-?\d+\.\d+$/.test(text) ||
						graphNumber(
							text.replace('.', ','),
						) === v)
				);
			}),
			1000,
		);
	});

	test('graph format reads back within its four decimals or four figures', function (assert) {
		holds(
			assert,
			fc.property(
				fc.double({
					min: -1.79e308,
					max: 1.79e308,
					noNaN: true,
				}),
				(v) => {
					const text = graphFormat(v).replaceAll(
						'−',
						'-',
					);
					const back = Number(text);
					const size = Math.abs(v);
					if (
						size !== 0 &&
						(size < 1e-4 || size >= 1e9)
					)
						return (
							Math.abs(back - v) <=
							size * 5e-4 * (1 + 1e-9)
						);
					return (
						Math.abs(back - v) <=
						5e-5 + size * 1e-15
					);
				},
			),
			1000,
		);
	});

	test('curveName is distinct for every curve 0..9999; nextColour takes the first free colour, every used set', function (assert) {
		const names = new Set(
			Array.from({ length: 10_000 }, (_, i) => curveName(i)),
		);
		assert.strictEqual(names.size, 10_000);
		const bad: string[] = [];
		for (let mask = 0; mask < 1 << palette.length; mask++) {
			const used = palette
				.map((_, i) => i)
				.filter((i) => mask & (1 << i));
			const free = palette.findIndex(
				(_, i) => !used.includes(i),
			);
			const colour = nextColour(used);
			if (
				free >= 0
					? colour !== free
					: colour !==
						used.length % palette.length
			)
				bad.push(`${used.join(',')} -> ${colour}`);
		}
		assert.deepEqual(bad, [], `${1 << palette.length} used sets`);
	});

	test('solve finds the integer roots of an expanded product, each distinct one once', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(fc.integer({ min: -9, max: 9 }), {
					minLength: 1,
					maxLength: 3,
				}),
				fc.boolean(),
				(roots, equation) => {
					const product = roots
						.map((r) => `(x - (${r}))`)
						.join('*');
					const polynomial = math
						.rationalize(product)
						.toString();
					const text = equation
						? `${polynomial} = 0`
						: polynomial;
					const found = solveRoots(math, text)
						.map(Number)
						.sort((a, b) => a - b);
					const expected = [
						...new Set(roots),
					].sort((a, b) => a - b);
					return (
						found.length ===
							expected.length &&
						found.every(
							(r, i) =>
								Math.abs(
									r -
										expected[
											i
										]!,
								) < 1e-6,
						)
					);
				},
			),
			100,
		);
	});

	test('equationToPolynomial is zero exactly where the two sides agree; solutionName subscripts every index', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: -20, max: 20 }),
				fc.integer({ min: -20, max: 20 }),
				fc.integer({ min: -5, max: 5 }),
				(a, b, x) => {
					const value = math.evaluate(
						equationToPolynomial(
							`${a}*x = ${b}`,
						),
						{ x },
					) as number;
					return value === a * x - b;
				},
			),
		);
		const subscripts = new Set<string>();
		for (let i = 0; i < 1000; i++)
			subscripts.add(solutionName('x', i, 1000));
		assert.strictEqual(subscripts.size, 1000, 'distinct names');
		assert.strictEqual(solutionName('x', 0, 1), 'x');
	});

	test('recipe: a CRLF document highlights and parses as its LF form; every highlighted line joins back to the line', function (assert) {
		holds(
			assert,
			fc.property(recipeText, (lf) => {
				const crlf = lf.replaceAll('\n', '\r\n');
				const strip = (lines: Run[][]) =>
					lines.map((runs) =>
						runs
							.map((r) => [
								r.kind,
								r.text.replace(
									/\r$/,
									'',
								),
							])
							.filter(([, t]) => t),
					);
				const joins = (text: string) =>
					syntaxLines(text).every(
						(runs, i) =>
							runs
								.map(
									(r) =>
										r.text,
								)
								.join('') ===
							text.split('\n')[i],
					);
				return (
					joins(lf) &&
					joins(crlf) &&
					JSON.stringify(
						strip(syntaxLines(crlf)),
					) ===
						JSON.stringify(
							strip(syntaxLines(lf)),
						) &&
					JSON.stringify(parse(crlf)) ===
						JSON.stringify(parse(lf))
				);
			}),
			500,
		);
	});

	test('recipe layout: the cells tile the grid once over, one cell per ingredient, and the HTML table puts each where the grid has it', function (assert) {
		holds(
			assert,
			fc.property(recipeText, views, (text, view) => {
				const recipe = parse(text);
				const rendered: Rendered = render(recipe, view);
				const { cells, rows, cols } = rendered.grid;
				const seen = new Map<string, number>();
				for (const cell of cells) {
					if (
						cell.row < 0 ||
						cell.col < 0 ||
						cell.rows < 1 ||
						cell.cols < 1 ||
						cell.row + cell.rows > rows ||
						cell.col + cell.cols > cols
					)
						return false;
					for (
						let r = cell.row;
						r < cell.row + cell.rows;
						r++
					)
						for (
							let c = cell.col;
							c <
							cell.col + cell.cols;
							c++
						)
							seen.set(
								`${r},${c}`,
								(seen.get(
									`${r},${c}`,
								) ?? 0) + 1,
							);
				}
				if (
					seen.size !== rows * cols ||
					[...seen.values()].some((n) => n !== 1)
				)
					return false;
				if (
					cells.filter((c) => c.kind === 'ing')
						.length !==
					ingredientCount(recipe.root)
				)
					return false;
				const expected = [...cells]
					.sort(
						(a, b) =>
							a.row - b.row ||
							a.col - b.col,
					)
					.map(
						({
							row,
							col,
							rows: r,
							cols: c,
						}) => ({
							row,
							col,
							rows: r,
							cols: c,
						}),
					);
				const html = toHtml(rendered);
				const tableRows = toText(rendered)
					.split('\n')
					.slice(-rows);
				return (
					JSON.stringify(htmlPlacement(html)) ===
						JSON.stringify(expected) &&
					!/<(?!\/?(table|caption|tr|td|span|br)\b)/.test(
						html,
					) &&
					(rows === 0 ||
						tableRows.length === rows)
				);
			}),
			500,
		);
	});

	test('recipe scaleIngredient at 1 is idempotent on any display', function (assert) {
		const amount = fc.oneof(
			fc.integer({ min: 0, max: 300 }).map(String),
			fc.constantFrom(
				'½',
				'1½',
				'2 ¼',
				'1/3',
				'3/4',
				'1 1/2',
				'0.5',
				'1,5',
				'2.25',
				'⅔',
			),
		);
		const term = fc
			.tuple(
				amount,
				fc.constantFrom(
					'',
					' g',
					' kg',
					' cups',
					' tsp',
					' Tbsp',
					' T',
					' ml',
					' l',
					' oz',
					' lb',
					' fl oz',
					' in',
					' cm',
					' mm',
					' quarts',
					' dl',
				),
				fc.constantFrom('', ' flour', ' eggs'),
			)
			.map(([a, u, r]) => `${a}${u}${r}`);
		holds(
			assert,
			fc.property(
				term,
				fc.constantFrom(
					'written' as const,
					'metric' as const,
					'imperial' as const,
				),
				(t, display) => {
					const once = scaleIngredient(
						t,
						1,
						display,
					);
					return (
						scaleIngredient(
							once,
							1,
							display,
						) === once
					);
				},
			),
			1000,
		);
	});

	test.todo(
		'recipe formatAmount: its text formats back to itself (42.52 prints 42.5, which prints 42½)',
		function (assert) {
			holds(
				assert,
				fc.property(
					fc.integer({ min: 1, max: 1_000_000 }),
					(k) => {
						const text = formatAmount(
							k / 10_000,
						);
						return (
							formatAmount(
								parseNumber(
									text,
								),
							) === text
						);
					},
				),
				2000,
			);
		},
	);

	test.todo(
		'recipe ranges: a converted range rounds its low end like its high end (1,5-2.25 oz shows 42.5–64 g, rescaled 42½–64 g)',
		function (assert) {
			assert.strictEqual(
				scaleIngredient(
					scaleIngredient(
						'1,5-2.25 oz',
						1,
						'metric',
					),
					1,
					'metric',
				),
				scaleIngredient('1,5-2.25 oz', 1, 'metric'),
			);
		},
	);

	test('history: undo then redo, and redo then undo, restore the state and both stacks; a rolled back gesture leaves nothing', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(historyOp, { maxLength: 60 }),
				(ops) => {
					const store = createHistoryStore<Doc>();
					store.setDoc({ v: -1 });
					for (const step of ops) {
						const before =
							store.getSnapshot();
						const flags = [
							store.canUndo(),
							store.canRedo(),
						];
						switch (step.op) {
							case 'update':
								store.update(
									() => ({
										v: step.v,
									}),
								);
								break;
							case 'same':
								store.update(
									(d) =>
										d,
								);
								if (
									store.getSnapshot() !==
										before ||
									store.canUndo() !==
										flags[0] ||
									store.canRedo() !==
										flags[1]
								)
									return false;
								break;
							case 'undo':
							case 'redo': {
								const [
									go,
									back,
								] =
									step.op ===
									'undo'
										? ([
												'undo',
												'redo',
											] as const)
										: ([
												'redo',
												'undo',
											] as const);
								const can =
									step.op ===
									'undo'
										? store.canUndo()
										: store.canRedo();
								store[go]();
								if (
									!can ||
									store.isGestureActive()
								) {
									if (
										store.getSnapshot() !==
										before
									)
										return false;
									break;
								}
								const moved =
									store.getSnapshot();
								store[back]();
								if (
									store.getSnapshot() !==
										before ||
									store.canUndo() !==
										flags[0] ||
									store.canRedo() !==
										flags[1]
								)
									return false;
								store[go]();
								if (
									store.getSnapshot() !==
									moved
								)
									return false;
								break;
							}
							case 'begin':
								if (
									store.isGestureActive()
								)
									break;
								store.beginTransient();
								break;
							case 'transient':
								store.updateTransient(
									() => ({
										v: step.v,
									}),
								);
								break;
							case 'commit': {
								const gesture =
									store.isGestureActive();
								store.commitTransient();
								if (
									gesture &&
									store.getSnapshot() !==
										before
								)
									return false;
								break;
							}
							case 'rollback':
								store.rollbackTransient();
								break;
						}
						if (
							!store
								.states()
								.includes(
									store.getSnapshot()!,
								)
						)
							return false;
					}
					store.rollbackTransient();
					let undos = 0;
					while (
						store.canUndo() &&
						undos <= 200
					) {
						store.undo();
						undos++;
					}
					return undos <= 100 && !store.canUndo();
				},
			),
			500,
		);
	});

	test('history: a gesture rolled back restores the state it began on; committed, one undo returns to it', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(fc.integer({ min: 0, max: 9 }), {
					maxLength: 6,
				}),
				fc.array(fc.integer({ min: 0, max: 9 }), {
					maxLength: 6,
				}),
				fc.boolean(),
				(setup, drag, commit) => {
					const store = createHistoryStore<Doc>();
					store.setDoc({ v: -1 });
					for (const v of setup)
						store.update(() => ({ v }));
					const base = store.getSnapshot();
					store.beginTransient();
					for (const v of drag)
						store.updateTransient(() => ({
							v,
						}));
					const dragged = store.getSnapshot();
					if (commit) {
						store.commitTransient();
						if (
							store.getSnapshot() !==
							dragged
						)
							return false;
						if (dragged === base)
							return true;
						store.undo();
						return (
							store.getSnapshot() ===
							base
						);
					}
					store.rollbackTransient();
					return (
						store.getSnapshot() === base &&
						!store.isGestureActive()
					);
				},
			),
		);
	});

	test('history: with recording off a changed document leaves no undo state', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(fc.integer({ min: 0, max: 9 }), {
					maxLength: 12,
				}),
				(values) => {
					const store = createHistoryStore<Doc>();
					store.record(false);
					store.setDoc({ v: -1 });
					for (const v of values) {
						store.beginTransient();
						store.updateTransient(() => ({
							v,
						}));
						store.commitTransient();
						store.update(() => ({
							v: v + 10,
						}));
					}
					return (
						!store.canUndo() &&
						!store.canRedo()
					);
				},
			),
		);
	});

	test('shortcutKey gives a letter in lowercase whatever the layout or code', function (assert) {
		const codes = [
			'KeyA',
			'KeyZ',
			'Semicolon',
			'Quote',
			'Comma',
			'Period',
			'BracketLeft',
			'Slash',
			'IntlBackslash',
			'',
		];
		holds(
			assert,
			fc.property(
				fc.oneof(
					fc.integer({ min: 0x41, max: 0x5a }),
					fc.integer({ min: 0x370, max: 0x52f }),
					fc.integer({
						min: 0x10a0,
						max: 0x10ff,
					}),
					fc.integer({
						min: 0xff21,
						max: 0xff3a,
					}),
				),
				fc.constantFrom(...codes),
				fc.boolean(),
				(unit, code, shiftKey) => {
					const key = String.fromCharCode(unit);
					const result = shortcutKey({
						key,
						code,
						shiftKey,
						altKey: false,
						isComposing: false,
						getModifierState: () => false,
					} as unknown as KeyboardEvent);
					return (
						!/^\p{L}$/u.test(result) ||
						result === result.toLowerCase()
					);
				},
			),
			2000,
		);
	});
});
