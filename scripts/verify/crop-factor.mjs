// the crop factor calculator: readouts, frames, lens ring drag and keys, zoom, teleconverter, f/0.95 lettering

import { launch, visit, check, finish, sleep } from './harness.mjs';

const { browser, page } = await launch();

const state = () =>
	page.evaluate(() => {
		const text = (sel) => document.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim() ?? '';
		return {
			name: text('.cf-hud-top .cf-hud-lit'),
			now: ['focal', 'aperture', 'iso'].map((k) => text(`.cf-now-${k}`)).join(' '),
			focal: text('.cf-eq-focal'),
			aperture: text('.cf-eq-aperture'),
			iso: text('.cf-eq-iso'),
			lens: document.querySelector('.cf-lens').getAttribute('aria-label'),
			stop: document.querySelector('.cf-ring').getAttribute('aria-valuetext'),
			tc: text('.cf-tc [aria-checked="true"]'),
			nox: !!document.querySelector('.cf-nox'),
			engraved: document.querySelector('.cf-mark.is-name').getAttribute('fill-opacity'),
			photos: [...document.querySelectorAll('.cf-scene img')].map((i) => i.naturalWidth),
			selected: [...document.querySelectorAll('.cf-sensor[aria-pressed="true"]')].map((b) => b.getAttribute('aria-label')),
		};
	});
const press = (scope, text) =>
	page.evaluate(
		([s, t]) => [...document.querySelectorAll(`${s} button`)].find((b) => b.textContent.trim() === t).click(),
		[scope, text],
	);
const centre = (sel) =>
	page.$eval(sel, (el) => {
		const b = el.getBoundingClientRect();
		return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
	});

await visit(page, '/tools/crop-factor');
check(
	'the split fills the sheet',
	await page.evaluate(
		() =>
			document.querySelector('.dt-canon-tool').getBoundingClientRect().height ===
			document.querySelector('.crop-factor').getBoundingClientRect().height,
	),
);
let s = await state();
check('starts on MFT at 16 mm f/2.8', s.name === 'Micro Four Thirds 2.00×' && s.stop === 'f/2.8', JSON.stringify(s));
check('focal, aperture and ISO equivalents', s.now === '16mm F2.8 ISO 400' && s.focal === '32mm' && s.aperture === 'F5.6' && s.iso === 'ISO 1600', `${s.now} / ${s.focal} ${s.aperture} ${s.iso}`);
const rows = await page.evaluate(() => {
	const at = (sel) => {
		const el = document.querySelector(sel);
		const { x, y } = el.getBoundingClientRect();
		return { x, y, colour: getComputedStyle(el).color };
	};
	return ['focal', 'aperture', 'iso'].map((k) => [at(`.cf-now-${k}`), at(`.cf-eq-${k}`)]);
});
check(
	'the settings are yellow, full frame is white under them',
	rows.every(([now, eq]) => now.colour === 'rgb(246, 198, 40)' && eq.colour === 'rgb(250, 245, 230)' && Math.abs(now.x - eq.x) < 1 && eq.y > now.y),
	JSON.stringify(rows[0]),
);
check('one sensor selected', s.selected.length === 1 && s.selected[0] === '2.00× Micro Four Thirds: OM System MFT, Panasonic MFT');
check('eight crop factors, none twice', (await page.$$eval('.cf-crop', (all) => new Set(all.map((c) => c.textContent)).size)) === 8 && (await page.$$('.cf-sensor')).length === 8);
check('all seventeen systems have a logo', (await page.$$('.cf-system svg path')).length === 17);
check('at 16 mm only the whole photo loads', s.photos.length === 1 && s.photos[0] === 2048, String(s.photos));

await page.focus('.cf-sensor:nth-child(4)');
await page.keyboard.press('Enter');
await sleep(300);
s = await state();
check('Enter picks a sensor', s.name === 'APS-C 1.53×' && s.focal === '24mm', `${s.name} ${s.focal}`);

// the ring: drag, tap, keys
await page.evaluate(() => document.querySelector('.cf-ring').scrollIntoView({ block: 'center' }));
let at = await centre('.cf-ring');
await page.mouse.move(at.x, at.y);
await page.mouse.down();
await page.mouse.move(at.x, at.y + 10, { steps: 3 });
await page.mouse.move(at.x, at.y + 30, { steps: 5 });
await page.mouse.up();
s = await state();
const dragged = Number(s.stop.slice(2));
check('dragging the ring down stops down', dragged > 2.8, s.stop);
check('the readout follows', s.now.includes(`F${dragged} `), s.now);
at = await centre('.cf-ring');
const target = await page.evaluate(() => {
	const mark = [...document.querySelectorAll('.cf-mark:not(.is-selected)')].find((t) => t.textContent.trim() === '2.8');
	const b = mark.getBoundingClientRect();
	return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
});
await page.mouse.click(target.x, target.y);
s = await state();
check('a tap on a number selects it', s.stop === 'f/2.8', s.stop);
await page.focus('.cf-ring');
await page.keyboard.press('ArrowUp');
check('ArrowUp is one stop', (await state()).stop === 'f/4');
await page.keyboard.press('Home');
await sleep(100);
const writing = await page.evaluate(() => document.querySelector('.cf-nox').getAnimations().length);
s = await state();
check('f/0.95: the lettering replaces the engraving', s.stop === 'f/0.95' && s.nox && s.engraved === '0');
const strokes = await page.evaluate(() => {
	const mask = document.querySelector('.cf-lens clipPath rect');
	const path = document.querySelector('.cf-nox');
	const animations = [mask, path].map((el) => el.getAnimations()[0]);
	return [0, 950, 1999].map((ms) => {
		for (const a of animations) (a.pause(), (a.currentTime = ms));
		const style = getComputedStyle(mask);
		return { height: parseFloat(style.height), bottom: parseFloat(style.y) + parseFloat(style.height), d: getComputedStyle(path).d };
	});
});
const full = await page.$eval('.cf-lens clipPath rect', (r) => +r.getAttribute('height'));
check(
	'and writes itself on, from nothing to the whole word',
	writing === 1 && strokes[0].height === 0 && strokes[1].height > 0 && strokes[1].height < full && Math.abs(strokes[2].height - full) < 0.1,
	JSON.stringify(strokes.map((k) => k.height)),
);
check('upwards from a fixed foot', strokes.every((k) => Math.abs(k.bottom - strokes[0].bottom) < 0.1));
check('thin to regular', new Set(strokes.map((k) => k.d)).size === 3);
await page.evaluate(() => document.querySelector('.crop-factor').getAnimations({ subtree: true }).forEach((a) => a.finish()));
await page.keyboard.press('End');
s = await state();
check('f/22: the engraving is back', s.stop === 'f/22' && !s.nox && s.engraved === '1');

// zoom and teleconverter
await press('.cf-lenses', 'Zoom');
await sleep(100);
s = await state();
check('the zoom is its own lens', s.lens === 'DELPHIZOOM' && s.now.startsWith('35mm'), `${s.lens} ${s.now}`);
check('its controls appear', !!(await page.$('.cf-zoom')) && !!(await page.$('.cf-focal')) && s.tc === '1.0×');
await page.focus('.cf-zoom');
await page.keyboard.press('End');
await press('.cf-tc', '2.0×');
await page.waitForFunction(() => {
	const all = [...document.querySelectorAll('.cf-scene img')];
	return all.length === 4 && all.every((i) => i.complete && i.naturalWidth);
}, { timeout: 5000 });
s = await state();
check('400 mm at 2× is 800 mm', s.now.startsWith('800mm'), s.now);
check('the centre crops load', s.photos.join() === '2048,2048,2048,1324', String(s.photos));
await page.click('.cf-press[data-kind="tc"][data-value="1"]');
s = await state();
check('the switch on the barrel works', s.tc === '1.0×' && s.now.startsWith('400mm'), `${s.tc} ${s.now}`);
await page.click('.cf-press[data-kind="focal"][data-value="200"]');
s = await state();
check('and the numbers on the zoom ring', s.now.startsWith('200mm'), s.now);
await press('.cf-lenses', '50');
s = await state();
check('a prime ignores the teleconverter', s.now.startsWith('50mm') && !(await page.$('.cf-tc')), s.now);

// every control answers with a painted frame inside 400 ms
const times = await page.evaluate(async () => {
	const painted = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
	const out = [];
	for (const button of [...document.querySelectorAll('.cf-lenses button, .cf-sensor')]) {
		const start = performance.now();
		button.click();
		await painted();
		out.push(performance.now() - start);
	}
	return out;
});
check('slowest press paints within 400 ms', Math.max(...times) < 400, `${Math.max(...times).toFixed(1)} ms of ${times.length}`);

// reduced motion
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await visit(page, '/tools/crop-factor?cfStop=0.95&cfLens=nifty&cfSensor=medium');
s = await state();
check('launch flags', s.lens === 'DELPHINIFTY' && s.name === 'Medium Format 0.79×' && s.nox, `${s.lens} ${s.name}`);
check(
	'reduced motion: no animation',
	await page.evaluate(() => document.querySelector('.crop-factor').getAnimations({ subtree: true }).length === 0),
);

// phone: nothing leaves the picture or overlaps
await page.setViewport({ width: 390, height: 844 });
for (const id of ['medium', 'mft', 'phone']) {
	await visit(page, `/tools/crop-factor?cfSensor=${id}&cfLens=zoom&cfFocal=400&cfTc=2`);
	const fit = await page.evaluate(() => {
		const box = (sel) => document.querySelector(sel).getBoundingClientRect();
		const pane = box('.cf-finder');
		const rows = ['.cf-hud-top', '.cf-hud-below'].map(box);
		const scale = box('.cf-scale');
		return {
			inside: rows.every((r) => r.left >= pane.left && r.right <= pane.right && r.top >= pane.top && r.bottom <= pane.bottom),
			clear: !scale.width || rows.every((r) => r.right <= scale.left || r.left >= scale.right || r.bottom <= scale.top || r.top >= scale.bottom),
			scroll: document.documentElement.scrollWidth,
		};
	});
	check(`390 px, ${id}: readouts fit`, fit.inside && fit.clear && fit.scroll <= 390, JSON.stringify(fit));
}

await finish(browser);
