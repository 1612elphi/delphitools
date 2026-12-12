import { launch, visit, check, finish, sleep } from './harness.mjs';

const { browser, page } = await launch({
	viewport: { width: 1440, height: 1000 },
});
const shots = process.env.SHOTS;

const readout = () =>
	page.evaluate(
		() =>
			document.querySelector('.exb-readout .canon-code-block-code')
				?.textContent,
	);
const format = async (name) => {
	await page.evaluate((name) => {
		[...document.querySelectorAll('.exb-readout button')]
			.find((b) => b.textContent.trim() === name)
			.click();
	}, name);
	await sleep(50);
	return readout();
};
const press = (label) =>
	page.evaluate((label) => {
		const key = [
			...document.querySelectorAll('.exb-rack .canon-math-key'),
		].find((b) => b.getAttribute('aria-label') === label);
		if (!key) throw new Error(`no key ${label}`);
		key.click();
	}, label);
const clear = () =>
	page.evaluate(() =>
		[...document.querySelectorAll('.exb-transport .canon-math-key')]
			.at(-1)
			.click(),
	);

await visit(page, '/tools/expression-builder');
await sleep(500);

const rack = await page.evaluate(() => ({
	hubCentred: (() => {
		const hub = document.querySelector('.exb-module--numbers').getBoundingClientRect();
		const rack = document.querySelector('.exb-rack').getBoundingClientRect();
		return Math.abs(hub.left + hub.width / 2 - (rack.left + rack.width / 2)) < 20;
	})(),
	modules: document.querySelectorAll('.exb-module').length,
	blanks: document.querySelectorAll('.exb-blank').length,
	editor: !!document.querySelector('.exb-editor svg'),
	overflow:
		document.querySelector('.exb-rack').scrollWidth >
		document.querySelector('.exb-rack').clientWidth,
}));
check('the rack shows every module', rack.modules === 15, `${rack.modules}`);
check(
	'trig and letters show blanking plates',
	rack.blanks === 12,
	`${rack.blanks}`,
);
check('the editor renders', rack.editor);
check('the number pad sits in the middle', rack.hubCentred);
check('the rack does not overflow sideways', !rack.overflow);

const start = performance.now();
await press('Fraction');
await page.keyboard.type('1');
await page.keyboard.press('ArrowDown');
await page.keyboard.type('x');
await page.keyboard.press('ArrowRight');
await press('≤');
await page.evaluate(() =>
	[...document.querySelectorAll('.exb-module--letters button')]
		.find((b) => b.textContent.trim() === 'αβγ')
		.click(),
);
await sleep(50);
await press('α');
await sleep(50);
const latex = await readout();
console.log(`  input round trip ${(performance.now() - start).toFixed(0)} ms`);
check('LaTeX follows the keys', latex === '\\frac{1}{x} \\le \\alpha', latex);
const typst = await format('Typst');
check('Typst follows the keys', typst === 'frac(1, x) <= alpha', typst);
const mathml = await format('MathML');
check('MathML is a math element', mathml?.startsWith('<math'), mathml);
const text = await format('Text');
check('text is nerdamer syntax', text === '(1)/(x)≤α', text);
await format('LaTeX');

await clear();
await press('∀');
await page.keyboard.type('x');
await press('∈');
await press('ℝ');
await sleep(50);
const sets = await readout();
check('sets and logic reach LaTeX', sets === '\\forall x \\in \\mathbb{R}', sets);
check('sets and logic reach Typst', (await format('Typst')) === 'forall x in RR');
await format('LaTeX');

await clear();
await page.keyboard.type('a_n');
await page.keyboard.press('ArrowRight');
await page.keyboard.type('=');
await page.hover('.exb-picker-cell:nth-child(9)');
const title = await page.evaluate(
	() => document.querySelector('.exb-module--matrices .canon-heading').textContent,
);
check('the picker names the size under the pointer', title === 'Matrix 2×3', title);
await page.click('.exb-picker-cell:nth-child(8)');
await page.keyboard.type('1');
await sleep(50);
const matrix = await readout();
check(
	'subscript and picked matrix reach LaTeX',
	matrix === 'a_{n} = \\begin{pmatrix} 1 & \\square \\\\ \\square & \\square \\end{pmatrix}',
	matrix,
);
await clear();
await page.keyboard.type('"if x');
await sleep(50);
check('quotes open text', (await readout()) === '\\text{if x}', await readout());

await page.keyboard.press('Delete');
check('the Delete key leaves the expression', (await readout()) === '\\text{if x}');

await clear();
await page.keyboard.type('ab');
await page.focus('.exb-rack .canon-math-key');
await page.keyboard.press('Tab');
await page.keyboard.down('Space');
await page.keyboard.up('Space');
await sleep(50);
const spaced = await readout();
check('space presses a key reached by Tab', spaced !== 'a b' && spaced !== 'ab', spaced);

await clear();
await page.click('.exb-rack .canon-math-key');
await page.keyboard.type('a');
await page.keyboard.press('Space');
await page.keyboard.type('b');
await sleep(50);
const clicked = await readout();
check('space types after a clicked key', clicked.endsWith('a b'), clicked);

await clear();
const pi = await page.evaluateHandle(() =>
	[...document.querySelectorAll('.exb-module--numbers .canon-math-key')][0],
);
await pi.click();
await page.keyboard.press('Enter');
await sleep(50);
const entered = await readout();
check('Enter does not repeat a clicked key', entered === '\\pi', entered);

if (shots) {
	await sleep(700);
	for (const [width, height] of [
		[1440, 1000],
		[1024, 1000],
		[420, 900],
	]) {
		await page.setViewport({ width, height });
		await sleep(400);
		await page.screenshot({ path: `${shots}/exb-${width}.png` });
	}
}
await finish(browser);
