import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { htmlSafe } from '@ember/template';
import type { SafeString } from '@ember/template';
import type { TOC } from '@ember/component/template-only';
import { modifier } from 'ember-modifier';
import CanonCodeBlock from 'delphicanon/components/canon-code-block';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonMathEditor from 'delphicanon/components/canon-math-editor';
import CanonMathKey from 'delphicanon/components/canon-math-key';
import CanonMathRail from 'delphicanon/components/canon-math-rail';
import CanonRow from 'delphicanon/components/canon-row';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSplit from 'delphicanon/components/canon-split';
import CanonTextCell from 'delphicanon/components/canon-text-cell';
import { MathEditing } from 'delphicanon/lib/math/editing';
import { Expression, type Key } from 'delphicanon/lib/math/expression';
import { keyForKeyboard, type Family } from 'delphicanon/lib/math/keypad';
import { isLetter } from 'delphicanon/lib/math/node';
import { IconSvg } from 'delphitools-v2/components/icon';
import {
	toLatex,
	toMathml,
	toTypst,
} from 'delphitools-v2/components/tools/expression-builder/formats';
import { alphabets } from 'delphitools-v2/components/tools/expression-builder/alphabets';
import './expression-builder/expression-builder.css';

const clearKey: Key = { kind: 'clear' };
const DeleteIcon = <template><IconSvg @name="delete" /></template>;

interface Cell {
	key?: Key;
	x: number;
	y: number;
	w: number;
	h: number;
	scale: number;
	family?: Family;
}

interface Module {
	id: string;
	title: string;
	columns: number;
	rows: number;
	cells: Cell[];
	/** default key family */
	family?: Family;
}

const KeyCells: TOC<{
	Args: {
		cells: (Cell & { style: SafeString })[];
		variable: string;
		onType: (key?: Key) => void;
	};
}> = <template>
	{{#each @cells as |cell|}}
		{{#if cell.key}}
			<CanonMathKey
				@key={{cell.key}}
				@family={{cell.family}}
				@scale={{cell.scale}}
				@variable={{@variable}}
				@onClick={{fn @onType cell.key}}
				style={{cell.style}}
			/>
		{{else}}
			<span class="exb-blank" style={{cell.style}}></span>
		{{/if}}
	{{/each}}
</template>;

const symbol = (s: string): Key => ({ kind: 'symbol', symbol: s });
const fn1 = (name: string, arity = 1): Key => ({
	kind: 'function',
	name,
	arity,
});

function at(
	key: Key | undefined,
	x: number,
	y: number,
	{ w = 1, h = 1, scale = 1 } = {},
): Cell {
	return { key, x, y, w, h, scale };
}

// undefined is a blank
function rowsOf(keys: (Key | undefined)[], columns: number): Cell[] {
	return keys.map((key, i) =>
		at(key, i % columns, Math.floor(i / columns)),
	);
}

const glyphs = (text: string, columns: number) =>
	rowsOf([...text].map(symbol), columns);

const numbers: Module = {
	id: 'numbers',
	title: 'Numbers',
	columns: 5,
	rows: 5,
	cells: [
		at(symbol('π'), 0, 0),
		at(symbol('e'), 1, 0),
		at(symbol('i'), 2, 0),
		at(symbol('∞'), 3, 0, { w: 2 }),
		...rowsOf(
			[
				...'789',
				{ kind: 'divide' } as Key,
				',',
				...'456×±',
				...'123−∓',
			].map((k) => (typeof k === 'string' ? symbol(k) : k)),
			5,
		).map((cell) => ({ ...cell, y: cell.y + 1 })),
		at(symbol('0'), 0, 4, { w: 2 }),
		at(symbol('.'), 2, 4),
		at(symbol('+'), 3, 4),
		at(symbol('='), 4, 4),
	],
};

const structure: Module = {
	id: 'structure',
	title: 'Structure',
	columns: 5,
	rows: 3,
	cells: [
		at({ kind: 'fraction' }, 0, 0, { w: 2, h: 2, scale: 1.5 }),
		at({ kind: 'open' }, 2, 0, { h: 2, scale: 1.3 }),
		at({ kind: 'fence', fence: 'abs' }, 3, 0),
		at({ kind: 'fence', fence: 'norm' }, 4, 0),
		at({ kind: 'fence', fence: 'floor' }, 3, 1),
		at({ kind: 'fence', fence: 'ceil' }, 4, 1),
		at({ kind: 'subscript' }, 0, 2),
		at({ kind: 'fence', fence: 'angle' }, 1, 2),
		at({ kind: 'scientific' }, 2, 2),
		at({ kind: 'text' }, 3, 2, { w: 2 }),
	],
};

// powers above their inverses
const powers: Module = {
	id: 'powers',
	title: 'Powers',
	columns: 6,
	rows: 2,
	cells: rowsOf(
		[
			{ kind: 'square' },
			{ kind: 'cube' },
			{ kind: 'power' },
			{ kind: 'exponential', base: 'e' },
			{ kind: 'exponential', base: '10' },
			{ kind: 'inverse' },
			{ kind: 'root' },
			{ kind: 'cubeRoot' },
			{ kind: 'nthRoot' },
			fn1('log'),
			fn1('log10'),
			{ kind: 'logBase' },
		],
		6,
	),
};

// rows: plain, inverse, hyperbolic
const trigonometry: Module = {
	id: 'trigonometry',
	title: 'Trigonometry',
	columns: 6,
	rows: 4,
	cells: ['sin', 'cos', 'tan', 'sec', 'csc', 'cot'].flatMap((f, x) => [
		at(fn1(f), x, 0),
		at(fn1(`a${f}`), x, 1),
		at(fn1(`${f}h`), x, 2),
		// ponytail: the kit sets asech, acsch and acoth as plain names, so those cells are blank
		at(x >= 3 ? undefined : fn1(`a${f}h`), x, 3),
	]),
};

const functions: Module = {
	id: 'functions',
	title: 'Functions',
	columns: 6,
	rows: 2,
	cells: rowsOf(
		[
			'exp',
			'sgn',
			'arg',
			'Re',
			'Im',
			'erf',
			'det',
			'tr',
			'dim',
			'ker',
			'sup',
			'inf',
		].map((name) => fn1(name)),
		6,
	),
};

const tall = { h: 2, scale: 1.3 };
const calculus: Module = {
	id: 'calculus',
	title: 'Calculus',
	columns: 6,
	rows: 3,
	cells: [
		at({ kind: 'derivative' }, 0, 0, tall),
		at({ kind: 'partial' }, 1, 0, tall),
		at({ kind: 'limit' }, 2, 0, tall),
		at({ kind: 'integral', bounded: false }, 3, 0, tall),
		at({ kind: 'integral', bounded: true }, 4, 0, tall),
		at({ kind: 'multiIntegral', sign: '∮' }, 5, 0, tall),
		at({ kind: 'series', product: false }, 0, 2),
		at({ kind: 'series', product: true }, 1, 2),
		at({ kind: 'multiIntegral', sign: '∬' }, 2, 2, { w: 2 }),
		at({ kind: 'multiIntegral', sign: '∭' }, 4, 2, { w: 2 }),
	],
};

// operators over a set
const limits: Module = {
	id: 'limits',
	title: 'Over a set',
	columns: 6,
	rows: 2,
	cells: rowsOf(
		[
			'sum',
			'prod',
			'bigcup',
			'bigcap',
			'max',
			'min',
			'sup',
			'inf',
			'limsup',
			'liminf',
			'argmax',
			'argmin',
		].map((name): Key => ({ kind: 'operator', name })),
		6,
	),
};

const discrete: Module = {
	id: 'discrete',
	title: 'Discrete',
	columns: 6,
	rows: 2,
	cells: [
		...rowsOf(
			[
				symbol('!'),
				{ kind: 'binomial' },
				{ kind: 'permutation' },
				fn1('mod', 2),
				fn1('gcd', 2),
				fn1('lcm', 2),
			],
			6,
		),
		at(fn1('min', 2), 0, 1, { w: 2 }),
		at(fn1('max', 2), 2, 1, { w: 2 }),
		at(fn1('round'), 4, 1, { w: 2 }),
	],
};

const relations: Module = {
	id: 'relations',
	title: 'Relations',
	columns: 6,
	rows: 3,
	family: 'operation',
	cells: glyphs('≠<>≤≥≈≡≢∼≃≅∝≪≫∣∥⊥≔', 6),
};

const operators: Module = {
	id: 'operators',
	title: 'Operators',
	columns: 6,
	rows: 2,
	family: 'operation',
	cells: glyphs('·∘∗⊕⊗∂∇′″°…⋯', 6),
};

const sets: Module = {
	id: 'sets',
	title: 'Sets',
	columns: 6,
	rows: 3,
	family: 'digit',
	cells: glyphs('∈∉∋⊂⊆⊄⊃⊇∪∩∖∅ℕℤℚℝℂℙ', 6),
};

const logic: Module = {
	id: 'logic',
	title: 'Logic',
	columns: 6,
	rows: 3,
	family: 'digit',
	cells: glyphs('∀∃∄¬∧∨⇒⇐⇔⊢⊨⊤→←↔↦∴∵', 6),
};

const accents: Module = {
	id: 'accents',
	title: 'Accents',
	columns: 6,
	rows: 1,
	cells: rowsOf(
		(['bar', 'hat', 'dot', 'ddot', 'vec', 'tilde'] as const).map(
			(accent): Key => ({ kind: 'accent', accent }),
		),
		6,
	),
};

const cases: Module = {
	id: 'cases',
	title: 'Cases',
	columns: 2,
	rows: 1,
	cells: [
		at({ kind: 'cases', count: 2 }, 0, 0),
		at({ kind: 'cases', count: 3 }, 1, 0),
	],
};

const pickerRows = 4;
const pickerColumns = 6;

const alphabetNames = alphabets.map((a) => a.name);
const letterColumns = 5;
const letterRows = Math.ceil(
	Math.max(...alphabets.map((a) => a.letters.length)) / letterColumns,
);

// keys the kit omits
const extraTyped: Record<string, Key> = {
	'<': symbol('<'),
	'>': symbol('>'),
	' ': symbol(' '),
};

const eq = (a: unknown, b: unknown) => a === b;

const pickerStyle = htmlSafe(
	`--exb-columns: ${pickerColumns}; --exb-rows: ${pickerRows}`,
);

const formats = ['LaTeX', 'MathML', 'Typst', 'Text'];

function placed(cells: Cell[]) {
	return cells.map((cell) => ({
		...cell,
		style: htmlSafe(
			`grid-area: ${cell.y + 1} / ${cell.x + 1} / span ${cell.h} / span ${cell.w}`,
		),
	}));
}

function grid(columns: number, rows: number) {
	return htmlSafe(`--exb-columns: ${columns}; --exb-rows: ${rows}`);
}

function prepared(module: Module) {
	return {
		...module,
		style: grid(module.columns, module.rows),
		cells: placed(
			module.cells.map((cell) => ({
				...cell,
				family: cell.family ?? module.family,
			})),
		),
	};
}

type Prepared = ReturnType<typeof prepared>;

const wings = {
	left: [powers, trigonometry, functions, calculus, limits, discrete].map(
		prepared,
	),
	hub: [structure, numbers].map(prepared),
	right: [relations, operators, sets, logic, accents].map(prepared),
	cases: prepared(cases),
};

const ModuleView: TOC<{
	Args: {
		module: Prepared;
		variable: string;
		onType: (key?: Key) => void;
	};
	Blocks: { default: [] };
}> = <template>
	<CanonRows
		@framed={{true}}
		class="exb-module exb-module--{{@module.id}}"
	>
		<CanonHeading @text={{@module.title}} />
		<div class="exb-keys" style={{@module.style}}>
			<KeyCells
				@cells={{@module.cells}}
				@variable={{@variable}}
				@onType={{@onType}}
			/>
		</div>
		{{yield}}
	</CanonRows>
</template>;

export default class ExpressionBuilder extends Component {
	@tracked variable = 'x';
	@tracked alphabet = 0;
	@tracked format = 0;
	/** 0 by 0 when idle */
	@tracked picked = { rows: 0, columns: 0 };
	editing = new MathEditing(new Expression('', 'x'));
	wings = wings;

	get letters() {
		const { letters } = alphabets[this.alphabet]!;
		const keys: (Key | undefined)[] = letters.map(symbol);
		keys.length = letterColumns * letterRows;
		keys.fill(undefined, letters.length);
		return {
			style: grid(letterColumns, letterRows),
			// 𝟙 is a letter here
			cells: placed(
				rowsOf(keys, letterColumns).map((cell) => ({
					...cell,
					family: 'letter' as const,
				})),
			),
		};
	}

	get pickerCells() {
		const { rows, columns } = this.picked;
		return Array.from(
			{ length: pickerRows * pickerColumns },
			(_, i) => {
				const size = {
					rows: Math.floor(i / pickerColumns) + 1,
					columns: (i % pickerColumns) + 1,
				};
				return {
					...size,
					lit:
						size.rows <= rows &&
						size.columns <= columns,
					label: `Matrix ${size.rows}×${size.columns}`,
				};
			},
		);
	}

	get matrixTitle() {
		const { rows, columns } = this.picked;
		return rows ? `Matrix ${rows}×${columns}` : 'Matrices';
	}

	pick = (rows: number, columns: number) =>
		(this.picked = { rows, columns });
	unpick = () => (this.picked = { rows: 0, columns: 0 });
	insertMatrix = (rows: number, columns: number) =>
		this.type({ kind: 'matrix', rows, columns });

	get output() {
		void this.editing.version;
		const { root } = this.editing.expression;
		switch (formats[this.format]) {
			case 'LaTeX':
				return toLatex(root, this.variable);
			case 'MathML':
				return toMathml(root, this.variable);
			case 'Typst':
				return toTypst(root, this.variable);
			default:
				return this.editing.expression.text;
		}
	}

	type = (key?: Key) => void (key && this.editing.apply(key));
	step = (key: Key) => this.editing.apply(key);
	delete = () => this.type({ kind: 'delete' });
	clear = () => this.type(clearKey);
	chooseAlphabet = (index: number) => (this.alphabet = index);
	chooseFormat = (index: number) => (this.format = index);

	setVariable = (text: string) => {
		const variable =
			[...text.trim()]
				.filter(isLetter)
				.slice(0, 2)
				.join('') || 'x';
		this.variable = variable;
		this.editing.expression.variable = variable;
		this.editing.version += 1;
	};

	tabbed = false;

	keyboard = modifier(() => {
		document.addEventListener('keydown', this.typeKey);
		document.addEventListener('pointerdown', this.untab);
		return () => {
			document.removeEventListener('keydown', this.typeKey);
			document.removeEventListener('pointerdown', this.untab);
		};
	});

	untab = () => (this.tabbed = false);

	typeKey = (event: KeyboardEvent) => {
		if (event.key === 'Tab') this.tabbed = true;
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const target = event.target as HTMLElement;
		if (
			target.closest(
				'input, textarea, [contenteditable], dialog',
			)
		)
			return;
		// chrome focus-visible after typing
		if (
			event.key === ' ' &&
			this.tabbed &&
			target instanceof HTMLButtonElement
		)
			return;
		// enter re-presses clicked button
		if (
			event.key === 'Enter' &&
			!this.tabbed &&
			target instanceof HTMLButtonElement
		)
			return void event.preventDefault();
		const key = extraTyped[event.key] ?? keyForKeyboard(event.key);
		if (!key) return;
		event.preventDefault();
		this.type(key);
	};

	<template>
		<CanonSplit
			class="expression-builder"
			@oneColumn={{true}}
			{{this.keyboard}}
		>
			<:main>
				<div class="exb-deck">
					<CanonRows
						@framed={{true}}
						class="exb-screen"
					>
						<CanonMathEditor
							class="exb-editor"
							@editing={{this.editing}}
							@size={{38}}
						/>
						<div class="exb-transport">
							<CanonMathRail
								@onStep={{this.step}}
							/>
							<CanonMathKey
								@family="operation"
								@label="Delete"
								@repeats={{true}}
								@onClick={{this.delete}}
							><DeleteIcon
								/></CanonMathKey>
							<CanonMathKey
								@key={{clearKey}}
								@onClick={{this.clear}}
							/>
						</div>
					</CanonRows>
					<CanonRows
						@framed={{true}}
						class="exb-readout"
					>
						<CanonSegmented
							aria-label="Format"
							@items={{formats}}
							@selected={{this.format}}
							@onChange={{this.chooseFormat}}
						/>
						<CanonCodeBlock
							class="exb-code"
							@code={{this.output}}
						/>
					</CanonRows>
				</div>
				<div class="exb-rack">
					<div class="exb-wing exb-wing--left">
						{{#each
							this.wings.left
							as |module|
						}}
							<ModuleView
								@module={{module}}
								@variable={{this.variable}}
								@onType={{this.type}}
							>
								{{#if
									(eq
										module.id
										"calculus"
									)
								}}
									<CanonRow
										@title="Variable"
										@form="flush"
										as |titleId|
									>
										<CanonTextCell
											class="exb-variable"
											@value={{this.variable}}
											@onChange={{this.setVariable}}
											maxlength="2"
											aria-labelledby={{titleId}}
										/>
									</CanonRow>
								{{/if}}
							</ModuleView>
						{{/each}}
					</div>
					<div class="exb-wing exb-wing--hub">
						{{#each
							this.wings.hub
							as |module|
						}}
							<ModuleView
								@module={{module}}
								@variable={{this.variable}}
								@onType={{this.type}}
							/>
						{{/each}}
						<CanonRows
							@framed={{true}}
							class="exb-module exb-module--letters"
						>
							<CanonSegmented
								aria-label="Alphabet"
								@items={{alphabetNames}}
								@columns={{letterColumns}}
								@selected={{this.alphabet}}
								@onChange={{this.chooseAlphabet}}
							/>
							<div
								class="exb-keys"
								style={{this.letters.style}}
							>
								<KeyCells
									@cells={{this.letters.cells}}
									@variable={{this.variable}}
									@onType={{this.type}}
								/>
							</div>
						</CanonRows>
					</div>
					<div class="exb-wing exb-wing--right">
						{{#each
							this.wings.right
							as |module|
						}}
							<ModuleView
								@module={{module}}
								@variable={{this.variable}}
								@onType={{this.type}}
							/>
						{{/each}}
						<CanonRows
							@framed={{true}}
							class="exb-module exb-module--matrices"
						>
							<CanonHeading
								@text={{this.matrixTitle}}
							/>
							<div
								class="exb-picker"
								style={{pickerStyle}}
								{{on
									"pointerleave"
									this.unpick
								}}
								{{on
									"focusout"
									this.unpick
								}}
							>
								{{#each
									this.pickerCells
									key="label"
									as |cell|
								}}
									<button
										type="button"
										class="exb-picker-cell
											{{if
												cell.lit
												'exb-picker-cell--lit'
											}}"
										aria-label={{cell.label}}
										{{on
											"pointerenter"
											(fn
												this.pick
												cell.rows
												cell.columns
											)
										}}
										{{on
											"focus"
											(fn
												this.pick
												cell.rows
												cell.columns
											)
										}}
										{{on
											"click"
											(fn
												this.insertMatrix
												cell.rows
												cell.columns
											)
										}}
									></button>
								{{/each}}
							</div>
							<div
								class="exb-keys"
								style={{this.wings.cases.style}}
							>
								<KeyCells
									@cells={{this.wings.cases.cells}}
									@variable={{this.variable}}
									@onType={{this.type}}
								/>
							</div>
						</CanonRows>
					</div>
				</div>
			</:main>
		</CanonSplit>
	</template>
}
