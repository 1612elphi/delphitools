// SHOTS=<dir> saves screenshots

import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { launch, visit, check, finish, sleep, captureObjectUrl } from './harness.mjs';

const shots = process.env.SHOTS;
const { browser, page } = await launch();
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' });
// every render the page asks the worker for, and the last pointer move, on the page clock
await page.evaluateOnNewDocument(() => {
	window.__renders = [];
	const post = Worker.prototype.postMessage;
	Worker.prototype.postMessage = function (message, ...rest) {
		if (message?.type === 'render') window.__renders.push(performance.now());
		return post.call(this, message, ...rest);
	};
	addEventListener('pointermove', () => (window.__lastMove = performance.now()), true);
});

const settle = async () => {
	await sleep(60);
	await page.waitForFunction(() => !document.querySelector('.riso-busy'), { timeout: 30000 });
};

// grey: r = g = b everywhere; values: distinct reds
const picture = () =>
	page.evaluate(() => {
		const canvas = document.querySelector('.riso-picture');
		if (!canvas) return null;
		const { width, height } = canvas;
		const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
		let grey = true;
		let sum = 0;
		const values = new Set();
		for (let i = 0; i < data.length; i += 4 * 37) {
			if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) grey = false;
			values.add(data[i]);
			sum += data[i] + data[i + 1] + data[i + 2];
		}
		return { width, height, grey, values: values.size, sum, label: canvas.getAttribute('aria-label') };
	});

const inks = () => page.$$eval('.riso-ink .canon-row-title', (els) => els.map((el) => el.textContent.trim()));
const views = () => page.$$eval('.riso-view [role="radio"]', (els) => els.map((el) => el.getAttribute('aria-label') || el.textContent.trim()));
const view = (name) =>
	page.$$eval('.riso-view [role="radio"]', (els, n) => els.find((el) => (el.getAttribute('aria-label') || el.textContent.trim()) === n)?.click(), name);
const choose = async () => {
	await page.click('.riso-add');
	await page.waitForSelector('.riso-inks-dialog[open] .riso-swatch');
};
const addInk = async (name) => {
	await choose();
	await page.$$eval('.riso-inks-dialog .riso-swatch', (els, n) => els.find((el) => el.textContent.trim() === n).click(), name);
	await page.waitForFunction(() => !document.querySelector('.riso-inks-dialog[open]'));
	await sleep(100);
};
const centre = (selector, index) =>
	page.$$eval(
		selector,
		(els, i) => {
			const box = els[i].getBoundingClientRect();
			return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
		},
		index,
	);
// hue of an rgb() string, 0 to 6, or null for a near grey
const hueOf = (rgb) => {
	const [r, g, b] = rgb.match(/\d+/g).map((v) => v / 255);
	const max = Math.max(r, g, b);
	const c = max - Math.min(r, g, b);
	if (c < 0.08) return null;
	return max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
};
const screenOf = (plate, name) =>
	page.evaluate(
		(plate, name) =>
			[...document.querySelectorAll('.riso-plate')[plate].querySelectorAll('.riso-screen [role="radio"]')]
				.find((el) => el.textContent.trim() === name)
				.click(),
		plate,
		name,
	);

await visit(page, '/tools/riso-separator');
check(
	'the split fills the sheet',
	await page.evaluate(() => {
		const split = document.querySelector('.riso-separator').getBoundingClientRect();
		const slot = document.querySelector('.dt-canon-tool').getBoundingClientRect();
		return Math.abs(split.height - slot.height) < 2 && Math.abs(split.width - slot.width) < 2;
	}),
);
check('empty: the drop zone and the picture slot', !!(await page.$('.riso-drop')) && !!(await page.$('.canon-split-sidebar .media-slot')) && !(await page.$('.riso-picture')));
check('default inks: Blue, Fluorescent Pink', (await inks()).join() === 'Blue,Fluorescent Pink', (await inks()).join());
check('Download waits for an image', await page.$eval('.riso-download', (el) => el.disabled));

// paste anywhere
await page.evaluate(async () => {
	const canvas = document.createElement('canvas');
	canvas.width = 64;
	canvas.height = 48;
	const context = canvas.getContext('2d');
	context.fillStyle = '#ff48b0';
	context.fillRect(0, 0, 64, 48);
	const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
	const transfer = new DataTransfer();
	transfer.items.add(new File([blob], 'pasted', { type: 'image/png' }));
	document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }));
});
await page.waitForSelector('.riso-picture', { timeout: 10000 });
await settle();
const pasted = await picture();
check('paste anywhere loads the image', pasted.width === 64 && pasted.height === 48, `${pasted.width}x${pasted.height}`);
await page.evaluate(() => document.querySelector('.riso-view [role="radio"]:nth-child(3)').click());
await sleep(200);
const pink = await page.evaluate(() => {
	const c = document.querySelector('.riso-picture');
	return c.getContext('2d').getImageData(10, 10, 1, 1).data[0];
});
check('a Fluorescent Pink fill goes to the pink plate', (await picture()).label === 'Fluorescent Pink layer' && pink < 60, String(pink));

// drop on the tool
await page.evaluate(async () => {
	const canvas = document.createElement('canvas');
	canvas.width = 80;
	canvas.height = 40;
	canvas.getContext('2d').fillRect(0, 0, 80, 40);
	const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
	const transfer = new DataTransfer();
	transfer.items.add(new File([blob], 'dropped.png', { type: 'image/png' }));
	document.querySelector('.riso-separator').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
});
await page.waitForFunction(() => document.querySelector('.riso-picture')?.width === 80, { timeout: 10000 });
check('drop loads the image', (await page.$eval('.riso-source .canon-row-title', (el) => el.textContent.trim())) === 'dropped.png');

await visit(page, '/tools/riso-separator?risoSample');
await page.waitForSelector('.riso-picture', { timeout: 15000 });
await settle();
const first = await picture();
check('the sample separates at its size', first.width === 1600 && first.height === 1200, `${first.width}x${first.height}`);
check('the separation runs in a worker', page.workers().some((w) => w.url().includes('riso-worker')), page.workers().map((w) => w.url()).join());
check('the composite is in colour', !first.grey && first.label === 'Composite');

// the ink picker: a dialog of swatches by hue
await choose();
const swatches = await page.$$eval('.riso-inks-dialog .riso-swatch', (els) =>
	els.map((el) => ({ name: el.textContent.trim(), rgb: getComputedStyle(el.querySelector('.riso-swatch-chip')).backgroundColor })),
);
const columns = await page.$eval('.riso-swatches', (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
check('Choose opens a dialog: a grid of every ink, named', swatches.length === 79 && columns > 1 && swatches.every((s) => s.name), `${swatches.length} in ${columns} columns`);
const hues = swatches.map((s) => hueOf(s.rgb));
const greys = hues.indexOf(null);
check(
	'the grid runs by hue, the greys last',
	greys > 0 && hues.slice(greys).every((h) => h === null) && hues.slice(0, greys).every((h, i, list) => i === 0 || h >= list[i - 1]),
	swatches.map((s) => s.name).join(),
);
check('the inks list has no custom row, the dialog a Custom button under the grid', !(await page.$('.riso-inks > .riso-custom, .riso-inks > .riso-add-custom')) && (await page.$eval('.riso-to-custom', (el) => el.compareDocumentPosition(document.querySelector('.riso-swatches')) & Node.DOCUMENT_POSITION_PRECEDING)) > 0);
await page.click('.riso-to-custom');
await page.waitForSelector('.riso-inks-dialog .riso-custom');
check('Custom swaps the grid for the colour well', !(await page.$('.riso-inks-dialog .riso-swatches')) && !!(await page.$('.riso-inks-dialog .riso-add-custom')));
await page.click('.riso-back');
await page.waitForSelector('.riso-inks-dialog .riso-swatches');
check('Back returns to the grid', !(await page.$('.riso-inks-dialog .riso-custom')));
await page.click('.riso-to-custom');
await page.waitForSelector('.riso-inks-dialog .riso-custom');
await page.keyboard.press('Escape');
await page.waitForFunction(() => !document.querySelector('.riso-inks-dialog[open]'));
check('Escape closes it and adds nothing', (await inks()).join() === 'Blue,Fluorescent Pink');
await choose();
check('the dialog opens again on the grid', !(await page.$('.riso-inks-dialog .riso-custom')));
await page.keyboard.press('Escape');
await page.waitForFunction(() => !document.querySelector('.riso-inks-dialog[open]'));

// two inks of our own
await addInk('Black');
check('picking a swatch adds its ink and closes the dialog', (await inks()).join() === 'Blue,Fluorescent Pink,Black', (await inks()).join());
await addInk('Yellow');
await page.evaluate(() => document.querySelectorAll('.riso-remove')[0].click());
await sleep(50);
await page.evaluate(() => document.querySelectorAll('.riso-remove')[0].click());
await settle();
check('two inks picked: Black, Yellow', (await inks()).join() === 'Black,Yellow', (await inks()).join());
check('the view toggle lists them', (await views()).join() === 'Composite,Black,Yellow', (await views()).join());
const composite = await picture();
await view('Black');
await sleep(200);
const black = await picture();
await view('Yellow');
await sleep(200);
const yellow = await picture();
check('the Black layer shows alone, in grey', black.grey && black.label === 'Black layer' && black.values > 1, JSON.stringify(black));
check('the Yellow layer shows alone, in grey', yellow.grey && yellow.label === 'Yellow layer' && yellow.sum !== black.sum);
await view('Composite');
await sleep(200);
const again = await picture();
check('back to the composite', again.sum === composite.sum && again.label === 'Composite', `${again.sum} ${composite.sum} ${again.label}`);

await view('Black');
await screenOf(0, 'Dither');
await settle();
const dithered = await picture();
check('dither: the plate is black and white', dithered.values === 2, String(dithered.values));
// only the first plate dithers
const tiles = '.riso-plate .riso-algorithms .dith-tile';
await page.waitForFunction((sel) => [...document.querySelectorAll(`${sel} img`)].every((img) => img.src.startsWith('data:image/png') && img.complete && img.naturalWidth === 96), { timeout: 5000 }, tiles).catch(() => {});
const tileState = await page.$$eval(`${tiles}`, (els) =>
	els.map((el) => ({ id: el.dataset.algorithm, pressed: el.getAttribute('aria-pressed'), src: el.querySelector('img').src })),
);
check(
	'dither: one preview tile per algorithm, rendered from the plate',
	tileState.length === 10 && tileState.every((t) => t.src.startsWith('data:image/png')) && new Set(tileState.map((t) => t.src)).size >= 8,
	`${tileState.length} tiles, ${new Set(tileState.map((t) => t.src)).size} distinct`,
);
check('dither: the plate algorithm is pressed', tileState.find((t) => t.pressed === 'true')?.id === 'floyd-steinberg');
await page.evaluate(() => (window.__renders = []));
await page.click(`${tiles}[data-algorithm="bayer-4"]`);
await settle();
const bayer = await picture();
check(
	'picking a tile switches the plate algorithm',
	(await page.$eval(`${tiles}[aria-pressed="true"]`, (el) => el.dataset.algorithm)) === 'bayer-4' && bayer.sum !== dithered.sum && (await page.evaluate(() => window.__renders.length)) === 1,
	`${bayer.sum} vs ${dithered.sum}`,
);
await screenOf(0, 'Solid');
await settle();
check('solid: the plate keeps its tones', (await picture()).values > 10);
await screenOf(0, 'Halftone');
await settle();
check('halftone: the plate is black and white', (await picture()).values === 2);
check('halftone shows angle and frequency', !!(await page.$('.riso-plate .riso-angle')) && !!(await page.$('.riso-plate .riso-lpi')));

const before = await picture();
await page.focus('.riso-plate .riso-gamma [role="slider"]');
await page.keyboard.press('ArrowRight');
await settle();
check(
	'arrow keys move the gamma and the plate follows',
	(await page.$eval('.riso-plate .riso-gamma [role="slider"]', (el) => el.getAttribute('aria-valuenow'))) === '1.05' && (await picture()).sum !== before.sum,
);

await page.evaluate(() => document.querySelectorAll('.riso-down')[0].click());
await settle();
check('Move down reorders the inks', (await inks()).join() === 'Yellow,Black' && (await picture()).label === 'Black layer', (await inks()).join());
await page.evaluate(() => document.querySelectorAll('.riso-up')[1].click());
await settle();

// drag the handle: pointer, then touch
const handles = '.riso-ink .riso-grab';
check('each ink row starts with a grab handle in its ink', await page.$$eval(handles, (els) => els.length === 2 && els.every((el) => el.getBoundingClientRect().width >= 40 && getComputedStyle(el).backgroundColor === 'rgb(0, 0, 0)' === (el === els[0]))));
let from = await centre(handles, 0);
let to = await centre(handles, 1);
await page.mouse.move(from.x, from.y);
await page.mouse.down();
for (let k = 1; k <= 6; k++) await page.mouse.move(from.x, from.y + ((to.y + 8 - from.y) * k) / 6);
const heldMid = await page.$eval('.riso-ink--held .canon-row-title', (el) => el.textContent.trim());
await page.mouse.up();
await settle();
check('dragging the handle reorders the inks', (await inks()).join() === 'Yellow,Black' && heldMid === 'Black', `${(await inks()).join()} held ${heldMid}`);
check('the shown layer follows its ink', (await picture()).label === 'Black layer' && !(await page.$('.riso-ink--held')));
from = await centre(handles, 1);
to = await centre(handles, 0);
await page.touchscreen.touchStart(from.x, from.y);
for (let k = 1; k <= 6; k++) await page.touchscreen.touchMove(from.x, from.y + ((to.y - 8 - from.y) * k) / 6);
await page.touchscreen.touchEnd();
await settle();
check('a touch drag reorders them back', (await inks()).join() === 'Black,Yellow', (await inks()).join());

// slider drag: live value, one render 400 ms after the last move
const gamma = '.riso-plate .riso-gamma [role="slider"]';
await page.$eval(gamma, (el) => {
	el.scrollIntoView({ block: 'center' });
	el.dataset.mark = 'same';
	window.__renders = [];
});
const track = await page.$eval(`${gamma} .canon-slider-track`, (el) => {
	const box = el.getBoundingClientRect();
	return { x: box.left, y: box.top + box.height / 2, w: box.width };
});
const readouts = new Set();
await page.mouse.move(track.x + track.w * 0.2, track.y);
await page.mouse.down();
for (let k = 1; k <= 10; k++) {
	await page.mouse.move(track.x + track.w * (0.2 + k * 0.04), track.y);
	await sleep(60);
	readouts.add(await page.$eval(gamma, (el) => el.getAttribute('aria-valuetext')));
}
const during = await page.evaluate(() => window.__renders.length);
await page.mouse.up();
const kept = await page.$eval(gamma, (el) => el.dataset.mark === 'same');
check('a slider drags: its readout follows the pointer', readouts.size >= 8 && kept, [...readouts].join(' '));
check('no render while the slider moves', during === 0, String(during));
await sleep(250);
check('no render 250 ms after the last move', (await page.evaluate(() => window.__renders.length)) === 0);
await page.waitForFunction(() => window.__renders.length > 0, { timeout: 3000 });
await settle();
const waited = await page.evaluate(() => ({ count: window.__renders.length, after: window.__renders[0] - window.__lastMove }));
check('one render, 400 ms after the last move', waited.count === 1 && waited.after >= 395 && waited.after < 700, `${waited.count} after ${Math.round(waited.after)} ms`);

await view('Composite');
const paperBefore = await picture();
await page.$eval('.riso-paper input[type="text"]', (el) => {
	el.value = 'f2cdcf';
	el.dispatchEvent(new Event('change', { bubbles: true }));
});
await settle();
check('a paper colour tints the composite', (await picture()).sum !== paperBefore.sum);
await page.$eval('.riso-paper input[type="text"]', (el) => {
	el.value = 'ffffff';
	el.dispatchEvent(new Event('change', { bubbles: true }));
});
await settle();

await captureObjectUrl(page);
await page.click('.riso-download');
await page.waitForFunction(() => window.__result?.type === 'application/zip', { timeout: 30000 });
const zipped = await page.evaluate(async () => [...new Uint8Array(await window.__result.arrayBuffer())]);
const files = unzipSync(Uint8Array.from(zipped));
const names = Object.keys(files).sort();
check('the zip holds one PNG per ink and the composite', names.join() === '1-black.png,2-yellow.png,composite.png', names.join());
const plate = files['1-black.png'];
const view32 = new DataView(plate.buffer, plate.byteOffset);
check('plates are 8-bit greyscale PNGs at the picture size', view32.getUint32(16) === 1600 && view32.getUint32(20) === 1200 && plate[24] === 8 && plate[25] === 0);
check('the composite is a PNG', files['composite.png'][1] === 0x50 && files['composite.png'].length > 1000);

// four inks at most
await addInk('Fluorescent Pink');
await choose();
await page.click('.riso-to-custom');
await page.waitForSelector('.riso-inks-dialog .riso-custom input[type="text"]');
await page.$eval('.riso-inks-dialog .riso-custom input[type="text"]', (el) => {
	el.value = '3a7bd5';
	el.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(50);
await page.click('.riso-add-custom');
await page.waitForFunction(() => !document.querySelector('.riso-inks-dialog[open]'));
await settle();
check('Custom adds a hex ink and closes the dialog', (await inks())[3] === '#3A7BD5', (await inks()).join());
check('four inks: Add ink is off', (await inks()).length === 4 && (await page.$eval('.riso-add', (el) => el.disabled)));

const unnamed = await page.evaluate(() =>
	[...document.querySelectorAll('.riso-separator button, .riso-separator select, .riso-separator input, .riso-separator [role="slider"]')]
		.filter((c) => !(c.getAttribute('aria-label') || c.getAttribute('aria-labelledby') || c.textContent.trim() || c.labels?.length))
		.map((c) => c.className),
);
check('every control is named', unnamed.length === 0, unnamed.join(' | '));
if (shots) await page.screenshot({ path: join(shots, 'riso-separator.png') });

// a 12 MP image: progress, then the plates
await page.evaluate(async () => {
	const canvas = document.createElement('canvas');
	canvas.width = 4000;
	canvas.height = 3000;
	const context = canvas.getContext('2d');
	const fade = context.createLinearGradient(0, 0, 4000, 3000);
	fade.addColorStop(0, '#0078bf');
	fade.addColorStop(0.5, '#ffe800');
	fade.addColorStop(1, '#ff48b0');
	context.fillStyle = fade;
	context.fillRect(0, 0, 4000, 3000);
	const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
	const transfer = new DataTransfer();
	transfer.items.add(new File([blob], 'large.png', { type: 'image/png' }));
	window.__t0 = performance.now();
	document.querySelector('.riso-separator').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
});
await page.waitForFunction(() => document.querySelector('.riso-busy'), { timeout: 5000 });
await sleep(600);
check('a long run shows its progress', await page.$eval('.riso-busy', (el) => getComputedStyle(el).opacity === '1' && /%$/.test(el.textContent.trim())));
await page.waitForFunction(() => document.querySelector('.riso-picture')?.width === 4000 && !document.querySelector('.riso-busy'), { timeout: 60000 });
const full = await page.evaluate(() => performance.now() - window.__t0);
await page.evaluate(() => {
	window.__t0 = performance.now();
	document.querySelectorAll('.riso-plate')[0].querySelector('.riso-grain [role="slider"]').focus();
});
await page.keyboard.press('ArrowRight');
await page.waitForFunction(() => document.querySelector('.riso-busy'), { timeout: 5000 });
await settle();
const replate = await page.evaluate(() => performance.now() - window.__t0);
console.log(`  12 MP: first separation ${Math.round(full)} ms, one plate again ${Math.round(replate)} ms`);
// the longest a timer waited is the longest the page could not answer
await page.evaluate(() => {
	window.__gap = 0;
	const probe = () => {
		const due = performance.now();
		setTimeout(() => {
			window.__gap = Math.max(window.__gap, performance.now() - due);
			if (!window.__stop) probe();
		}, 0);
	};
	probe();
	document.querySelectorAll('.riso-plate')[0].querySelector('.riso-grain [role="slider"]').focus();
});
await page.keyboard.press('ArrowRight');
await settle();
await view('Yellow');
await sleep(300);
await view('Composite');
await sleep(300);
const longest = await page.evaluate(() => ((window.__stop = true), window.__gap));
console.log(`  12 MP: longest blocked stretch ${Math.round(longest)} ms (render, Yellow, Composite)`);
check('12 MP: the page answers within 400 ms throughout', longest < 400, `${Math.round(longest)} ms`);

await page.evaluate(() => document.querySelectorAll('.riso-plate')[0].querySelector('.riso-grain [role="slider"]').focus());
await page.keyboard.press('ArrowRight');
await page.waitForFunction(() => document.querySelector('.riso-busy'), { timeout: 5000 });
await page.click('.riso-cancel');
await sleep(300);
check('Cancel stops the run and keeps the picture', !(await page.$('.riso-busy')) && !!(await page.$('.riso-picture')));

await page.setViewport({ width: 390, height: 844 });
await sleep(700);
check('390 px: no horizontal scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
const tracks = await page.evaluate(() =>
	['.riso-gamma', '.riso-grain'].map((row) => {
		const b = document.querySelector(`.riso-plate ${row} .canon-slider-track`).getBoundingClientRect();
		return Math.round(b.left) + ':' + Math.round(b.width);
	}),
);
check('390 px: slider tracks start and end together', tracks[0] === tracks[1], tracks.join(' '));
if (shots) await page.screenshot({ path: join(shots, 'riso-separator-phone.png') });

await finish(browser);
