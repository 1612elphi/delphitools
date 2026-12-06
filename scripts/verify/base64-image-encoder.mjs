// the canon base64-image-encoder: Solo/Batch, mosaic banner, pager, copy through the toast

import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { BASE, launch, visit, check, finish, sleep } from './harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'b64-'));
const { browser, page } = await launch();
await page
	.browserContext()
	.overridePermissions(BASE, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);

const png = (colour, width, height) =>
	page.evaluate(
		({ colour, width, height }) => {
			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
			const context = canvas.getContext('2d');
			context.fillStyle = colour;
			context.fillRect(0, 0, width, height);
			return canvas.toDataURL('image/png').split(',')[1];
		},
		{ colour, width, height },
	);

await visit(page, '/tools/base64-image-encoder');
check(
	'the split fills the sheet',
	await page.evaluate(
		() =>
			document.querySelector('.dt-canon-tool').getBoundingClientRect()
				.height ===
			document.querySelector('.b64-encoder').getBoundingClientRect()
				.height,
	),
);
const empty = await page.evaluate(() => ({
	banner: !!document.querySelector(
		'.b64-encoder .canon-split-banner canvas.b64-mosaic-text',
	),
	drop: !!document.querySelector('.canon-split-sidebar .b64-drop'),
	row: document
		.querySelector('.canon-split-main .canon-empty-row')
		?.textContent.trim(),
	clear: !!document.querySelector('.b64-clear'),
}));
check('empty: the mosaic banner draws', empty.banner);
check('empty: the drop zone opens the sidebar', empty.drop);
check('empty: Encoded shows the empty row', empty.row === 'Data URI', empty.row);
check('empty: no Clear all', !empty.clear);

const radios = () =>
	page.$$eval('.b64-encoder [role="radio"]', (els) =>
		els.map((el) => `${el.textContent.trim()}${el.getAttribute('aria-checked') === 'true' ? '*' : ''}`).join(' '),
	);
const choose = async (text) => {
	await page.$$eval('.b64-encoder [role="radio"]', (els, t) => els.find((el) => el.textContent.trim() === t)?.click(), text);
	await sleep(200);
};
const pager = () => page.$eval('.media-pager-text', (el) => el.textContent.trim()).catch(() => null);
const shownName = () => page.$eval('.b64-block .b64-name', (el) => el.textContent.trim()).catch(() => null);
const rowNames = () => page.$$eval('.b64-pick .b64-name', (els) => els.map((el) => el.textContent.trim()));
const dropOn = (selector, files) =>
	page.evaluate(
		async (selector, files) => {
			const data = new DataTransfer();
			for (const [name, side] of files) {
				const canvas = document.createElement('canvas');
				canvas.width = side;
				canvas.height = side;
				const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
				data.items.add(new File([blob], name, { type: 'image/png' }));
			}
			document.querySelector(selector).dispatchEvent(
				new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
			);
		},
		selector,
		files,
	);
check('Input reads Solo* / Batch', (await radios()) === 'Solo* Batch', await radios());
check('solo: no pager, no batch list', !(await page.$('.media-pager')) && !(await page.$('.b64-batch')));

const red = join(dir, 'red.png');
const blue = join(dir, 'blue.png');
const note = join(dir, 'note.txt');
writeFileSync(red, Buffer.from(await png('#e11d48', 120, 60), 'base64'));
writeFileSync(blue, Buffer.from(await png('#2563eb', 40, 40), 'base64'));
writeFileSync(note, 'not an image');
const input = await page.$('.b64-drop input[type="file"]');
await input.uploadFile(red, blue, note);
await page.waitForFunction(
	() => document.querySelectorAll('.b64-pick').length === 2,
	{ timeout: 5000 },
);
await sleep(300);
check('picking several files in Solo switches to Batch', (await radios()) === 'Solo Batch*', await radios());
check('two images encoded, in order', (await rowNames()).join() === 'red.png,blue.png', (await rowNames()).join());
check('one encoded block at a time', (await page.$$('.b64-block')).length === 1);
check('the last added is previewed', (await pager()) === '2 / 2' && (await shownName()) === 'blue.png', `${await pager()} ${await shownName()}`);
const block = () =>
	page.evaluate(() => {
		const el = document.querySelector('.b64-block');
		return {
			name: el.querySelector('.b64-name').textContent.trim(),
			size: el.querySelector('.b64-size').textContent.trim(),
			text: el.querySelector('.b64-text').value,
			font: getComputedStyle(el.querySelector('.b64-text')).fontFamily,
		};
	});
const shownBlock = await block();
check(
	'sizes read file → data URI',
	/^\d+(\.\d)? (B|KB) → \d+(\.\d)? (B|KB)$/.test(shownBlock.size),
	shownBlock.size,
);
check('the text is the data URI', shownBlock.text.startsWith('data:image/png;base64,iVBOR'));
check('in the monospaced face', /iosevka/i.test(shownBlock.font), shownBlock.font);
const marked = () =>
	page.$$eval('.b64-pick', (els) =>
		els.map((el) => (el.getAttribute('aria-current') === 'true' ? '*' : '-')).join(''),
	);
check('the previewed row is marked', (await marked()) === '-*', await marked());
check(
	'and its number is highlighted',
	await page.$eval('.b64-pick--shown .b64-index', (el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'),
);
const zone = await page.evaluate(() => {
	const target = document.querySelector('.b64-drop .canon-drop-zone-target').getBoundingClientRect();
	const shown = [...document.querySelectorAll('.b64-drop-shown img')];
	return {
		count: shown.length,
		loaded: shown.every((img) => img.complete && img.naturalWidth > 0),
		inside: shown.every((img) => {
			const box = img.getBoundingClientRect();
			return box.width > 0 && box.top >= target.top && box.bottom <= target.bottom && box.left >= target.left && box.right <= target.right;
		}),
		prompt: getComputedStyle(document.querySelector('.b64-drop .canon-drop-zone-prompt')).visibility,
	};
});
check('the drop zone shows each loaded image', zone.count === 2 && zone.loaded && zone.inside, JSON.stringify(zone));
check('and no longer asks for a drop', zone.prompt === 'hidden', zone.prompt);
const skipped = await page.$$eval('.canon-split-sidebar .canon-status', (els) =>
	els.map((el) => el.textContent.trim()),
);
check(
	'a non-image is skipped with the iOS wording',
	skipped.join() === 'note.txt is not an image',
	skipped.join(),
);
check(
	'Batch offers Download all and Zip',
	await page.$$eval('.b64-batch button', (els) =>
		['Download all', 'Zip'].every((t) => els.some((el) => el.textContent.trim() === t)),
	),
);

const mosaic = () =>
	page.evaluate(() => {
		const canvas = document.querySelector('canvas.b64-mosaic-text');
		return {
			label: canvas.getAttribute('aria-label'),
			role: canvas.getAttribute('role'),
			figure: document
				.querySelector('.b64-mosaic .canon-figure-said')
				.textContent.trim(),
		};
	});
let m = await mosaic();
check('the mosaic is a named image of the shown one', m.role === 'img' && m.label === 'blue.png', m.label);
check('the figure is its data URI size', m.figure === shownBlock.size.split(' → ')[1].replace(' ', ''), m.figure);

// the picture's colour shows through the characters
const tint = async () =>
	page.evaluate(() => {
		const canvas = document.querySelector('canvas.b64-mosaic-text');
		const { data } = canvas
			.getContext('2d')
			.getImageData(0, 0, canvas.width, canvas.height);
		let reds = 0;
		let blues = 0;
		for (let i = 0; i < data.length; i += 4) {
			if (data[i + 3] < 200) continue;
			if (data[i] > 180 && data[i + 2] < 120) reds++;
			if (data[i + 2] > 180 && data[i] < 100) blues++;
		}
		return { reds, blues };
	});
let t = await tint();
check('characters take the shown picture colour', t.blues > 50 && t.reds === 0, JSON.stringify(t));

// clicking a row previews it
await page.click('.b64-pick');
await sleep(400);
m = await mosaic();
check('clicking a row previews it', m.label === 'red.png' && (await pager()) === '1 / 2' && (await shownName()) === 'red.png', `${m.label} ${await pager()}`);
check('and marks it', (await marked()) === '*-', await marked());
t = await tint();
check('in its colour', t.reds > 50 && t.blues === 0, JSON.stringify(t));

// copy through the toast
const copy = async (selector) => {
	await page.evaluate((s) => document.querySelector(s).click(), selector);
	await sleep(300);
	return page.evaluate(() => navigator.clipboard.readText());
};
const first = await block();
const uri = await copy('.b64-block .b64-copy-uri');
check('Copy Data URI copies the data URI', uri === first.text);
check(
	'and the toast shows',
	await page.$eval('.canon-toast', (el) => el.style.opacity === '1'),
);
const raw = await copy('.b64-block .b64-copy-raw');
check('Copy Raw Base64 copies the base64 alone', raw === first.text.split(',')[1]);
check(
	'every control is named',
	await page.$$eval('.b64-encoder button', (els) =>
		els.every(
			(el) => el.textContent.trim() || el.getAttribute('aria-label'),
		),
	),
);

// paste anywhere, drop anywhere
await page.evaluate(async () => {
	document.activeElement?.blur();
	const canvas = document.createElement('canvas');
	canvas.width = 16;
	canvas.height = 16;
	const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
	const data = new DataTransfer();
	data.items.add(new File([blob], 'pasted.png', { type: 'image/png' }));
	document.body.dispatchEvent(
		new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
	);
});
await sleep(400);
check(
	'a paste anywhere adds an image and previews it',
	(await rowNames()).at(-1) === 'pasted.png' && (await shownName()) === 'pasted.png' && (await pager()) === '3 / 3',
	`${(await rowNames()).join()} ${await pager()}`,
);
await page.evaluate(async () => {
	const canvas = document.createElement('canvas');
	canvas.width = 8;
	canvas.height = 8;
	const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
	const data = new DataTransfer();
	data.items.add(new File([blob], 'dropped.png', { type: 'image/png' }));
	data.items.add(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'huge.png', { type: 'image/png' }));
	document.querySelector('.canon-split-main').dispatchEvent(
		new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
	);
});
await sleep(400);
check('a drop on the list adds too', (await rowNames()).length === 4 && (await shownName()) === 'dropped.png', (await rowNames()).join());
const tooLarge = await page.$$eval('.canon-split-sidebar .canon-status', (els) =>
	els.map((el) => el.textContent.trim()),
);
check(
	'over 5 MB is skipped',
	tooLarge.includes('huge.png is 5.0 MB, over the 5 MB limit'),
	tooLarge.join(' | '),
);

// pager and arrow keys
await page.click('.b64-pick');
await sleep(200);
check('row focus previews the first', (await pager()) === '1 / 4', await pager());
await page.keyboard.press('ArrowLeft');
await sleep(100);
check('ArrowLeft clamps on the first image', (await pager()) === '1 / 4', await pager());
await page.focus('.b64-text');
await page.keyboard.press('ArrowRight');
await sleep(100);
check('arrows inside the encoded text leave the preview', (await pager()) === '1 / 4', await pager());
await page.click('.media-pager-forward');
await sleep(200);
check('Next steps forward', (await pager()) === '2 / 4' && (await shownName()) === 'blue.png', `${await pager()} ${await shownName()}`);
await page.evaluate(() => document.activeElement?.blur());
for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
await sleep(200);
check('ArrowRight clamps on the last image', (await pager()) === '4 / 4' && (await shownName()) === 'dropped.png', `${await pager()} ${await shownName()}`);
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('ArrowLeft');
await sleep(200);
check('ArrowLeft steps back', (await pager()) === '2 / 4' && (await shownName()) === 'blue.png', `${await pager()} ${await shownName()}`);
check('the pager marks the row', (await marked()) === '-*--', await marked());

// Batch -> Solo -> Batch keeps the list
await choose('Solo');
check(
	'Solo shows the previewed image alone',
	(await shownName()) === 'blue.png' && !(await page.$('.media-pager')) && !(await page.$('.b64-batch')) && (await page.$$('.b64-drop-shown img')).length === 1,
	await shownName(),
);
await page.keyboard.press('ArrowRight');
await sleep(100);
check('arrows do nothing in Solo', (await shownName()) === 'blue.png');
await dropOn('.canon-split-main', [['solo.png', 12]]);
await sleep(400);
check('a single drop in Solo over a list adds and shows it', (await radios()) === 'Solo* Batch' && (await shownName()) === 'solo.png', `${await radios()} ${await shownName()}`);
await choose('Batch');
check(
	'back in Batch the list is kept, with the new image',
	(await rowNames()).join() === 'red.png,blue.png,pasted.png,dropped.png,solo.png' && (await pager()) === '5 / 5',
	`${(await rowNames()).join()} ${await pager()}`,
);

await page.evaluate(() =>
	document.querySelector('.b64-block .b64-remove').click(),
);
await sleep(100);
check('Remove drops the shown image', (await rowNames()).join() === 'red.png,blue.png,pasted.png,dropped.png' && (await shownName()) === 'dropped.png', `${(await rowNames()).join()} ${await shownName()}`);
check('and its picture leaves the drop zone', (await page.$$('.b64-drop-shown img')).length === 4);
await page.evaluate(() => document.querySelector('.b64-clear').click());
await sleep(300);
check(
	'Clear all empties the list and the skipped',
	(await page.$$('.b64-pick')).length === 0 &&
		(await page.$$('.b64-block')).length === 0 &&
		(await page.$$('.canon-split-sidebar .canon-status')).length === 0,
);
check(
	'the drop zone asks again',
	!(await page.$('.b64-drop-shown')) &&
		(await page.$eval('.b64-drop .canon-drop-zone-prompt', (el) => getComputedStyle(el).visibility)) === 'visible',
);
check(
	'and the banner idles',
	(await page.$eval('canvas.b64-mosaic-text', (el) => el.getAttribute('role'))) === null,
);

// several files dropped in Solo switch to Batch with all of them
await choose('Solo');
await dropOn('.canon-split-main', [['a.png', 10], ['b.png', 14]]);
await sleep(400);
check(
	'a multi-file drop in Solo switches to Batch',
	(await radios()) === 'Solo Batch*' && (await rowNames()).join() === 'a.png,b.png' && (await pager()) === '2 / 2',
	`${await radios()} ${(await rowNames()).join()}`,
);
await dropOn('.canon-split-main', [['c.png', 18]]);
await sleep(400);
await choose('Solo');
await dropOn('.canon-split-main', [['d.png', 20]]);
await sleep(400);
check('Solo shows the added image', (await shownName()) === 'd.png', await shownName());
await choose('Batch');
check(
	'Batch of 3, Solo, add one: Batch shows 4',
	(await rowNames()).join() === 'a.png,b.png,c.png,d.png' && (await pager()) === '4 / 4',
	`${(await rowNames()).join()} ${await pager()}`,
);

// Solo with one image: a new one replaces it
await page.evaluate(() => document.querySelector('.b64-clear').click());
await choose('Solo');
await dropOn('.canon-split-main', [['one.png', 10]]);
await sleep(400);
await dropOn('.canon-split-main', [['two.png', 12]]);
await sleep(400);
await choose('Batch');
check('Solo with one image: a drop replaces it', (await rowNames()).join() === 'two.png', (await rowNames()).join());

// phone: stacked, nothing scrolls sideways
await page.setViewport({ width: 390, height: 844 });
await visit(page, '/tools/base64-image-encoder?b64Sample');
await page.waitForSelector('.b64-block', { timeout: 5000 });
check(
	'phone: no horizontal scroll',
	await page.evaluate(
		() =>
			document.documentElement.scrollWidth <=
			document.documentElement.clientWidth,
	),
);

await finish(browser);
