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
await page.evaluateOnNewDocument(() => {
	try {
		localStorage.setItem('ls-allowed', 'true');
	} catch {}
});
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
			// root content without the drilled pane; Recent grows with visits
			rootContent: [...(panes[0]?.children ?? [])].reduce(
				(sum, el) => sum + el.getBoundingClientRect().height,
				// flex row-gap between children
				Math.max(0, (panes[0]?.children.length ?? 0) - 1) *
					(parseFloat(getComputedStyle(panes[0] ?? document.body).rowGap) || 0),
			),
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
	`${Math.round(s.rowsHeight)} px, root content ${Math.round(s.rootContent)} px`,
	s.rowsHeight < s.rootContent + 40,
);
await page.screenshot({ path: '/tmp/dt-sidebar-root.png' });

await clickText('.dt-nav-drill .canon-sidebar-row-title', 'Colour');
await sleep(400);
s = await state();
check('drill into Colour', s.back, s.drilled && s.back === 'Colour');
const onScreen = await page.evaluate(() => ({
	scrollLeft: document.querySelector('.dt-nav-slide').scrollLeft,
	backX: Math.round(
		document.querySelector('.dt-nav-back').getBoundingClientRect().x,
	),
}));
check(
	'the tools pane stays on screen after the drill',
	JSON.stringify(onScreen),
	onScreen.scrollLeft === 0 && onScreen.backX === 0,
);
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

// settings checks: each writes dt:settings, loads, then clears it
const withSettings = async (values, path = '/workflows') => {
	await page.evaluate(
		(v) =>
			localStorage.setItem(
				'dt:settings',
				JSON.stringify({ v: 1, values: v }),
			),
		values,
	);
	await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle0' });
	await sleep(400);
};
const clearSettings = () =>
	page.evaluate(() => localStorage.removeItem('dt:settings'));

await withSettings({});
const other = await browser.newPage();
await other.goto(`${BASE}/privacy`, { waitUntil: 'networkidle0' });
await other.evaluate(() =>
	localStorage.setItem(
		'dt:settings',
		JSON.stringify({
			v: 1,
			values: {
				'appearance.theme': 'emma',
				'appearance.monoFont': 'system',
			},
		}),
	),
);
await sleep(300);
const root = await page.evaluate(() => ({
	...document.documentElement.dataset,
}));
check(
	'theme and mono font apply from another tab without reload',
	JSON.stringify(root),
	root.theme === 'emma' && root.mono === 'system',
);
await other.close();
await clearSettings();

await withSettings({ 'drawer.categoryOrder': ['pdf', 'nope', 'colour'] });
const order = await page.evaluate(() =>
	[
		...document.querySelectorAll(
			'.dt-nav-pane:first-child .dt-nav-drill',
		),
	].map((r) => r.dataset.category),
);
check(
	'category order applied in the drawer',
	order.slice(0, 3).join(' '),
	order[0] === 'pdf' && order[1] === 'colour' && order.length === 12,
);
await clearSettings();

await withSettings({ 'drawer.showExperiments': false });
const experimentsRow = await page.evaluate(() =>
	[...document.querySelectorAll('.canon-sidebar-row-title')].some(
		(e) => e.textContent.trim() === 'Experiments',
	),
);
await page.type('.dt-search-input', 'rhyme');
await sleep(300);
const rhyme = await page.evaluate(
	() => document.querySelectorAll('.dt-nav-empty').length,
);
check(
	'showExperiments=false hides the row and search results',
	`row ${experimentsRow}, empty ${rhyme}`,
	!experimentsRow && rhyme === 1,
);
await page.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
await sleep(400);
const homeLinks = () =>
	page.$$eval('.dt-omni-shortcuts a', (as) =>
		as.map((a) => a.textContent.trim()),
	);
const hiddenLinks = await homeLinks();
check(
	'showExperiments=false hides the home Experiments link',
	hiddenLinks.join(' '),
	hiddenLinks.length === 1 && hiddenLinks[0] === 'Workflows',
);
await clearSettings();
await page.reload({ waitUntil: 'networkidle0' });
await sleep(400);
check(
	'home Experiments link shown by default',
	(await homeLinks()).join(' '),
	(await homeLinks()).includes('Experiments'),
);

await withSettings({ 'appearance.heroArt': 'olive' }, '/');
const pinned = await page.$eval('.dt-hero-art', (img) =>
	img.getAttribute('src'),
);
check('heroArt pins the piece', pinned, pinned === '/heroes/olive.webp');
check(
	'header pills shown by default',
	'',
	!!(await page.$('.dt-hero-pills .dt-hero-link')),
);
await clearSettings();

await withSettings({ 'appearance.hideHeroArt': true }, '/');
const bare = await page.evaluate(() => ({
	art: !!document.querySelector('.dt-hero-art'),
	bar: !!document.querySelector('.dt-omni-artbar'),
	pills: !!document.querySelector('.dt-hero-pills'),
	pattern: !!document.querySelector('.dt-hero-pattern'),
	heading: !!document.querySelector('.dt-hero h1'),
	omni: !!document.querySelector('.dt-omni'),
}));
check(
	'hideHeroArt drops the whole header: art, pattern, pills, artist bar',
	JSON.stringify(bare),
	!bare.art && !bare.bar && !bare.pills && !bare.pattern && bare.heading && bare.omni,
);
await clearSettings();

const searchFocused = () =>
	page.evaluate(
		() =>
			document.activeElement?.classList.contains(
				'dt-search-input',
			) ?? false,
	);
const blur = () =>
	page.evaluate(() => {
		document.activeElement?.blur();
	});

await withSettings({ 'drawer.searchShortcut': '/' });
await blur();
await page.keyboard.press('Slash');
await sleep(200);
const slash = await searchFocused();
const slashTyped = await page.$eval('.dt-search-input', (i) => i.value);
check(
	"searchShortcut '/' focuses search",
	`${slash} value ${JSON.stringify(slashTyped)}`,
	slash && slashTyped === '',
);
await clearSettings();

await withSettings({ 'drawer.searchShortcut': 'off' });
await blur();
await page.keyboard.down('Meta');
await page.keyboard.press('KeyK');
await page.keyboard.up('Meta');
await page.keyboard.down('Control');
await page.keyboard.press('KeyK');
await page.keyboard.up('Control');
await page.keyboard.press('Slash');
await sleep(200);
const off = await searchFocused();
const kbd = await page.$('.dt-search-key');
check(
	"searchShortcut 'off' ignores mod+k and /",
	`focused ${off}, kbd ${!!kbd}`,
	!off && !kbd,
);
await clearSettings();

await withSettings(
	{
		'drawer.favouriteShortcuts': true,
		'drawer.favourites': ['qr-genny'],
	},
	'/errata',
);
await blur();
await page.keyboard.down('Alt');
await page.keyboard.press('Digit1');
await page.keyboard.up('Alt');
await sleep(800);
const favPath = await page.evaluate(() => location.pathname);
check(
	'Alt+1 opens favourite 1 on a bare route',
	favPath,
	favPath === '/tools/qr-genny',
);
await clearSettings();

// storage gate (decision 17): a fresh profile has no ls-allowed
const gatedContext = await browser.createBrowserContext();
const gated = await gatedContext.newPage();
const gatedKeys = () => gated.evaluate(() => Object.keys(localStorage).sort());
await gated.goto(`${BASE}/tools/qr-genny`, { waitUntil: 'networkidle0' });
await sleep(400);
const recents = () =>
	gated.evaluate(
		() =>
			JSON.parse(localStorage.getItem('dt:settings') ?? '{}').values?.[
				'drawer.recents'
			],
	);
const before = await gatedKeys();
check(
	'no ls-allowed: a recorded recent writes nothing to localStorage',
	JSON.stringify(before),
	before.length === 0,
);
const enabler = await gatedContext.newPage();
await enabler.goto(`${BASE}/privacy`, { waitUntil: 'networkidle0' });
await enabler.evaluate(() => localStorage.setItem('ls-allowed', 'true'));
await sleep(300);
const enabled = await recents();
check(
	'enabling in another tab writes this visit\'s settings',
	JSON.stringify(enabled),
	enabled?.[0] === 'qr-genny',
);
await gated.goto(`${BASE}/tools/json-formatter`, { waitUntil: 'networkidle0' });
await sleep(400);
await gated.reload({ waitUntil: 'networkidle0' });
await sleep(400);
const kept = await recents();
check(
	'after enabling, settings persist across a reload',
	JSON.stringify(kept),
	kept?.[0] === 'json-formatter' && kept?.[1] === 'qr-genny',
);
await gatedContext.close();

await browser.close();
console.log(failures ? 'FAILURES' : 'ALL PASS');
process.exit(failures ? 1 : 0);
