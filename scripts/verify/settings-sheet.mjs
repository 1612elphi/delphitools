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

	check('no Apply button', !(await page.$$eval('.dt-set-foot button', (bs) => bs.some((x) => x.textContent.trim() === 'Apply'))));
	// click to the second frame after the theme attribute changes
	const themeMs = await page.evaluate(
		() =>
			new Promise((resolve) => {
				const start = performance.now();
				document.querySelector('.dt-set-swatch[aria-label="Emma"]').click();
				requestAnimationFrame(() =>
					requestAnimationFrame(() =>
						resolve(document.documentElement.dataset.theme === 'emma' ? performance.now() - start : -1),
					),
				);
			}),
	);
	check('a theme pick shows live', themeMs >= 0, `theme ${await theme(page)}`);
	check('live theme repaints within 400 ms', themeMs >= 0 && themeMs < 400, `${themeMs.toFixed(1)} ms`);
	await clickText(page, '.dt-set-foot button', 'Cancel');
	check('Cancel closes', await closed(page));
	check('Cancel restores the theme', (await theme(page)) === 'default');

	await openSheet(page);
	await page.click('.dt-set-swatch[aria-label="Emma"]');
	await clickText(page, '[role="tab"]', 'System');
	check(
		'back-row tab comes to the front',
		await page.$eval('[role="tab"][aria-selected="true"]', (t) => !t.parentElement.classList.contains('is-back')),
	);
	await page.keyboard.press('Escape');
	check('Escape closes', await closed(page));
	check('Escape restores the theme', (await theme(page)) === 'default');

	await openSheet(page);
	await page.click('.dt-set-swatch[aria-label="Emma"]');
	await clickText(page, '.dt-set-foot button', 'OK');
	check('OK closes', await closed(page));
	check('OK keeps the theme', (await theme(page)) === 'emma');
	await page.reload({ waitUntil: 'networkidle2' });
	await sleep(300);
	check('OK keeps the theme after a reload', (await theme(page)) === 'emma');
	await openSheet(page);
	await page.click('.dt-set-swatch[aria-label="Delphi"]');
	await clickText(page, '.dt-set-foot button', 'OK');
	await closed(page);

	// Remember inputs off waits for OK; Cancel keeps stored inputs
	await page.evaluate(() => localStorage.setItem('dt:input:harness-tool', 'kept'));
	await openSheet(page);
	await clickText(page, '[role="tab"]', 'Privacy & data');
	await sleep(150);
	await page.evaluate(() =>
		[...document.querySelectorAll('.canon-row')]
			.find((r) => r.querySelector('.canon-row-title')?.textContent.trim() === 'Remember inputs')
			.querySelector('[role="switch"]')
			.click(),
	);
	const storedInput = () => page.evaluate(() => localStorage.getItem('dt:input:harness-tool'));
	check('inputs stay while the sheet is open', (await storedInput()) === 'kept');
	await clickText(page, '.dt-set-foot button', 'Cancel');
	await closed(page);
	check('Remember inputs off + Cancel keeps stored inputs', (await storedInput()) === 'kept');
	await page.evaluate(() => localStorage.removeItem('dt:input:harness-tool'));
	// kit controls: sliders step by key, menus pick, both paint within 400 ms
	await openSheet(page);
	await clickText(page, '[role="tab"]', 'Tools');
	await sleep(150);
	const slider = '.canon-row:has(.canon-row-title) [role="slider"]';
	const mantissa = await page.evaluateHandle(() =>
		[...document.querySelectorAll('.canon-row')]
			.find((r) => r.querySelector('.canon-row-title')?.textContent.trim() === 'Mantissa')
			?.querySelector('[role="slider"]'),
	);
	check('Mantissa is a slider', !!(await mantissa.asElement()));
	const chips = (title) =>
		page.evaluate((title) => {
			const row = [...document.querySelectorAll('.canon-row, .dt-set-go')].find(
				(r) => r.querySelector('.canon-row-title, .dt-set-go-title')?.textContent.trim() === title,
			);
			return [...(row?.querySelectorAll('.dt-set-chip') ?? [])].map((c) => [c.textContent.trim(), !!c.querySelector('svg')]);
		}, title);
	const qr = await chips('QR style');
	check('QR style shows the QR Generator chip', qr.length === 1 && qr[0][0] === 'QR Generator' && qr[0][1], JSON.stringify(qr));
	const angle = await chips('Angle unit');
	check(
		'Angle unit shows a chip per calculator',
		JSON.stringify(angle.map((c) => c[0])) === JSON.stringify(['Scientific Calculator', 'Graph Calculator']),
		JSON.stringify(angle),
	);
	check('Code ligatures has no chip', (await chips('Code ligatures')).length === 0);
	check('Mantissa shows Auto', (await mantissa.evaluate((el) => el.getAttribute('aria-valuetext'))) === 'Auto');
	await mantissa.evaluate((el) => el.focus());
	const keyMs = await mantissa.evaluate(
		(el) =>
			new Promise((resolve) => {
				const start = performance.now();
				el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
				requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - start)));
			}),
	);
	check('arrow key steps the slider', (await mantissa.evaluate((el) => el.getAttribute('aria-valuetext'))) === '1');
	check('slider step paints within 400 ms', keyMs < 400, `${keyMs.toFixed(1)} ms`);
	const box = await page.$eval(slider, (el) => {
		const r = el.querySelector('.canon-slider-track').getBoundingClientRect();
		return { x: r.x, y: r.y + r.height / 2, w: r.width };
	});
	const dragStart = Date.now();
	await page.mouse.move(box.x + 4, box.y);
	await page.mouse.down();
	await page.mouse.move(box.x + box.w * 0.6, box.y, { steps: 8 });
	await page.mouse.up();
	const dragMs = (Date.now() - dragStart) / 9;
	check('slider drag moves per step within 400 ms', dragMs < 400, `${dragMs.toFixed(1)} ms per move`);
	const menu = await page.evaluateHandle(() =>
		[...document.querySelectorAll('.canon-row')]
			.find((r) => r.querySelector('.canon-row-title')?.textContent.trim() === 'Timecode rate')
			?.querySelector('select'),
	);
	check('Timecode rate is a kit menu cell', !!(await menu.asElement()) && (await menu.evaluate((el) => el.closest('.canon-menu-cell') !== null)));
	const menuMs = await menu.evaluate(
		(el) =>
			new Promise((resolve) => {
				const start = performance.now();
				el.value = el.options[1].value;
				el.dispatchEvent(new Event('change', { bubbles: true }));
				requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - start)));
			}),
	);
	check('menu pick paints within 400 ms', menuMs < 400, `${menuMs.toFixed(1)} ms`);
	check(
		'menu cell shows the pick',
		(await menu.evaluate((el) => el.closest('.canon-menu-cell').querySelector('.canon-menu-cell-title').textContent.trim())) ===
			(await menu.evaluate((el) => el.options[1].textContent.trim())),
	);
	await clickText(page, '[role="tab"]', 'Drawer & home');
	await sleep(150);
	check(
		'Recent tools is a kit number field',
		await page.evaluate(() =>
			[...document.querySelectorAll('.canon-row')].some(
				(r) => r.querySelector('.canon-row-title')?.textContent.trim() === 'Recent tools' && r.querySelector('.canon-number-field, input'),
			),
		),
	);
	await clickText(page, '.dt-set-foot button', 'Cancel');
	await closed(page);

	// visual pickers: a row pushes a grid; a pick writes at once
	const pushPicker = (title) =>
		page.evaluate((title) => {
			const row = [...document.querySelectorAll('.dt-set-go-title')].find((t) => t.textContent.trim() === title);
			const start = performance.now();
			row?.click();
			return new Promise((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve(row ? performance.now() - start : -1))),
			);
		}, title);
	const pickedLabel = () => page.$eval('.dt-set-pick-btn[aria-checked="true"]', (b) => b.textContent.trim());
	const settingOf = (id) => page.evaluate((id) => JSON.parse(localStorage.getItem('dt:settings') ?? '{}').values?.[id], id);
	await openSheet(page);
	let pushMs = await pushPicker('Hero art');
	check('hero art picker opens within 400 ms', pushMs >= 0 && pushMs < 400, `${pushMs.toFixed(1)} ms`);
	const heroCells = await page.$$eval('.dt-set-pick-btn', (bs) => bs.map((b) => b.textContent.trim()));
	check('hero art grid: Shuffle plus every artwork', heroCells[0] === 'Shuffle' && heroCells.length === 14, `${heroCells.length} cells`);
	check('hero art cells are named by artist', heroCells.includes('Valkyrie') && heroCells.includes('Katrina Wold Art'));
	check('hero art thumbnails load lazily', await page.$$eval('img.dt-set-pick-art', (imgs) => imgs.length === 13 && imgs.every((i) => i.loading === 'lazy')));
	check('Shuffle is the hero art pick', (await pickedLabel()) === 'Shuffle');
	await clickText(page, '.dt-set-pick-btn', 'osukguri');
	check('a hero art pick writes at once', (await settingOf('appearance.heroArt')) === 'osukguri');
	await page.focus('.dt-set-pick-btn[aria-checked="true"]');
	await page.keyboard.press('Home');
	check('Home picks the first cell', (await pickedLabel()) === 'Shuffle');
	await page.keyboard.press('ArrowRight');
	check('arrow key moves the hero art pick', (await pickedLabel()) === 'delphi');
	await page.click('.dt-set-back');
	await sleep(100);
	check('Hero art row shows the pick', await page.$$eval('.dt-set-go', (gs) => gs.some((g) => g.textContent.includes('Hero art') && g.querySelector('.dt-set-go-detail')?.textContent.trim() === 'delphi')));

	await clickText(page, '[role="tab"]', 'Tools');
	await sleep(150);
	pushMs = await pushPicker('QR style');
	check('QR style picker opens within 400 ms', pushMs >= 0 && pushMs < 400, `${pushMs.toFixed(1)} ms`);
	check(
		'every QR style preview is drawn',
		await page.$$eval('.dt-set-pick-art canvas', (cs) =>
			cs.length === 6 &&
			cs.every((c) => {
				const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
				for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
				return false;
			}),
		),
	);
	await clickText(page, '.dt-set-pick-btn', 'Dots');
	check('a QR style pick writes at once', (await settingOf('tools.qrStyle'))?.dotType === 'dots');
	await page.click('.dt-set-back');
	await sleep(100);
	pushMs = await pushPicker('Large Type theme');
	check('Large Type picker opens within 400 ms', pushMs >= 0 && pushMs < 400, `${pushMs.toFixed(1)} ms`);
	check('Large Type picker lists every theme', (await page.$$('.dt-set-pick-art.is-large-type')).length >= 5);
	await page.click('.dt-set-back');
	await sleep(100);

	await clickText(page, '[role="tab"]', 'Colour');
	await sleep(150);
	pushMs = await pushPicker('Primary notation');
	check('notation picker opens within 400 ms', pushMs >= 0 && pushMs < 400, `${pushMs.toFixed(1)} ms`);
	check('notation cells show their example', await page.$$eval('.dt-set-pick-art.is-notation', (as) => as.length === 9 && as.some((a) => a.textContent.includes('oklch('))));
	await page.click('.dt-set-back');
	await sleep(100);
	await clickText(page, '[role="tab"]', 'Drawer & home');
	await sleep(150);
	pushMs = await pushPicker('Start page');
	check('start page picker opens within 400 ms', pushMs >= 0 && pushMs < 400, `${pushMs.toFixed(1)} ms`);
	check('start page cells show tool icons', await page.$$eval('.dt-set-pick-art.is-icon svg', (ss) => ss.length > 50));
	await clickText(page, '.dt-set-foot button', 'Cancel');
	await closed(page);
	check('Cancel restores the hero art and QR style', ((await settingOf('appearance.heroArt')) ?? 'random') === 'random' && ((await settingOf('tools.qrStyle'))?.dotType ?? 'square') === 'square');
	// tape: shuffle by default, a pinned tape shows after OK
	const band = () =>
		page.$eval('.dt-tape-art', (el) => el.getAttribute('src') ?? el.style.backgroundImage);
	const stored = () =>
		page.evaluate(
			() => JSON.parse(localStorage.getItem('dt:settings') ?? '{}').values?.['appearance.tape'],
		);
	check('tape setting unset by default', (await stored()) === undefined);
	const before = await band();
	await page.$eval('.dt-bar-shuffle', (b) => b.click());
	await sleep(100);
	check('default Shuffle changes the band', (await band()) !== before);
	check('Shuffle leaves the setting', (await stored()) === undefined);

	await openSheet(page);
	pushMs = await page.evaluate(() => {
		const row = [...document.querySelectorAll('.dt-set-go-title')].find(
			(t) => t.textContent.trim() === 'Tape',
		);
		const start = performance.now();
		row?.click();
		return new Promise((resolve) =>
			requestAnimationFrame(() =>
				requestAnimationFrame(() => resolve(row ? performance.now() - start : -1)),
			),
		);
	});
	check('tape sub-view opens within 400 ms', pushMs >= 0 && pushMs < 400, `${pushMs.toFixed(1)} ms`);
	check('tape grid lists Shuffle and every tape', (await page.$$('.dt-set-pick-btn')).length === 50);
	const chosen = () =>
		page.$eval('.dt-set-pick-btn[aria-checked="true"]', (b) => b.textContent.trim());
	check('Shuffle is chosen', (await chosen()) === 'Shuffle');
	check(
		'thumbnails load lazily',
		await page.$$eval(
			'img.dt-set-pick-art',
			(imgs) => imgs.length > 0 && imgs.every((i) => i.loading === 'lazy'),
		),
	);
	await clickText(page, '.dt-set-pick-btn', 'benedict');
	await page.focus('.dt-set-pick-btn[aria-checked="true"]');
	await page.keyboard.press('ArrowRight');
	check('arrow key moves the choice', (await chosen()) === 'tilcayo');
	await page.keyboard.press('ArrowLeft');
	await clickText(page, '.dt-set-foot button', 'OK');
	await closed(page);
	await sleep(100);
	check('pinned tape shows after OK', (await band()).includes('/backdrops/benedict.webp'));
	check('pinned tape stored', (await stored()) === 'benedict');
	await page.$eval('.dt-bar-shuffle', (b) => b.click());
	await sleep(100);
	check('Shuffle over a pin changes the band', !(await band()).includes('benedict'));
	check('Shuffle over a pin keeps the setting', (await stored()) === 'benedict');
	await page.reload({ waitUntil: 'networkidle2' });
	await sleep(300);
	check('pinned tape shows after reload', (await band()).includes('/backdrops/benedict.webp'));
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
