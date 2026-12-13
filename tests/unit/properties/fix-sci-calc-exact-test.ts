import { module, test } from 'qunit';
import fc from 'fast-check';
import * as math from 'mathjs';
import {
	calculate,
	withExact,
	type AngleMode,
} from 'delphitools-v2/components/tools/sci-calc/entry';
import { holds } from '../../helpers/property';

const at = (text: string, mode: AngleMode = 'deg') =>
	calculate(math, text, mode);

const turns = fc.integer({ min: -100, max: 100 });
const exact = fc.double({ noNaN: true, noDefaultInfinity: true });

module('Property | fix sci-calc exact', function () {
	test('42c4c9a8 trig at whole angles carries no float residue', function (assert) {
		holds(
			assert,
			fc.property(turns, (k) => {
				if (at(`sin(${180 * k})`) !== 0) return false;
				if (at(`cos(${90 + 180 * k})`) !== 0)
					return false;
				if (at(`tan(${90 + 180 * k})`) !== Infinity)
					return false;
				if (at(`tan(${45 + 180 * k})`) !== 1)
					return false;
				if (at(`sin(${30 + 360 * k})`) !== 0.5)
					return false;
				if (at(`sin(${k}×π)`, 'rad') !== 0)
					return false;
				return (
					at(`tan(π÷2+${k}×π)`, 'rad') ===
					Infinity
				);
			}),
		);
		holds(
			assert,
			fc.property(
				fc.integer({ min: -3600, max: 3600 }),
				fc.constantFrom('sin', 'cos', 'tan'),
				(degree, name) => {
					const value = at(`${name}(${degree})`);
					return (
						typeof value === 'number' &&
						(value === 0 ||
							Math.abs(value) >=
								1e-12) &&
						(Math.abs(value) < 1e12 ||
							value === Infinity)
					);
				},
			),
		);
	});

	test('42c4c9a8 % is the mod operator, never percent', function (assert) {
		const whole = fc.integer({ min: 1, max: 10000 });
		holds(
			assert,
			fc.property(
				whole,
				whole,
				fc.constantFrom('×', '÷'),
				(a, b, operator) =>
					at(`${a}%`) === undefined &&
					at(`${a}%${operator}${b}`) ===
						undefined &&
					at(`${a}%${b}`) === a % b &&
					at(`${a}%+${b}`) === a % b,
			),
		);
	});

	test('42c4c9a8 an odd root of a negative number is the real root', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 0, max: 10 }),
				fc.integer({ min: 1, max: 100000 }),
				(half, x) => {
					const odd = 2 * half + 1;
					const positive = at(
						`root(${odd},${x})`,
					);
					const even = at(
						`root(${odd + 1},−${x})`,
					);
					return (
						typeof positive === 'number' &&
						at(`root(${odd},−${x})`) ===
							-positive &&
						typeof even === 'number' &&
						Number.isNaN(even)
					);
				},
			),
		);
	});

	test('58a6d473 nested trig converts degrees at every level', function (assert) {
		const name = fc.constantFrom<'sin' | 'cos'>('sin', 'cos');
		holds(
			assert,
			fc.property(
				name,
				name,
				fc.integer({ min: -720, max: 720 }),
				(outer, inner, degree) => {
					const expected = Math[outer](
						(Math[inner](
							(degree * Math.PI) /
								180,
						) *
							Math.PI) /
							180,
					);
					const actual = at(
						`${outer}(${inner}(${degree}))`,
					);
					return (
						typeof actual === 'number' &&
						Math.abs(actual - expected) <
							1e-9
					);
				},
			),
		);
	});

	test('2df19090 only carried answers are swapped for their exact value', function (assert) {
		const term = fc.record({
			text: fc.constantFrom(
				'2',
				'3',
				'5',
				'0.3333333333',
				'12',
			),
			carried: fc.boolean(),
			value: exact,
		});
		holds(
			assert,
			fc.property(
				term,
				fc.array(
					fc.tuple(
						fc.constantFrom(
							'+',
							'−',
							'×',
							'÷',
						),
						term,
					),
					{ maxLength: 6 },
				),
				(first, rest) => {
					let expression = '';
					let expected = '';
					const carried = [];
					for (const [operator, t] of [
						['', first] as const,
						...rest,
					]) {
						expression += operator;
						expected += operator;
						if (t.carried)
							carried.push({
								at: expression.length,
								text: t.text,
								value: t.value,
							});
						expression += t.text;
						expected += t.carried
							? `(${String(t.value)})`
							: t.text;
					}
					return (
						withExact(
							expression,
							carried,
						) === expected &&
						withExact(expression, []) ===
							expression
					);
				},
			),
		);
	});

	test('2df19090 a carried answer extended by typed digits stays as typed', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom('2', '0.3333333333', '41'),
				fc.constantFrom('0', '7', '.', 'e'),
				fc.constantFrom('', '5−', '1+2×'),
				exact,
				(text, typed, before, value) => {
					const extended = `${before}${text}${typed}`;
					return (
						withExact(extended, [
							{
								at: before.length,
								text,
								value,
							},
						]) === extended
					);
				},
			),
		);
	});
});
