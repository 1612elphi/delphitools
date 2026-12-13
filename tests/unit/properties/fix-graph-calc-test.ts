import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	createEvaluator,
	loadMathjs,
	plotted,
} from 'delphitools-v2/components/tools/graph-calc/graph';

const allowed = new Set(
	'x pi e sin cos tan sec csc cot asin acos atan asec acsc sinh cosh tanh asinh acosh atanh sqrt cbrt abs exp floor ceil round log10 log nthRoot min max fix'.split(
		' ',
	),
);

const fragment = fc.oneof(
	fc.constantFrom(
		'x',
		'pi',
		'e',
		'2',
		'0.5',
		'+',
		'-',
		'*',
		'/',
		'^',
		'(',
		')',
		',',
		' ',
		'sin',
		'max',
		'min',
		'log',
		'clamp',
		'sign',
		'alert',
		'globalThis',
		'constructor',
		'process',
		'window',
		'Math.E',
		'x.constructor',
		'import',
		'eval',
		'f(x)=x',
		'a=1',
		';',
		'=>',
		'"',
		'`',
		'[',
		']',
		'{',
		'}',
	),
	fc.string({ maxLength: 6 }),
	fc.string({
		unit: fc.constantFrom(...'abcxyzEMPt_$'),
		minLength: 1,
		maxLength: 6,
	}),
);
const typed = fc
	.array(fragment, { minLength: 1, maxLength: 8 })
	.map((parts) => parts.join(''));

const natural = fc.integer({ min: 0, max: 1000 });

module('Property | fix graph-calc', function (hooks) {
	hooks.before(async function () {
		await loadMathjs();
	});

	test('f10831de only the variable, constants and plot functions reach the evaluator', function (assert) {
		holds(
			assert,
			fc.property(typed, (text) => {
				const source = plotted(text);
				if (source === undefined) return true;
				const names =
					source.match(/[A-Za-z_$][\w$]*/g) ?? [];
				if (!names.every((name) => allowed.has(name)))
					return false;
				const value = createEvaluator(source)?.(1);
				return (
					value === undefined ||
					typeof value === 'number'
				);
			}),
			1000,
		);
	});

	test('f10831de max and min take their mathematical value', function (assert) {
		holds(
			assert,
			fc.property(
				natural,
				natural,
				fc.constantFrom('max', 'min'),
				(a, x, name) => {
					const source = plotted(
						`${name}(${a},x)`,
					);
					return (
						source !== undefined &&
						createEvaluator(source)?.(x) ===
							Math[name](a, x)
					);
				},
			),
		);
	});
});
