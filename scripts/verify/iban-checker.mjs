// wiring only; needs dev server

import { BASE, launch, visit, check, finish, sleep } from './harness.mjs';

const { browser, page } = await launch();
await page
	.browserContext()
	.overridePermissions(BASE, [
		'clipboard-read',
		'clipboard-write',
		'clipboard-sanitized-write',
	]);

const type = async (value) => {
	await page.evaluate((v) => {
		const el = document.querySelector('.ib-input');
		const setter = Object.getOwnPropertyDescriptor(
			HTMLInputElement.prototype,
			'value',
		).set;
		setter.call(el, v);
		el.dispatchEvent(new Event('input', { bubbles: true }));
	}, value);
	await sleep(150);
};

const snapshot = () =>
	page.evaluate(() => {
		const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
		return {
			status: text(document.querySelector('.ib-picture-head .canon-status') ?? { textContent: '' }),
			parts: [...document.querySelectorAll('.ib-picture > .ib-strip .ib-segment')].map((el) => el.title),
			failed: [...document.querySelectorAll('.ib-picture > .ib-strip .ib-part--failed')].map((el) => el.title),
			tiles: Object.fromEntries(
				[...document.querySelectorAll('.canon-tile, .canon-tiles > *')].map((el) => [text(el.firstElementChild ?? el), text(el.lastElementChild ?? el)]),
			),
			main: text(document.querySelector('.canon-split-main')),
			banks: [...document.querySelectorAll('.ib-bank')].map(text),
		};
	});

await visit(page, '/tools/iban-checker');
check(
	'the split fills the sheet',
	await page.evaluate(
		() =>
			document.querySelector('.dt-canon-tool').getBoundingClientRect().height ===
			document.querySelector('.iban-checker').getBoundingClientRect().height,
	),
);
check(
	'the input sits in the picture and is named',
	await page.evaluate(() => {
		const area = document.querySelector('.ib-input');
		return document.querySelector('.canon-split-sidebar').contains(area) && area.getAttribute('aria-label') === 'IBAN or BIC';
	}),
);

const t0 = Date.now();
await type('de89 3704 0044 0532 0130 00');
let s = await snapshot();
check('valid IBAN: answered within 400 ms of input', Date.now() - t0 < 400 + 150, `${Date.now() - t0} ms`);
check('valid IBAN: status reads Valid', s.status === 'Valid', s.status);
check(
	'valid IBAN: four parts in the strip',
	JSON.stringify(s.parts) === JSON.stringify(['Country', 'Check digits', 'Bank code', 'Account']),
	JSON.stringify(s.parts),
);
const edges = (spans) =>
	page.evaluate((spans) => {
		const input = document.querySelector('.ib-input');
		const cs = getComputedStyle(input);
		const ctx = document.createElement('canvas').getContext('2d');
		ctx.font = `${cs.fontSize} ${cs.fontFamily}`;
		const left = input.getBoundingClientRect().left + parseFloat(cs.paddingLeft);
		const x = (n) => left + ctx.measureText(input.value.slice(0, n)).width;
		return [...document.querySelectorAll('.ib-picture > .ib-strip .ib-segment')].map((el, i) => {
			const r = el.getBoundingClientRect();
			return Math.max(Math.abs(r.left - x(spans[i][0])), Math.abs(r.right - x(spans[i][1])));
		});
	}, spans);
let off = await edges([[0, 2], [2, 4], [5, 14], [15, 27]]);
check('strip: each part sits over its characters', off.every((d) => d < 1), JSON.stringify(off));
await page.waitForFunction(() => document.querySelector('.canon-split-main').textContent.includes('COBADEFFXXX'), { timeout: 5000 }).catch(() => {});
s = await snapshot();
check('German IBAN: the bank table gives the BIC', s.main.includes('COBADEFFXXX') && s.main.includes('Köln'), s.main.slice(0, 200));
check('formats: electronic and print', s.main.includes('DE89370400440532013000') && s.main.includes('DE89 3704 0044 0532 0130 00'));

await page.evaluate(() => [...document.querySelectorAll('.ib-format button')][0].click());
await sleep(200);
check('copy: the electronic form reaches the clipboard', (await page.evaluate(() => navigator.clipboard.readText())) === 'DE89370400440532013000');

const copyRow = async (title) => {
	await page.evaluate((t) => {
		const row = [...document.querySelectorAll('.ib-format')].find((el) => el.textContent.includes(t));
		row?.querySelector('button')?.click();
	}, title);
	await sleep(200);
	return page.evaluate(() => navigator.clipboard.readText());
};
const bicOff = await page.evaluate(() => {
	const line = document.querySelector('.ib-drop .ib-line');
	if (!line) return null;
	const cs = getComputedStyle(line);
	const ctx = document.createElement('canvas').getContext('2d');
	ctx.font = `${cs.fontSize} ${cs.fontFamily}`;
	const left = line.getBoundingClientRect().left + parseFloat(cs.paddingLeft);
	const x = (n) => left + ctx.measureText(line.textContent.slice(0, n)).width;
	const spans = [[0, 4], [4, 6], [6, 8], [8, 11]];
	return [...document.querySelectorAll('.ib-drop .ib-segment')].map((el, i) => {
		const r = el.getBoundingClientRect();
		return Math.max(Math.abs(r.left - x(spans[i][0])), Math.abs(r.right - x(spans[i][1])));
	});
});
check('valid IBAN: the BIC drops down with its bars lined up', bicOff?.length === 4 && bicOff.every((d) => d < 1), JSON.stringify(bicOff));
check('copy: the looked-up BIC reaches the clipboard', (await copyRow('BIC')) === 'COBADEFFXXX');

await type('DE12 3704 0044 0532 0130 00');
s = await snapshot();
check('wrong check digits: named, and the right ones given', s.status === 'Wrong check digits' && s.main.includes('12 → 89'), s.status);
check('wrong check digits: no BIC drops down', !(await page.$('.ib-drop')));
check('wrong check digits: only the check part is marked failed', s.failed.join() === 'Check digits', JSON.stringify(s.failed));

await type('COBADEFFXXX');
await sleep(200);
s = await snapshot();
check('BIC: valid, head office, banks listed', s.status === 'Valid' && s.main.includes('Head office') && s.banks.length > 1, `${s.status} ${s.banks.length}`);
check('BIC: the typed BIC copies', (await copyRow('BIC')) === 'COBADEFFXXX');

await type('Sparkasse Karlsruhe');
await sleep(200);
s = await snapshot();
check('search: finds the bank by name', s.banks.some((b) => b.includes('66050101') && b.includes('KARSDE66XXX')), JSON.stringify(s.banks));

await type('BNPAFRPPXXX');
await sleep(300);
s = await snapshot();
check('foreign BIC: valid, no bank list', s.status === 'Valid' && !s.main.includes('No matches') && s.banks.length === 0, `${s.status} ${s.main.slice(0, 80)}`);

await type('postbank');
await sleep(200);
s = await snapshot();
check('search: a lower-case name shaped like a BIC still searches', s.banks.length > 0 && s.status === '', `${s.status} ${s.banks.length}`);

await type('Postbank');
await sleep(200);
s = await snapshot();
check('search: a name shaped like a BIC still searches', s.banks.length > 0 && s.status === '', `${s.status} ${s.banks.length}`);

await type('');
s = await snapshot();
check('empty: the empty row, no parts', s.parts.length === 0 && s.main === 'Paste an IBAN', s.main);

await page.setViewport({ width: 390, height: 844 });
await visit(page, '/tools/iban-checker?ibText=FR1420041010050500013M02606');
check(
	'phone: no horizontal scroll',
	await page.evaluate(() => document.querySelector('.dt-main').scrollWidth <= document.querySelector('.dt-main').clientWidth),
);
off = await edges([[0, 2], [2, 4], [4, 9], [9, 14], [14, 27]]);
check('phone: the strip still lines up', off.every((d) => d < 1), JSON.stringify(off));
check(
	'phone: the canvas fits the picture',
	await page.evaluate(() => {
		const canvas = document.querySelector('.canon-split-sidebar .canon-canvas').getBoundingClientRect().height;
		const picture = document.querySelector('.ib-picture').getBoundingClientRect().height;
		return Math.abs(canvas - picture - 2) < 2;
	}),
);
check('query flag: ibText fills the input', (await page.$eval('.ib-input', (el) => el.value)) === 'FR1420041010050500013M02606');

await finish({ close: () => browser.close() });
