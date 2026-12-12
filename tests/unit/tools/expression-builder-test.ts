import { module, test } from 'qunit';
import { Expression, type Key } from 'delphicanon/lib/math/expression';
import {
	toLatex,
	toMathml,
	toTypst,
} from 'delphitools-v2/components/tools/expression-builder/formats';
import { alphabets } from 'delphitools-v2/components/tools/expression-builder/alphabets';

function typed(...keys: (Key | string)[]) {
	const e = new Expression('', 'x');
	for (const key of keys)
		if (typeof key === 'string')
			for (const symbol of key)
				e.apply({ kind: 'symbol', symbol });
		else e.apply(key);
	return e;
}
const right: Key = { kind: 'right' };

module('Unit | Tool | expression-builder', function () {
	test('a fraction, a power and a root', function (assert) {
		const e = typed(
			{ kind: 'fraction' },
			'12',
			{ kind: 'down' },
			'x',
			right,
			{ kind: 'power' },
			'2',
			right,
			'+',
			{ kind: 'root' },
			'y',
		);
		assert.strictEqual(
			toLatex(e.root, 'x'),
			'\\left(\\frac{12}{x}\\right)^{2} + \\sqrt{y}',
		);
		assert.strictEqual(
			toTypst(e.root, 'x'),
			'(frac(12, x))^(2) + sqrt(y)',
		);
		assert.true(
			toMathml(e.root, 'x').includes(
				'<mfrac><mrow><mn>12</mn>',
			),
		);
	});

	test('relations, greek letters and an empty slot', function (assert) {
		const e = typed('θ≤', {
			kind: 'function',
			name: 'asin',
			arity: 1,
		});
		assert.strictEqual(
			toLatex(e.root, 'x'),
			'\\theta \\le \\sin^{-1}\\left(\\square\\right)',
		);
		assert.strictEqual(
			toTypst(e.root, 'x'),
			'theta <= sin^(-1)(square)',
		);
		assert.true(toMathml(e.root, 'x').includes('<mo>≤</mo>'));
	});

	test('calculus uses the variable', function (assert) {
		const e = typed(
			{ kind: 'integral', bounded: true },
			'0',
			right,
			'1',
			right,
			't+1',
		);
		assert.strictEqual(
			toLatex(e.root, 't'),
			'\\int_{0}^{1} \\left(t + 1\\right)\\,dt',
		);
		assert.strictEqual(
			toLatex(new Expression('', 'x').root, 'x'),
			'',
		);
	});

	test('structures: scripts, matrices, accents, cases, text', function (assert) {
		const down: Key = { kind: 'down' };
		const write = (...keys: (Key | string)[]) => {
			const e = typed(...keys);
			return [
				toLatex(e.root, 'x'),
				toTypst(e.root, 'x'),
				toMathml(e.root, 'x'),
			];
		};
		assert.deepEqual(
			write(
				'a',
				{ kind: 'subscript' },
				'n',
				right,
				{ kind: 'power' },
				'2',
			).slice(0, 2),
			['a_{n}^{2}', 'a_(n)^(2)'],
		);
		assert.deepEqual(
			write(
				{ kind: 'matrix', rows: 2, columns: 2 },
				'1',
				right,
				'2',
				down,
				'4',
			).slice(0, 2),
			[
				'\\begin{pmatrix} 1 & 2 \\\\ \\square & 4 \\end{pmatrix}',
				'mat(1, 2; square, 4)',
			],
		);
		assert.deepEqual(
			write({ kind: 'accent', accent: 'vec' }, 'v').slice(
				0,
				2,
			),
			['\\vec{v}', 'arrow(v)'],
		);
		assert.deepEqual(
			write({ kind: 'accent', accent: 'bar' }, 'ab').slice(
				0,
				2,
			),
			['\\overline{ab}', 'overline(a b)'],
		);
		assert.deepEqual(
			write(
				{ kind: 'cases', count: 2 },
				'1',
				right,
				{ kind: 'text' },
				'if',
			).slice(0, 2),
			[
				'\\begin{cases} 1 & \\text{if} \\\\ \\square & \\square \\end{cases}',
				'cases(1 & "if", square & square)',
			],
		);
		assert.deepEqual(
			write(
				{ kind: 'multiIntegral', sign: '∮' },
				right,
				'f',
			).slice(0, 2),
			['\\oint f', 'integral.cont f'],
		);
		assert.deepEqual(
			write({ kind: 'operator', name: 'max' }, 'x∈S').slice(
				0,
				2,
			),
			['\\max_{x \\in S}', 'max_(x in S)'],
		);
		assert.deepEqual(
			write({ kind: 'fence', fence: 'angle' }, 'u,v').slice(
				0,
				2,
			),
			[
				'\\left\\langle u, v\\right\\rangle',
				'lr(angle.l u\\, v angle.r)',
			],
		);
		assert.deepEqual(write({ kind: 'partial' }, 'f').slice(0, 2), [
			'\\frac{\\partial}{\\partial x} f',
			'(partial)/(partial x) f',
		]);
		const mathml = write(
			{ kind: 'matrix', rows: 1, columns: 1 },
			'1',
		)[2]!;
		assert.true(
			mathml.includes(
				'<mtable><mtr><mtd><mn>1</mn></mtd></mtr></mtable>',
			),
			mathml,
		);
	});

	test('the full Greek alphabet, Hebrew and the maths alphabets', function (assert) {
		const e = typed('ϑΑΓℵ𝔸ℝ𝒜ℒ𝔤𝟙ℓ');
		assert.strictEqual(
			toLatex(e.root, 'x'),
			'\\vartheta A\\Gamma\\aleph\\mathbb{A}\\mathbb{R}\\mathcal{A}\\mathcal{L}\\mathfrak{g}\\mathds{1}\\ell',
		);
		assert.strictEqual(
			toTypst(e.root, 'x'),
			'theta.alt Alpha Gamma aleph bb(A) RR cal(A) cal(L) frak(g) bb(1) ell',
		);
		assert.true(
			toMathml(e.root, 'x').includes(
				'<mi mathvariant="normal">Γ</mi>',
			),
		);
		for (const alphabet of alphabets)
			assert.strictEqual(
				new Set(alphabet.letters).size,
				alphabet.letters.length,
				`${alphabet.name} has no repeats`,
			);
		assert.strictEqual(
			alphabets.find((a) => a.name === 'αβγ')!.letters.length,
			31,
		);
		assert.strictEqual(
			alphabets.find((a) => a.name === 'ΑΒΓ')!.letters.length,
			24,
		);
	});

	test('scripts on scripts get brackets', function (assert) {
		const square: Key = { kind: 'square' };
		const both = (...keys: (Key | string)[]) => {
			const e = typed(...keys);
			return [toLatex(e.root, 'x'), toTypst(e.root, 'x')];
		};
		assert.deepEqual(both('x', square, square), [
			'\\left(x^{2}\\right)^{2}',
			'(x^(2))^(2)',
		]);
		assert.deepEqual(
			both(
				'x',
				{ kind: 'subscript' },
				'n',
				right,
				{
					kind: 'subscript',
				},
				'm',
			)[0],
			'\\left(x_{n}\\right)_{m}',
		);
		assert.deepEqual(
			both('x', square, '′')[0],
			"\\left(x^{2}\\right)'",
		);
		assert.deepEqual(
			both('30°', square)[0],
			'\\left(30^{\\circ}\\right)^{2}',
		);
	});

	test('the variable is written as a symbol', function (assert) {
		const e = typed({ kind: 'integral', bounded: false }, 'θ');
		assert.strictEqual(
			toLatex(e.root, 'θ'),
			'\\int \\theta\\,d\\theta',
		);
		assert.strictEqual(
			toTypst(e.root, 'θ'),
			'integral theta dif theta',
		);
		assert.true(
			toMathml(e.root, 'θ').endsWith(
				'<mi mathvariant="normal">d</mi><mi>θ</mi></math>',
			),
		);
		const limit = typed({ kind: 'limit' }, '0', right, 'xy');
		assert.strictEqual(
			toTypst(limit.root, 'xy'),
			'lim_(x y -> 0) x y',
		);
	});

	test('plus-minus brackets a body', function (assert) {
		const e = typed({ kind: 'integral', bounded: false }, 'a±b');
		assert.strictEqual(
			toLatex(e.root, 'x'),
			'\\int \\left(a \\pm b\\right)\\,dx',
		);
	});

	test('Typst symbol names are current', function (assert) {
		assert.strictEqual(
			toTypst(typed('⋯∩ℸ').root, 'x'),
			'dots.h.c inter daleth',
		);
		assert.strictEqual(
			toTypst(
				typed({ kind: 'operator', name: 'bigcap' })
					.root,
				'x',
			),
			'inter.big',
		);
	});

	test('mod is bracketed among other items', function (assert) {
		const mod: Key = { kind: 'function', name: 'mod', arity: 2 };
		const e = typed('2', mod, '7', right, '3');
		assert.strictEqual(
			toLatex(e.root, 'x'),
			'2\\left(7 \\bmod 3\\right)',
		);
		assert.strictEqual(toTypst(e.root, 'x'), '2 (7 mod 3)');
		assert.strictEqual(
			toLatex(typed(mod, '7', right, '3').root, 'x'),
			'7 \\bmod 3',
		);
	});

	test('Typst commas and primes', function (assert) {
		assert.strictEqual(
			toTypst(
				typed({ kind: 'fence', fence: 'abs' }, 'a,b')
					.root,
				'x',
			),
			'abs(a\\, b)',
		);
		assert.strictEqual(
			toTypst(typed('f′', { kind: 'open' }, 'x').root, 'x'),
			"f' (x)",
		);
	});

	test('LaTeX text escapes signs', function (assert) {
		const e = typed({ kind: 'text' }, 'a−b<θ');
		assert.strictEqual(
			toLatex(e.root, 'x'),
			'\\text{a-b\\textless{}$\\theta$}',
		);
		assert.strictEqual(toTypst(e.root, 'x'), '"a-b<θ"');
	});
});
