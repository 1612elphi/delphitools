import type { Item, MultiIntegral, Row } from 'delphicanon/lib/math/expression';
import {
	inverses,
	isLetter,
	shown,
	type Accent,
	type Fence,
} from 'delphicanon/lib/math/node';
import {
	styledLetters,
	type Style,
} from 'delphitools-v2/components/tools/expression-builder/alphabets';

interface Format {
	empty: string;
	number(digits: string): string;
	symbol(glyph: string): string;
	join(pieces: string[]): string;
	group(inner: string): string;
	fraction(top: string, bottom: string): string;
	power(base: string, exponent: string): string;
	root(radicand: string, index?: string): string;
	fence(fence: Fence, inner: string): string;
	call(name: string, inverse: boolean, args: string[]): string;
	logBase(base: string, argument: string): string;
	series(
		product: boolean,
		index: string,
		from: string,
		to: string,
		body: string,
	): string;
	integral(
		body: string,
		variable: string,
		lower?: string,
		upper?: string,
	): string;
	derivative(body: string, variable: string): string;
	limit(variable: string, to: string, body: string): string;
	binomial(n: string, r: string): string;
	permutation(n: string, r: string): string;
	subscript(base: string, sub: string): string;
	matrix(cells: string[][]): string;
	/** covers several items */
	accent(accent: Accent, inner: string, wide: boolean): string;
	partial(body: string, variable: string): string;
	cases(rows: [string, string][]): string;
	/** empty region is '' */
	multiIntegral(
		sign: MultiIntegral,
		region: string,
		body: string,
	): string;
	text(words: string): string;
	operator(name: string, below: string): string;
}

const greek: Record<string, string> = {
	α: 'alpha',
	β: 'beta',
	γ: 'gamma',
	δ: 'delta',
	ε: 'epsilon',
	ζ: 'zeta',
	η: 'eta',
	θ: 'theta',
	ι: 'iota',
	κ: 'kappa',
	λ: 'lambda',
	μ: 'mu',
	ν: 'nu',
	ξ: 'xi',
	ο: 'omicron',
	π: 'pi',
	ρ: 'rho',
	σ: 'sigma',
	τ: 'tau',
	υ: 'upsilon',
	φ: 'phi',
	χ: 'chi',
	ψ: 'psi',
	ω: 'omega',
	Α: 'Alpha',
	Β: 'Beta',
	Γ: 'Gamma',
	Δ: 'Delta',
	Ε: 'Epsilon',
	Ζ: 'Zeta',
	Η: 'Eta',
	Θ: 'Theta',
	Ι: 'Iota',
	Κ: 'Kappa',
	Λ: 'Lambda',
	Μ: 'Mu',
	Ν: 'Nu',
	Ξ: 'Xi',
	Ο: 'Omicron',
	Π: 'Pi',
	Ρ: 'Rho',
	Σ: 'Sigma',
	Τ: 'Tau',
	Υ: 'Upsilon',
	Φ: 'Phi',
	Χ: 'Chi',
	Ψ: 'Psi',
	Ω: 'Omega',
};

// set upright
const greekCapital = /^[\u0391-\u03A9]$/u;

// nerdamer log is ln
function printedName(name: string): string {
	if (name === 'log') return 'ln';
	if (name === 'log10') return 'log';
	return inverses.has(name) ? name.slice(1) : name;
}

// ascii: 𝟙 is letter
const numeral = /^[0-9.]$/;
const sumSigns = new Set(['+', '−', '±', '∓']);
// latex writes these raised
const raisedSigns = new Set(['′', '″', '°']);

function hasTerms(row: Row): boolean {
	return row.items
		.slice(1)
		.some((i) => i.kind === 'symbol' && sumSigns.has(i.symbol));
}

function write(format: Format, root: Row, name: string): string {
	const variable = format.join([...name].map((c) => format.symbol(c)));
	const row = (r: Row, slot = true): string => {
		if (r.items.length === 0) return slot ? format.empty : '';
		const pieces: string[] = [];
		let digits = '';
		const flush = () => {
			if (digits) pieces.push(format.number(digits));
			digits = '';
		};
		r.items.forEach((it, index) => {
			if (it.kind === 'symbol' && numeral.test(it.symbol)) {
				digits += it.symbol;
				return;
			}
			flush();
			const previous = r.items[index - 1];
			if (
				it.kind === 'symbol' &&
				raisedSigns.has(it.symbol) &&
				previous?.kind === 'power'
			)
				pieces.push(format.group(pieces.pop()!));
			if (it.kind === 'power' || it.kind === 'subscript') {
				let base = pieces.pop() ?? format.empty;
				const raised =
					it.kind === 'power' &&
					previous?.kind === 'symbol' &&
					raisedSigns.has(previous.symbol);
				if (raised && pieces.length)
					base = format.join([
						pieces.pop()!,
						base,
					]);
				// script covers whole base
				if (
					raised ||
					previous?.kind === 'fraction' ||
					previous?.kind === it.kind
				)
					base = format.group(base);
				pieces.push(
					it.kind === 'power'
						? format.power(
								base,
								row(
									it.exponent,
								),
							)
						: format.subscript(
								base,
								row(it.sub),
							),
				);
				return;
			}
			const written = item(it);
			// mod written infix
			pieces.push(
				it.kind === 'function' &&
					it.name === 'mod' &&
					r.items.length > 1
					? format.group(written)
					: written,
			);
		});
		flush();
		return format.join(pieces);
	};
	const body = (r: Row) => (hasTerms(r) ? format.group(row(r)) : row(r));
	const item = (it: Item): string => {
		switch (it.kind) {
			case 'symbol':
				return format.symbol(shown(it.symbol));
			case 'fraction':
				return format.fraction(
					row(it.top),
					row(it.bottom),
				);
			case 'power':
				return format.power(
					format.empty,
					row(it.exponent),
				);
			case 'subscript':
				return format.subscript(
					format.empty,
					row(it.sub),
				);
			case 'matrix':
				return format.matrix(
					it.cells.map((cells) =>
						cells.map((c) => row(c)),
					),
				);
			case 'accent':
				return format.accent(
					it.accent,
					row(it.inner),
					it.inner.items.length > 1,
				);
			case 'partial':
				return format.partial(body(it.body), variable);
			case 'cases':
				return format.cases(
					it.rows.map(
						([value, condition]): [
							string,
							string,
						] => [
							row(value),
							row(condition),
						],
					),
				);
			case 'multiIntegral':
				return format.multiIntegral(
					it.sign,
					row(it.region, false),
					body(it.body),
				);
			case 'text':
				return format.text(
					it.inner.items
						.map((i) =>
							i.kind === 'symbol'
								? i.symbol
								: '',
						)
						.join('')
						// kit types minus sign
						.replaceAll('−', '-'),
				);
			case 'operator':
				return format.operator(
					it.name,
					row(it.below, false),
				);
			case 'root':
				return format.root(row(it.radicand));
			case 'nthRoot':
				return format.root(
					row(it.radicand),
					row(it.index),
				);
			case 'group':
				return format.group(row(it.inner));
			case 'fence':
				return format.fence(it.fence, row(it.inner));
			case 'function':
				return format.call(
					printedName(it.name),
					inverses.has(it.name),
					it.args.map((a) => row(a)),
				);
			case 'logBase':
				return format.logBase(
					row(it.base),
					row(it.argument),
				);
			case 'series':
				return format.series(
					it.product,
					row(it.index),
					row(it.from),
					row(it.to),
					body(it.body),
				);
			case 'integral':
				return format.integral(
					body(it.body),
					variable,
					it.lower && row(it.lower),
					it.upper && row(it.upper),
				);
			case 'derivative':
				return format.derivative(
					body(it.body),
					variable,
				);
			case 'limit':
				return format.limit(
					variable,
					row(it.to),
					body(it.body),
				);
			case 'binomial':
				return format.binomial(row(it.n), row(it.r));
			case 'permutation':
				return format.permutation(row(it.n), row(it.r));
		}
	};
	return row(root, false);
}

const spacedGlyphs = new Set([
	...'+−×=<>≤≥≠≈≡≢∼≃≅∝≪≫∣∥⊥≔∈∉∋⊂⊆⊄⊃⊇→←↔↦⇒⇐⇔⊢⊨',
	...'±∓·∘∗⊕⊗∪∩∖∧∨',
]);

const latexSigns: Record<string, string> = {
	'×': '\\times',
	'−': '-',
	'·': '\\cdot',
	'∞': '\\infty',
	'≤': '\\le',
	'≥': '\\ge',
	'≠': '\\ne',
	'≈': '\\approx',
	'≡': '\\equiv',
	'≢': '\\not\\equiv',
	'∼': '\\sim',
	'≃': '\\simeq',
	'≅': '\\cong',
	'∝': '\\propto',
	'≪': '\\ll',
	'≫': '\\gg',
	'∣': '\\mid',
	'∥': '\\parallel',
	'⊥': '\\perp',
	'≔': ':=',
	'∈': '\\in',
	'∉': '\\notin',
	'∋': '\\ni',
	'⊂': '\\subset',
	'⊆': '\\subseteq',
	'⊄': '\\not\\subset',
	'⊃': '\\supset',
	'⊇': '\\supseteq',
	'∪': '\\cup',
	'∩': '\\cap',
	'∖': '\\setminus',
	'∅': '\\emptyset',
	'∀': '\\forall',
	'∃': '\\exists',
	'∄': '\\nexists',
	'¬': '\\neg',
	'∧': '\\land',
	'∨': '\\lor',
	'⇒': '\\Rightarrow',
	'⇐': '\\Leftarrow',
	'⇔': '\\Leftrightarrow',
	'⊢': '\\vdash',
	'⊨': '\\models',
	'∴': '\\therefore',
	'∵': '\\because',
	'⊤': '\\top',
	'→': '\\to',
	'←': '\\leftarrow',
	'↔': '\\leftrightarrow',
	'↦': '\\mapsto',
	'±': '\\pm',
	'∓': '\\mp',
	'∘': '\\circ',
	'∗': '\\ast',
	'⊕': '\\oplus',
	'⊗': '\\otimes',
	'∂': '\\partial',
	'∇': '\\nabla',
	'′': "'",
	'″': "''",
	'°': '^{\\circ}',
	// needs the dsfont package
	'𝟙': '\\mathds{1}',
	'…': '\\ldots',
	'⋯': '\\cdots',
	ε: '\\varepsilon',
	φ: '\\varphi',
	ϵ: '\\epsilon',
	ϑ: '\\vartheta',
	ϰ: '\\varkappa',
	ϖ: '\\varpi',
	ϱ: '\\varrho',
	ς: '\\varsigma',
	ϕ: '\\phi',
	// latin-shaped greek letters
	ο: 'o',
	Α: 'A',
	Β: 'B',
	Ε: 'E',
	Ζ: 'Z',
	Η: 'H',
	Ι: 'I',
	Κ: 'K',
	Μ: 'M',
	Ν: 'N',
	Ο: 'O',
	Ρ: 'P',
	Τ: 'T',
	Χ: 'X',
	ℵ: '\\aleph',
	ℶ: '\\beth',
	ℷ: '\\gimel',
	ℸ: '\\daleth',
	ℓ: '\\ell',
	ℏ: '\\hbar',
	'℘': '\\wp',
	ı: '\\imath',
	ȷ: '\\jmath',
	ð: '\\eth',
};
const latexStyles: Record<Style, string> = {
	bb: 'mathbb',
	cal: 'mathcal',
	frak: 'mathfrak',
};
// others use \operatorname
const latexOperators = new Set([
	'sin',
	'cos',
	'tan',
	'sec',
	'csc',
	'cot',
	'sinh',
	'cosh',
	'tanh',
	'coth',
	'ln',
	'log',
	'gcd',
	'min',
	'max',
	'exp',
	'arg',
	'det',
	'dim',
	'ker',
	'sup',
	'inf',
]);
const latexAccents: Record<Accent, string> = {
	bar: 'bar',
	hat: 'hat',
	dot: 'dot',
	ddot: 'ddot',
	vec: 'vec',
	tilde: 'tilde',
};
const latexWideAccents: Record<Accent, string> = {
	...latexAccents,
	bar: 'overline',
	hat: 'widehat',
	vec: 'overrightarrow',
	tilde: 'widetilde',
};
const latexIntegrals: Record<MultiIntegral, string> = {
	'∬': 'iint',
	'∭': 'iiint',
	'∮': 'oint',
};
const latexOperatorNames: Record<string, string> = {
	max: '\\max',
	min: '\\min',
	sup: '\\sup',
	inf: '\\inf',
	limsup: '\\limsup',
	liminf: '\\liminf',
	argmax: '\\operatorname*{arg\\,max}',
	argmin: '\\operatorname*{arg\\,min}',
	sum: '\\sum',
	prod: '\\prod',
	bigcup: '\\bigcup',
	bigcap: '\\bigcap',
};
const latexName = (name: string) =>
	latexOperators.has(name) ? `\\${name}` : `\\operatorname{${name}}`;
const brace = (s: string) => `{${s}}`;
const latexGroup = (s: string) => `\\left(${s}\\right)`;
// control words swallow spaces
const latexJoin = (pieces: string[]) =>
	pieces.reduce(
		(out, piece) =>
			/\\[a-zA-Z]+$/.test(out) && /^[a-zA-Z]/.test(piece)
				? `${out} ${piece}`
				: out + piece,
		'',
	);
const latexTextSigns: Record<string, string> = {
	'\\': '\\textbackslash{}',
	'{': '\\{',
	'}': '\\}',
	// ot1 prints ¡ ¿
	'<': '\\textless{}',
	'>': '\\textgreater{}',
};
// no text-mode maths glyphs
const latexTextChar = (c: string): string =>
	latexTextSigns[c] ?? (c > '~' ? `$${latex.symbol(c).trim()}$` : c);

const latex: Format = {
	empty: '\\square',
	number: (d) => d,
	symbol: (g) => {
		const style = styledLetters.get(g);
		const written =
			latexSigns[g] ??
			(style
				? `\\${latexStyles[style.style]}{${style.letter}}`
				: greek[g]
					? `\\${greek[g]}`
					: g);
		return spacedGlyphs.has(g) ? ` ${written} ` : written;
	},
	join: (pieces) =>
		latexJoin(pieces.map((p) => (p === ',' ? ', ' : p)))
			.replace(/ {2,}/g, ' ')
			.trim(),
	group: latexGroup,
	fraction: (t, b) => `\\frac${brace(t)}${brace(b)}`,
	power: (base, e) => `${base}^${brace(e)}`,
	root: (r, i) => (i ? `\\sqrt[${i}]${brace(r)}` : `\\sqrt${brace(r)}`),
	fence: (f, s) =>
		({
			abs: `\\left|${s}\\right|`,
			floor: `\\left\\lfloor ${s}\\right\\rfloor`,
			ceil: `\\left\\lceil ${s}\\right\\rceil`,
			norm: `\\left\\| ${s}\\right\\|`,
			angle: `\\left\\langle ${s}\\right\\rangle`,
		})[f],
	call: (name, inverse, args) =>
		name === 'mod' && args.length === 2
			? `${args[0]} \\bmod ${args[1]}`
			: `${latexName(name)}${inverse ? '^{-1}' : ''}${latexGroup(args.join(', '))}`,
	logBase: (b, a) => `\\log_${brace(b)}${latexGroup(a)}`,
	series: (product, i, from, to, body) =>
		`\\${product ? 'prod' : 'sum'}_{${i}=${from}}^${brace(to)} ${body}`,
	integral: (body, v, lower, upper) =>
		`\\int${lower === undefined ? '' : `_${brace(lower)}^${brace(upper ?? '')}`} ${body}\\,d${v}`,
	derivative: (body, v) => `\\frac{d}{d${v}} ${body}`,
	limit: (v, to, body) => `\\lim_{${v} \\to ${to}} ${body}`,
	binomial: (n, r) => `\\binom${brace(n)}${brace(r)}`,
	permutation: (n, r) => `{}_{${n}}P_${brace(r)}`,
	subscript: (base, sub) => `${base}_${brace(sub)}`,
	matrix: (cells) =>
		`\\begin{pmatrix} ${cells.map((c) => c.join(' & ')).join(' \\\\ ')} \\end{pmatrix}`,
	accent: (accent, inner, wide) =>
		`\\${(wide ? latexWideAccents : latexAccents)[accent]}${brace(inner)}`,
	partial: (body, v) => `\\frac{\\partial}{\\partial ${v}} ${body}`,
	cases: (rows) =>
		`\\begin{cases} ${rows.map(([v, c]) => `${v} & ${c}`).join(' \\\\ ')} \\end{cases}`,
	multiIntegral: (sign, region, body) =>
		`\\${latexIntegrals[sign]}${region ? `_${brace(region)}` : ''} ${body}`,
	text: (words) => `\\text{${[...words].map(latexTextChar).join('')}}`,
	operator: (name, below) =>
		`${latexOperatorNames[name] ?? latexName(name)}${below ? `_${brace(below)}` : ''}`,
};

const typstSigns: Record<string, string> = {
	'×': 'times',
	'−': '-',
	// bare comma splits arguments
	',': '\\,',
	'·': 'dot.op',
	'∞': 'infinity',
	'≤': '<=',
	'≥': '>=',
	'≠': '!=',
	'≈': 'approx',
	'≡': 'equiv',
	'≢': 'equiv.not',
	'∼': 'tilde.op',
	'≃': 'tilde.eq',
	'≅': 'tilde.equiv',
	'∝': 'prop',
	'≪': '<<',
	'≫': '>>',
	'∣': 'divides',
	'∥': 'parallel',
	'⊥': 'perp',
	'≔': ':=',
	'∈': 'in',
	'∉': 'in.not',
	'∋': 'in.rev',
	'⊂': 'subset',
	'⊆': 'subset.eq',
	'⊄': 'subset.not',
	'⊃': 'supset',
	'⊇': 'supset.eq',
	'∪': 'union',
	'∩': 'inter',
	'∖': 'without',
	'∅': 'emptyset',
	ℕ: 'NN',
	ℤ: 'ZZ',
	ℚ: 'QQ',
	ℝ: 'RR',
	ℂ: 'CC',
	ℙ: 'PP',
	'∀': 'forall',
	'∃': 'exists',
	'∄': 'exists.not',
	'¬': 'not',
	'∧': 'and',
	'∨': 'or',
	'⇒': '=>',
	'⇐': 'arrow.l.double',
	'⇔': '<=>',
	'⊢': 'tack.r',
	'⊨': 'tack.r.double',
	'∴': 'therefore',
	'∵': 'because',
	'⊤': 'tack.b',
	'→': '->',
	'←': '<-',
	'↔': '<->',
	'↦': '|->',
	'±': 'plus.minus',
	'∓': 'minus.plus',
	'∘': 'compose',
	'∗': 'ast.op',
	'⊕': 'plus.circle',
	'⊗': 'times.circle',
	'∂': 'partial',
	'∇': 'nabla',
	'′': "'",
	'″': "''",
	'°': 'degree',
	'…': 'dots.h',
	'⋯': 'dots.h.c',
	ε: 'epsilon',
	φ: 'phi',
	ϵ: 'epsilon.alt',
	ϑ: 'theta.alt',
	ϰ: 'kappa.alt',
	ϖ: 'pi.alt',
	ϱ: 'rho.alt',
	ς: 'sigma.alt',
	ϕ: 'phi.alt',
	ℵ: 'aleph',
	ℶ: 'beth',
	ℷ: 'gimel',
	ℸ: 'daleth',
	ℓ: 'ell',
	ı: 'dotless.i',
	ȷ: 'dotless.j',
};
const typstOperators = new Set([
	...latexOperators,
	'lcm',
	'mod',
	'sech',
	'csch',
	'tr',
	'limsup',
	'liminf',
]);
const paren = (s: string) => `(${s})`;
const typstAccents: Record<Accent, string> = {
	bar: 'macron',
	hat: 'hat',
	dot: 'dot',
	ddot: 'dot.double',
	vec: 'arrow',
	tilde: 'tilde',
};
const typstIntegrals: Record<MultiIntegral, string> = {
	'∬': 'integral.double',
	'∭': 'integral.triple',
	'∮': 'integral.cont',
};
const typstOperatorNames: Record<string, string> = {
	argmax: 'op("arg max", limits: #true)',
	argmin: 'op("arg min", limits: #true)',
	sum: 'sum',
	prod: 'product',
	bigcup: 'union.big',
	bigcap: 'inter.big',
};
const typstName = (name: string) =>
	typstOperators.has(name) ? name : `op("${name}")`;

const typst: Format = {
	empty: 'square',
	number: (d) => d,
	// NN before bb(N)
	symbol: (g) => {
		const style = styledLetters.get(g);
		return (
			typstSigns[g] ??
			(style
				? `${style.style}(${style.letter})`
				: (greek[g] ?? g))
		);
	},
	// spaces split letter names
	// primes need no space
	join: (pieces) =>
		pieces
			.join(' ')
			.replaceAll(' \\,', '\\,')
			.replace(/ (?=')/g, ''),
	group: paren,
	fraction: (t, b) => `frac(${t}, ${b})`,
	power: (base, e) => `${base}^${paren(e)}`,
	root: (r, i) => (i ? `root(${i}, ${r})` : `sqrt(${r})`),
	fence: (f, s) =>
		f === 'angle' ? `lr(angle.l ${s} angle.r)` : `${f}(${s})`,
	call: (name, inverse, args) =>
		name === 'mod' && args.length === 2
			? `${args[0]} mod ${args[1]}`
			: `${typstName(name)}${inverse ? '^(-1)' : ''}${paren(args.join(', '))}`,
	logBase: (b, a) => `log_${paren(b)}${paren(a)}`,
	series: (product, i, from, to, body) =>
		`${product ? 'product' : 'sum'}_(${i} = ${from})^${paren(to)} ${body}`,
	integral: (body, v, lower, upper) =>
		`integral${lower === undefined ? '' : `_${paren(lower)}^${paren(upper ?? '')}`} ${body} dif ${v}`,
	derivative: (body, v) => `(dif)/(dif ${v}) ${body}`,
	limit: (v, to, body) => `lim_(${v} -> ${to}) ${body}`,
	binomial: (n, r) => `binom(${n}, ${r})`,
	permutation: (n, r) => `""_(${n}) P_(${r})`,
	subscript: (base, sub) => `${base}_${paren(sub)}`,
	matrix: (cells) => `mat(${cells.map((c) => c.join(', ')).join('; ')})`,
	accent: (accent, inner, wide) =>
		accent === 'bar' && wide
			? `overline(${inner})`
			: `${typstAccents[accent]}(${inner})`,
	partial: (body, v) => `(partial)/(partial ${v}) ${body}`,
	cases: (rows) =>
		`cases(${rows.map(([v, c]) => `${v} & ${c}`).join(', ')})`,
	multiIntegral: (sign, region, body) =>
		`${typstIntegrals[sign]}${region ? `_${paren(region)}` : ''} ${body}`,
	text: (words) => JSON.stringify(words),
	operator: (name, below) =>
		`${typstOperatorNames[name] ?? typstName(name)}${below ? `_${paren(below)}` : ''}`,
};

const escaped = (s: string) =>
	s
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;');
const mrow = (s: string) => `<mrow>${s}</mrow>`;
const mi = (s: string) => `<mi>${escaped(s)}</mi>`;
const mo = (s: string) => `<mo>${escaped(s)}</mo>`;
const upright = (s: string) => `<mi mathvariant="normal">${escaped(s)}</mi>`;
const fenced = (open: string, inner: string, close: string) =>
	mrow(`${mo(open)}${inner}${mo(close)}`);
const applied = (name: string) => `${name}<mo>&#x2061;</mo>`;
const table = (cells: string[][], attributes = '') =>
	`<mtable${attributes}>${cells.map((c) => `<mtr>${c.map((cell) => `<mtd>${cell}</mtd>`).join('')}</mtr>`).join('')}</mtable>`;
const mathmlAccents: Record<Accent, string> = {
	bar: '¯',
	hat: '^',
	dot: '˙',
	ddot: '¨',
	vec: '→',
	tilde: '~',
};
const mathmlOperatorSigns: Record<string, string> = {
	sum: '∑',
	prod: '∏',
	bigcup: '⋃',
	bigcap: '⋂',
};

const mathml: Format = {
	empty: mi('□'),
	number: (d) => `<mn>${d}</mn>`,
	symbol: (g) =>
		greekCapital.test(g)
			? upright(g)
			: isLetter([...g][0]) || g === '∞'
				? mi(g)
				: mo(g),
	join: (pieces) => pieces.join(''),
	group: (s) => fenced('(', s, ')'),
	fraction: (t, b) => `<mfrac>${mrow(t)}${mrow(b)}</mfrac>`,
	power: (base, e) => `<msup>${mrow(base)}${mrow(e)}</msup>`,
	root: (r, i) =>
		i
			? `<mroot>${mrow(r)}${mrow(i)}</mroot>`
			: `<msqrt>${r}</msqrt>`,
	fence: (f, s) =>
		({
			abs: fenced('|', s, '|'),
			floor: fenced('⌊', s, '⌋'),
			ceil: fenced('⌈', s, '⌉'),
			norm: fenced('‖', s, '‖'),
			angle: fenced('⟨', s, '⟩'),
		})[f],
	call: (name, inverse, args) =>
		name === 'mod' && args.length === 2
			? `${args[0]}${mo('mod')}${args[1]}`
			: applied(
					inverse
						? `<msup>${mi(name)}${mrow(`${mo('−')}<mn>1</mn>`)}</msup>`
						: mi(name),
				) + fenced('(', args.join(mo(',')), ')'),
	logBase: (b, a) =>
		applied(`<msub>${mi('log')}${mrow(b)}</msub>`) +
		fenced('(', a, ')'),
	series: (product, i, from, to, body) =>
		`<munderover>${mo(product ? '∏' : '∑')}${mrow(`${i}${mo('=')}${from}`)}${mrow(to)}</munderover>${body}`,
	integral: (body, v, lower, upper) =>
		(lower === undefined
			? mo('∫')
			: `<msubsup>${mo('∫')}${mrow(lower)}${mrow(upper ?? '')}</msubsup>`) +
		`${body}<mspace width="0.167em"/>${upright('d')}${v}`,
	derivative: (body, v) =>
		`<mfrac>${upright('d')}${mrow(upright('d') + v)}</mfrac>${body}`,
	limit: (v, to, body) =>
		`<munder>${mo('lim')}${mrow(v + mo('→') + to)}</munder>${body}`,
	binomial: (n, r) =>
		fenced(
			'(',
			`<mfrac linethickness="0">${mrow(n)}${mrow(r)}</mfrac>`,
			')',
		),
	permutation: (n, r) =>
		`<mmultiscripts>${mi('P')}${mrow(r)}<none/><mprescripts/>${mrow(n)}<none/></mmultiscripts>`,
	subscript: (base, sub) => `<msub>${mrow(base)}${mrow(sub)}</msub>`,
	matrix: (cells) => fenced('(', table(cells), ')'),
	accent: (accent, inner) =>
		`<mover accent="true">${mrow(inner)}${mo(mathmlAccents[accent])}</mover>`,
	partial: (body, v) =>
		`<mfrac>${mo('∂')}${mrow(mo('∂') + v)}</mfrac>${body}`,
	cases: (rows) =>
		mrow(mo('{') + table(rows, ' columnalign="left left"')),
	multiIntegral: (sign, region, body) =>
		(region
			? `<msub>${mo(sign)}${mrow(region)}</msub>`
			: mo(sign)) + body,
	text: (words) => `<mtext>${escaped(words)}</mtext>`,
	operator: (name, below) => {
		const top = mathmlOperatorSigns[name]
			? mo(mathmlOperatorSigns[name])
			: mo(name.replace(/^(lim|arg)/, '$1 '));
		return below ? `<munder>${top}${mrow(below)}</munder>` : top;
	},
};

export function toLatex(root: Row, variable: string): string {
	return write(latex, root, variable);
}

export function toTypst(root: Row, variable: string): string {
	return write(typst, root, variable);
}

export function toMathml(root: Row, variable: string): string {
	const inner = write(mathml, root, variable);
	return inner
		? `<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">${inner}</math>`
		: '';
}
