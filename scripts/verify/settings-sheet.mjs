// settings sheet: draft, Cancel, Apply, OK, storage-off overlay, phone push
import { check, finish, launch, sleep, visit } from './harness.mjs';

const OPEN = 'dialog.dt-set[open]';

async function openSheet(page) {
	const ms = await page.evaluate(() => {
		const row = [...document.querySelectorAll('#dt-drawer button')].find(
			(b) => b.textContent.trim() === 'Settings',
		);
		if (!row) return -1;
		const start = performance.now();
		row.click();
		// two frames: the frame after the click has painted
		return new Promise((resolve) =>
			requestAnimationFrame(() =>
				requestAnimationFrame(() =>
					resolve(performance.now() - start),
				),
			),
		);
	});
	await page.waitForSelector(OPEN, { timeout: 3000 });
	await sleep(350);
	return ms;
}

const clickText = (page, selector, text) =>
	page.evaluate(
		(selector, text) => {
			const el = [...document.querySelectorAll(selector)].find(
				(e) => e.textContent.trim() === text,
			);
			el?.click();
			return !!el;
		},
		selector,
		text,
	);

const theme = (page) =>
	page.evaluate(() => document.documentElement.dataset.theme ?? 'default');

const closed = (page) =>
	page
		.waitForSelector(OPEN, { hidden: true, timeout: 3000 })
		.then(() => true, () => false);

let browser;
try {
	let page;
	({ browser, page } = await launch());
	await visit(page, '/');

	const ms = await openSheet(page);
	check('opens from the drawer row', ms >= 0);
	check('first paint within 400 ms of the click', ms < 400, `${ms.toFixed(1)} ms`);
	check(
		'Appearance tab selected',
		(await page.$eval('[role="tab"][aria-selected="true"]', (t) => t.textContent.trim())) ===
			'Appearance',
	);

	await page.click('.dt-set-swatch[aria-label="Emma"]');
	check('draft shows the pick', (await page.$eval('.dt-set-swatch[aria-label="Emma"]', (b) => b.getAttribute('aria-checked'))) === 'true');
	check('draft leaves the live theme', (await theme(page)) === 'default');
	await clickText(page, '.dt-set-foot button', 'Cancel');
	check('Cancel closes', await closed(page));
	check('Cancel leaves the theme', (await theme(page)) === 'default');

	await openSheet(page);
	check(
		'reopened sheet shows the live theme',
		(await page.$eval('.dt-set-swatch[aria-label="Delphi"]', (b) => b.getAttribute('aria-checked'))) === 'true',
	);
	await page.click('.dt-set-swatch[aria-label="Emma"]');
	await clickText(page, '.dt-set-foot button', 'Apply');
	await sleep(100);
	check('Apply changes the theme', (await theme(page)) === 'emma');
	check('Apply keeps the sheet open', !!(await page.$(OPEN)));
	check(
		'Apply writes localStorage',
		(await page.evaluate(() => localStorage.getItem('dt:settings') ?? '')).includes('"emma"'),
	);

	await clickText(page, '[role="tab"]', 'System');
	check(
		'back-row tab comes to the front',
		await page.$eval('[role="tab"][aria-selected="true"]', (t) => !t.parentElement.classList.contains('is-back')),
	);
	await page.keyboard.press('Escape');
	check('Escape closes', await closed(page));
	check('Escape keeps applied changes', (await theme(page)) === 'emma');

	await openSheet(page);
	await page.click('.dt-set-swatch[aria-label="Delphi"]');
	await clickText(page, '.dt-set-foot button', 'OK');
	check('OK closes', await closed(page));
	check('OK changes the theme', (await theme(page)) === 'default');
	await browser.close();

	// no ls-allowed: storage off
	({ browser, page } = await launch({ storage: false }));
	await visit(page, '/');
	await openSheet(page);
	check('overlay shows without ls-allowed', !!(await page.$('.dt-set-off')));
	check('panel is inert under the overlay', await page.$eval('.dt-set-body', (b) => b.inert));
	await clickText(page, '.dt-set-off button', 'Enable LocalStorage');
	await sleep(100);
	check('Enable removes the overlay', !(await page.$('.dt-set-off')));
	check('Enable sets ls-allowed', (await page.evaluate(() => localStorage.getItem('ls-allowed'))) === 'true');
	await browser.close();

	// phone
	({ browser, page } = await launch({ viewport: { width: 390, height: 844 } }));
	await visit(page, '/');
	await page.evaluate(() => {
		const toggle = document.querySelector('[aria-controls="dt-drawer"]');
		toggle?.click();
	});
	await sleep(400);
	await openSheet(page);
	check('phone opens a bottom sheet', !!(await page.$('dialog.dt-set--phone[open]')));
	check('phone lists nine sections', (await page.$$('.dt-set-nav-row')).length === 9);
	await clickText(page, '.dt-set-nav-row', 'Colour');
	await sleep(100);
	check('section pushes in', (await page.$eval('.dt-set-panel', (p) => p.textContent)).includes('Primary notation'));
	await clickText(page, '.dt-set-go-title', 'Saved palettes');
	await sleep(100);
	check('sub-view pushes in', !!(await page.$('.dt-set-empty, .dt-set-palette')));
	await page.click('.dt-set-back');
	await sleep(100);
	check('back returns to the section', (await page.$eval('.dt-set-panel', (p) => p.textContent)).includes('Primary notation'));
	await page.click('.dt-set-back');
	await sleep(100);
	check('back returns to the sections', (await page.$$('.dt-set-nav-row')).length === 9);
} catch (e) {
	check('harness ran', false, e.message);
} finally {
	await finish(browser);
}
