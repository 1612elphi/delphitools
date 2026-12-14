// Favourites, Recent and Settings rows in the drawer; tool-bar star; shortcut sheet.
import { BASE, check, finish, launch, sleep, visit } from './harness.mjs';

const { browser, page } = await launch({ viewport: { width: 1200, height: 900 } });
await page.evaluateOnNewDocument(() => {
	try {
		localStorage.setItem('ls-allowed', 'true');
	} catch {
		// opaque origin
	}
});
await page.goto(BASE);
// recents are off by default
await page.evaluate(() =>
	localStorage.setItem(
		'dt:settings',
		JSON.stringify({ v: 1, values: { 'drawer.recentsCount': 5 } }),
	),
);

// tool names of a first-level group, by heading text
const group = (title) =>
	page.evaluate((title) => {
		const pane = document.querySelector('.dt-nav-pane');
		const heading = [...pane.querySelectorAll('.canon-heading')].find(
			(h) => h.textContent.trim() === title,
		);
		const names = [];
		for (let el = heading?.nextElementSibling; el; el = el.nextElementSibling) {
			if (el.matches('.dt-nav-detail')) continue;
			if (!el.matches('.dt-fav-row, .canon-sidebar-row')) break;
			names.push({
				name: el.querySelector('.canon-sidebar-row-title').textContent.trim(),
				star: !!el.querySelector('.dt-star.is-on'),
			});
		}
		return heading ? names : null;
	}, title);

const paneStar = (name) =>
	page.evaluateHandle(
		(name) =>
			[...document.querySelectorAll('.dt-star-row')]
				.find((r) => r.querySelector('.canon-sidebar-row-title').textContent.trim() === name)
				?.querySelector('.dt-star'),
		name,
	);

const back = async () => {
	await page.click('.dt-nav-back');
	await sleep(500);
};

await visit(page, '/tools/json-formatter');
await visit(page, '/tools/regex-tester');

// the route category pane is open on a tool page; go to the first level
await back();
const recent = await group('Recent');
check(
	'Recent lists visited tools, newest first',
	recent?.[0]?.name === 'Regex Tester' && recent?.[1]?.name === 'JSON Formatter',
	JSON.stringify(recent),
);
check('no Favourites group before starring', (await group('Favourites')) === null);

await page.click('.dt-nav-drill[data-category="colour"]');
await sleep(500);
const star = await paneStar('Contrast Checker');
check(
	'pane star starts unpressed',
	(await star.evaluate((b) => b?.getAttribute('aria-pressed'))) === 'false',
);
await star.evaluate((b) => b.click());
await sleep(100);
check(
	'pane star pressed after click',
	(await star.evaluate((b) => b.getAttribute('aria-pressed'))) === 'true',
);
await back();
const favs = await group('Favourites');
check(
	'starred tool in Favourites with a filled star',
	favs?.length === 1 && favs[0].name === 'Contrast Checker' && favs[0].star,
	JSON.stringify(favs),
);
check(
	'Favourites heading shows the count',
	(await page.$eval('.dt-nav-group[data-count]', (h) => h.dataset.count)) === '1',
);

// tool-bar star follows the drawer and drives it
await visit(page, '/tools/contrast-checker');
check(
	'tool-bar star pressed for a favourite',
	(await page.$eval('.dt-bar > .dt-star', (b) => b.getAttribute('aria-pressed'))) === 'true',
);
await page.click('.dt-bar > .dt-star');
await sleep(100);
check(
	'tool-bar unstar clears the pane star',
	(await (await paneStar('Contrast Checker')).evaluate((b) => b.getAttribute('aria-pressed'))) ===
		'false',
);
await back();
check('unstar removes the Favourites group', (await group('Favourites')) === null);
await page.click('.dt-bar > .dt-star');
await sleep(100);
check('tool-bar star adds the favourite', (await group('Favourites'))?.[0]?.name === 'Contrast Checker');

// where the Favourites heading sits among the first-level rows
const placement = () =>
	page.evaluate(() => {
		const rows = [...document.querySelector('.dt-nav-pane').children];
		const at = (fn) => rows.findIndex(fn);
		const text = (el) => el.textContent.trim();
		const fav = at((el) => el.matches('.canon-heading') && text(el) === 'Favourites');
		const recent = at((el) => el.matches('.canon-heading') && text(el) === 'Recent');
		const firstSuite = at((el) => el.matches('.dt-suite-row'));
		const brand = at((el) => el.matches('.canon-heading') && text(el) === 'delphitools');
		const lastCategory = rows.slice(0, brand).findLastIndex((el) => el.matches('.dt-nav-drill'));
		return { fav, recent, firstSuite, lastCategory, brand };
	});
const top = await placement();
check(
	'top: groups first, above the suite rows',
	top.fav === 0 && top.recent > top.fav && top.recent < top.firstSuite,
	JSON.stringify(top),
);
await page.evaluate(() => {
	const s = JSON.parse(localStorage.getItem('dt:settings'));
	s.values['drawer.favouritesPosition'] = 'bottom';
	localStorage.setItem('dt:settings', JSON.stringify(s));
});
await visit(page, '/');
const bottom = await placement();
check(
	'bottom: groups after the last category row, before the delphitools heading',
	bottom.fav === bottom.lastCategory + 1 && bottom.recent > bottom.fav && bottom.recent < bottom.brand,
	JSON.stringify(bottom),
);

// settings row
const settingsRow = await page.evaluateHandle(() =>
	[...document.querySelectorAll('.dt-nav-pane .canon-sidebar-row')].find(
		(r) => r.textContent.trim() === 'Settings',
	),
);
await settingsRow.evaluate((r) => r.click());
await sleep(500);
check(
	'Settings row opens the settings pane',
	await page.evaluate(() => [...document.querySelectorAll('dialog[open]')].some((d) => !d.matches('.dt-shortcuts'))),
);
await page.keyboard.press('Escape');
await sleep(500);

// shortcut sheet
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.type('?');
await sleep(400);
check('? opens the shortcut sheet', !!(await page.$('dialog.dt-shortcuts[open]')));
const rows = await page.$$eval('.dt-shortcuts-row', (r) => r.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
check('sheet lists search, close and itself', rows.length === 3, JSON.stringify(rows));
await page.keyboard.press('Escape');
await sleep(400);
check('Esc closes the shortcut sheet', !(await page.$('dialog.dt-shortcuts')));

await page.focus('.dt-search-input');
await page.keyboard.type('?');
await sleep(300);
check('? in a text field types', !(await page.$('dialog.dt-shortcuts')));

await page.evaluate(() => localStorage.removeItem('dt:settings'));
await finish(browser);
