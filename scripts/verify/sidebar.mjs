import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (label, detail, ok) => {
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}  [${detail}]`);
	if (!ok) failures++;
};

const browser = await puppeteer.launch({
	executablePath:
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	headless: 'new',
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 900 });

const state = () =>
	page.evaluate(() => {
		const panes = [...document.querySelectorAll('.dt-nav-pane')];
		const track = document.querySelector('.dt-nav-track');
		const rows = document.querySelector('.canon-sidebar-rows');
		return {
			drilled: track?.classList.contains('is-drilled') ?? null,
			gone: panes.map((p) => getComputedStyle(p).visibility === 'hidden'),
			back: document
				.querySelector('.dt-nav-back .canon-sidebar-row-title')
				?.textContent.trim(),
			current: document
				.querySelector(
					'.dt-nav-pane:not([inert]) [aria-current="page"] .canon-sidebar-row-title',
				)
				?.textContent.trim(),
			drills: [
				...document.querySelectorAll(
					'.dt-nav-pane:first-child .dt-nav-drill',
				),
			].map((r) => r.textContent.trim()),
			rowsHeight: rows?.getBoundingClientRect().height ?? 0,
			headings: document.querySelectorAll('.canon-sidebar .canon-heading')
				.length,
			suites: document.querySelectorAll('.dt-suite-row').length,
			path: location.pathname,
		};
	});

const clickText = (selector, text) =>
	page.evaluate(
		(sel, t) => {
			const el = [...document.querySelectorAll(sel)].find(
				(e) => e.textContent.trim() === t,
			);
			el?.click();
			return !!el;
		},
		selector,
		text,
	);

await page.goto(`${BASE}/tools/image-compressor`, {
	waitUntil: 'networkidle0',
});
await sleep(400);
let s = await state();
check('tool page opens its category', s.back, s.back === 'Images & Assets');
check('current tool selected', s.current, s.current === 'Image Compressor');
check('root pane collapsed', JSON.stringify(s.gone), s.gone[0] && !s.gone[1]);
check('three suite rows', s.suites, s.suites === 3);

const t0 = Date.now();
await clickText('.dt-nav-back', 'Images & Assets');
await page.waitForFunction(() =>
	getComputedStyle(document.querySelectorAll('.dt-nav-pane')[1]).visibility === 'hidden',
);
const settleMs = Date.now() - t0;
s = await state();
check('back settles under 400 ms', `${settleMs} ms`, settleMs < 400);
check('root lists 12 drill rows', s.drills.length, s.drills.length === 12);
check('url unchanged by back', s.path, s.path === '/tools/image-compressor');
check(
	'root height is root rows only',
	`${Math.round(s.rowsHeight)} px`,
	s.rowsHeight < 21 * 34 + 40,
);
await page.screenshot({ path: '/tmp/dt-sidebar-root.png' });

await clickText('.dt-nav-drill .canon-sidebar-row-title', 'Colour');
await sleep(400);
s = await state();
check('drill into Colour', s.back, s.drilled && s.back === 'Colour');
await page.screenshot({ path: '/tmp/dt-sidebar-colour.png' });

await clickText('.dt-nav-pane .canon-sidebar-row-title', 'Contrast Checker');
await sleep(600);
s = await state();
check(
	'tool click navigates, pane stays',
	`${s.path} ${s.back}`,
	s.path === '/tools/contrast-checker' && s.back === 'Colour',
);

await page.click('.dt-brand');
await sleep(600);
s = await state();
check('home shows root', JSON.stringify(s.gone), s.drilled === false);

await page.type('.dt-search-input', 'pdf');
await sleep(300);
s = await state();
check(
	'search lists headed results',
	`${s.headings} headings, track ${s.drilled}`,
	s.drilled === null && s.headings > 0,
);
await page.click('.dt-search-clear');

// track mounts already drilled
await page.type('.dt-search-input', 'regex');
await sleep(300);
await clickText('.canon-sidebar-row-title', 'Regex Tester');
await sleep(600);
await page.click('.dt-search-clear');
await sleep(500);
s = await state();
check(
	'mounted drilled, root collapsed',
	`${s.back} ${JSON.stringify(s.gone)} ${Math.round(s.rowsHeight)} px`,
	s.back === 'Dev Tools' && s.gone[0] && s.rowsHeight < 12 * 34 + 40,
);

await page.focus('.dt-nav-back');
await page.keyboard.press('Enter');
await sleep(400);
let focused = await page.evaluate(() => document.activeElement?.dataset.category);
check('back focuses the opening row', focused, focused === 'dev-tools');
await page.keyboard.press('Enter');
await sleep(400);
focused = await page.evaluate(() =>
	document.activeElement?.classList.contains('dt-nav-back'),
);
check('opening focuses the back row', focused, focused === true);

await page.type('.dt-search-input', 'substrata');
await sleep(300);
const found = await page.evaluate(() =>
	[...document.querySelectorAll('.dt-suite-row')].map((r) => r.textContent.trim()),
);
check('search finds a suite', JSON.stringify(found), found.length === 1 && found[0] === 'Substrata');
await page.click('.dt-search-clear');

await clickText('.dt-suite-row', 'Errata');
await sleep(800);
const path = await page.evaluate(() => location.pathname);
check('suite row navigates', path, path === '/errata');

await browser.close();
console.log(failures ? 'FAILURES' : 'ALL PASS');
process.exit(failures ? 1 : 0);
