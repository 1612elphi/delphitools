// code-genny: the canon port on qr-genny's code sheet picture
//
// Usage: npm start, then node scripts/verify/code-genny.mjs

import {
	BASE,
	launch,
	visit,
	check,
	finish,
	sleep,
	captureObjectUrl,
} from './harness.mjs';
import { readExport } from './barcode-reader.mjs';

const { browser, page } = await launch();
await page
	.browserContext()
	.overridePermissions(BASE, [
		'clipboard-read',
		'clipboard-write',
		'clipboard-sanitized-write',
	]);
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' });

const picture = () =>
	page.evaluate(() => {
		const host = document.querySelector('.code-sheet');
		const canvas = host.querySelector('canvas');
		return {
			label: canvas.getAttribute('aria-label'),
			role: canvas.getAttribute('role'),
			caption: host.querySelector('.code-sheet-name')?.textContent.trim(),
			figure:
				host.querySelector('.canon-figure-said')?.textContent.trim() ?? '',
			empty: !!host.querySelector('.code-sheet-empty'),
		};
	});
const tiles = () =>
	page.$$eval('.code-genny .canon-tiles-value', (els) =>
		els.map((el) => el.textContent.trim()),
	);
const type = async (text) => {
	await page.$eval('.cg-content', (el) => {
		el.focus();
		el.select();
	});
	await page.keyboard.type(text);
	await sleep(100);
};
const pick = async (label, name) => {
	await page.$$eval(
		`.code-genny [aria-label="${label}"] button`,
		(els, n) => els.find((e) => e.textContent.trim() === n)?.click(),
		name,
	);
	await sleep(150);
};
const error = () =>
	page.$eval('.code-genny', (el) =>
		el.querySelector('.cg-error')?.textContent.trim(),
	);

await visit(page, '/tools/code-genny');
await page.waitForFunction(() => !!document.querySelector('.code-sheet'));

check(
	'the split fills the sheet',
	await page.evaluate(() => {
		const sheet = document.querySelector('.dt-canon-tool');
		const split = document.querySelector('.code-genny');
		return (
			Math.abs(
				sheet.getBoundingClientRect().height -
					split.getBoundingClientRect().height,
			) < 1
		);
	}),
);
const field = await page.evaluate(() => {
	const main = document.querySelector('.canon-split-main');
	const first = main.querySelector('textarea, input');
	const box = document.querySelector('.cg-content');
	return {
		first: first === box,
		height: box.getBoundingClientRect().height,
		font: parseFloat(getComputedStyle(box).fontSize),
	};
});
check('the content is the first field', field.first);
check(
	'at primary height in the big-number size',
	field.height >= 68 && field.font >= 32,
	`${field.height} px, ${field.font} px`,
);
let p = await picture();
check('empty: the picture says what to do', p.empty && p.role === 'img');
check(
	'empty: Copy and Export are off',
	await page.$eval('.cg-copy', (el) => el.disabled) &&
		(await page.$eval('.cg-export', (el) => el.disabled)),
);

await type('Hello delphi');
p = await picture();
check('typing is live: the picture is the content', p.label === 'Hello delphi', p.label);
check('captioned with the type and its written size', p.caption === 'Data Matrix' && /× \d+/.test(p.figure), `${p.caption} ${p.figure}`);
check('tiles: modules, characters, contrast', (await tiles()).join(',') === '16 × 16,12,21:1', (await tiles()).join(','));
await page.$eval('.cg-content', (el) => el.blur());
await page.click('.cg-content');
await sleep(100);
check(
	'focus selects the whole content',
	await page.$eval('.cg-content', (el) => el.selectionStart === 0 && el.selectionEnd === el.value.length),
);

// every type renders
const types = await page.$$eval('.code-genny [aria-label="Code Type"] button', (els) =>
	els.map((e) => e.textContent.trim()),
);
check('eight types', types.length === 8, types.join(', '));
const samples = {
	'Micro QR': 'Hello',
	'Data Matrix': 'ABC123',
	'Aztec Code': 'ABC123',
	PDF417: 'ABC123',
	'Code 128': 'ABC-12345',
	'Code 39': 'CODE39',
	'EAN-13': '590123412345',
	'UPC-A': '01234567890',
};
const rendered = [];
for (const name of types) {
	await pick('Code Type', name);
	await type(samples[name]);
	p = await picture();
	if (!p.empty && p.caption === name) rendered.push(name);
}
check('each type draws its code', rendered.length === 8, rendered.join(', '));
check('UPC-A shows its check digit', (await tiles()).at(-1) === '5', (await tiles()).join(','));

await pick('Code Type', 'EAN-13');
await type('5901234123458');
check('a wrong check digit says what it should be', /^Check digit should be 7/.test((await error()) ?? ''), await error());
check('and draws nothing', (await picture()).empty);
await type('5901234123457');
check('the right one draws', !(await picture()).empty && !(await error()));
check('the check digit tile', (await tiles()).at(-1) === '7');

await pick('Code Type', 'Code 39');
await type('abc');
check('Code 39 takes uppercase only, as typed', (await page.$eval('.cg-content', (el) => el.value)) === 'ABC');
await type('a€b');
check('characters a type cannot hold are dropped', (await page.$eval('.cg-content', (el) => el.value)) === 'AB');

// numbers and padding redraw
await pick('Code Type', 'Code 128');
await type('ABC');
const before = (await picture()).figure;
await page.$$eval('.code-genny .canon-row', (rows) =>
	rows.find((r) => r.textContent.includes('Show numbers'))?.querySelector('input')?.click(),
);
await sleep(150);
check('Show numbers off drops the text band', (await picture()).figure !== before, `${before} -> ${(await picture()).figure}`);

// export and copy
await captureObjectUrl(page);
await page.click('.cg-export');
await sleep(300);
const png = await page.evaluate(async () => {
	const blob = window.__result;
	if (!blob) return null;
	const bitmap = await createImageBitmap(blob);
	return { type: blob.type, width: bitmap.width, height: bitmap.height };
});
const shown = (await picture()).figure.match(/(\d+) × (\d+)/);
check(
	'Export writes a PNG at the shown size',
	png?.type === 'image/png' && shown && png.width === Number(shown[1]) && png.height === Number(shown[2]),
	`${JSON.stringify(png)} vs ${shown?.[0]}`,
);
await pick('Format', 'SVG');
await page.click('.cg-export');
await sleep(300);
const svg = await page.evaluate(async () => {
	const blob = window.__result;
	const text = await blob.text();
	const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
	return { type: blob.type, rects: doc.querySelectorAll('rect').length, root: doc.documentElement.nodeName };
});
check('SVG export is an SVG of rects', svg.type === 'image/svg+xml' && svg.root === 'svg' && svg.rects > 10, JSON.stringify(svg));
await page.click('.cg-copy');
await sleep(200);
const copied = await page.evaluate(() => navigator.clipboard.readText());
check('Copy in SVG copies the markup', copied.startsWith('<svg'), copied.slice(0, 20));
check('and the toast shows', await page.$eval('.canon-toast', (el) => el.style.opacity === '1'));
await pick('Format', 'PNG');
await page.click('.cg-copy');
await sleep(300);
check(
	'Copy in PNG puts an image on the clipboard',
	await page.evaluate(async () => {
		const items = await navigator.clipboard.read();
		return items.some((i) => i.types.includes('image/png'));
	}),
);

// transparent
await page.$$eval('.code-genny .canon-row', (rows) =>
	rows.find((r) => r.textContent.trim().startsWith('Transparent'))?.querySelector('input')?.click(),
);
await sleep(150);
check('Transparent turns the background off', await page.$eval('.cg-background', (el) => el.inert));

// solo and batch
check(
	'Input reads Solo / Batch',
	(await page.$$eval('.code-genny [aria-label="Input"] button', (els) => els.map((e) => e.textContent.trim()).join('/'))) === 'Solo/Batch',
);
const soloText = await page.$eval('.cg-content', (el) => el.value);
await pick('Input', 'Batch');
const rowValues = () => page.$$eval('.cg-batch-row .canon-text-cell', (els) => els.map((el) => el.value));
check('Batch starts with the solo entry', JSON.stringify(await rowValues()) === JSON.stringify([soloText]), JSON.stringify(await rowValues()));
check('the Code Type picker stays', !!(await page.$('.code-genny [aria-label="Code Type"]')));
await page.$$eval('.code-genny .cg-batch-row button', (els) => els.find((e) => e.getAttribute('aria-label') === 'Remove item')?.click());
await sleep(100);
check('Batch shows its list', !!(await page.$('.cg-batch-run')) && (await page.$eval('.cg-batch-run', (el) => el.disabled)));
const addItem = () => page.$$eval('.code-genny button', (els) => els.find((e) => e.textContent.trim() === 'Add Item')?.click());
const shownRow = () => page.$$eval('.cg-batch-row', (rows) => rows.findIndex((r) => r.getAttribute('aria-current') === 'true'));
await addItem();
await addItem();
await sleep(100);
check('Add Item previews the new row', (await shownRow()) === 1, String(await shownRow()));
check(
	'the shown row is highlighted',
	await page.$eval('.cg-batch-row[aria-current="true"] .cg-batch-index', (el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'),
);
const cells = await page.$$('.cg-batch-row .canon-text-cell');
await cells[0].type('ONE');
await cells[1].type('TWO');
await captureObjectUrl(page);
await page.click('.cg-batch-run');
await page.waitForFunction(() => window.__result?.type === 'application/zip', { timeout: 10000 }).catch(() => {});
check(
	'Generate & Download ZIP saves a zip, a thumbnail per item',
	(await page.evaluate(() => window.__result?.type)) === 'application/zip' &&
		(await page.$$('.cg-batch-thumb')).length === 2,
);

// batch preview paging
await addItem();
await sleep(100);
await (await page.$$('.cg-batch-row .canon-text-cell'))[2].type('THREE');
await page.$eval('.cg-batch-row .canon-text-cell', (el) => el.focus());
await sleep(100);
const pager = () => page.$eval('.media-pager-text', (el) => el.textContent.trim());
const previewed = async () => (await picture()).label;
check('focusing a row previews it', (await pager()) === '1 / 3' && (await previewed()).includes('ONE') && (await shownRow()) === 0, `${await pager()} ${await previewed()}`);
await page.keyboard.press('ArrowRight');
await sleep(100);
check('arrows inside a list field leave the preview', (await pager()) === '1 / 3');
await page.click('.media-pager-forward');
await page.click('.media-pager-forward');
await sleep(100);
check('Next twice shows the third item', (await pager()) === '3 / 3' && (await previewed()).includes('THREE') && (await shownRow()) === 2, `${await pager()} ${await previewed()}`);
check('Next disables on the last item', await page.$eval('.media-pager-forward', (el) => el.disabled));
await page.keyboard.press('ArrowRight');
await sleep(100);
check('ArrowRight clamps on the last item', (await pager()) === '3 / 3');
await page.keyboard.press('ArrowLeft');
await sleep(100);
check('ArrowLeft steps back', (await pager()) === '2 / 3' && (await previewed()).includes('TWO'), `${await pager()} ${await previewed()}`);
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('ArrowLeft');
await sleep(100);
check('ArrowLeft clamps on the first item', (await pager()) === '1 / 3');
await page.keyboard.press('ArrowRight');
await sleep(100);
await pick('Input', 'Solo');
check('Solo keeps its own text', (await page.$eval('.cg-content', (el) => el.value)) === soloText);
check('Solo hides the pager', !(await page.$('.media-pager-text')));
await page.keyboard.press('ArrowRight');
await pick('Input', 'Batch');
check('Batch -> Solo -> Batch keeps the list', JSON.stringify(await rowValues()) === '["ONE","TWO","THREE"]', JSON.stringify(await rowValues()));

await visit(page, '/tools/code-genny?codeKind=6&codeText=590123412345&codePadding=4&codeFormat=1');
await sleep(500);
check(
	'?codeKind= ?codeText= ?codePadding= ?codeFormat= set up a state',
	(await picture()).caption === 'EAN-13' &&
		(await page.$eval('.cg-content', (el) => el.value)) === '590123412345' &&
		(await page.$eval('[aria-label="Format"] button:last-child', (el) => el.getAttribute('aria-checked') === 'true' || el.classList.contains('canon-button--selected'))),
);

await page.setViewport({ width: 390, height: 844 });
await visit(page, '/tools/code-genny?codeText=Hello');
const narrow = await page.evaluate(() => {
	const body = document.querySelector('.canon-split-body');
	const picture = document.querySelector('.canon-split-sidebar .canon-canvas');
	const before = picture.getBoundingClientRect().height;
	body.scrollTop = body.scrollHeight;
	return new Promise((resolve) =>
		requestAnimationFrame(() =>
			requestAnimationFrame(() =>
				resolve({
					wide: getComputedStyle(body).getPropertyValue('--canon-split-layout').trim(),
					overflow:
						document.documentElement.scrollWidth > window.innerWidth ||
						body.scrollWidth > body.clientWidth,
					before,
					after: picture.getBoundingClientRect().height,
				}),
			),
		),
	);
});
check('390 px: one column', narrow.wide === 'stacked', narrow.wide);
check('390 px: no horizontal scroll', !narrow.overflow);
check('390 px: the picture collapses as the page scrolls', narrow.after < narrow.before, `${narrow.before} -> ${narrow.after}`);

// extended characters: exports read back with zxing
await page.setViewport({ width: 1300, height: 1000 });
await visit(page, '/tools/code-genny');
await page.waitForFunction(() => !!document.querySelector('.code-sheet'));
await captureObjectUrl(page);
const setContent = async (text) => {
	await page.$eval(
		'.cg-content',
		(el, t) => {
			el.value = t;
			el.dispatchEvent(new Event('input', { bubbles: true }));
			window.__result = null;
		},
		text,
	);
	await sleep(250);
};
const exported = async (text) => {
	await setContent(text);
	await page.click('.cg-export');
	await page.waitForFunction(() => window.__result, { timeout: 3000 }).catch(() => {});
	return readExport(page);
};
const exportOff = () => page.$eval('.cg-export', (el) => el.disabled);
await pick('Code Type', 'Data Matrix');
await setContent('h\u00e9llo');
check(
	'switch off: the character stays, is named, and nothing exports',
	(await page.$eval('.cg-content', (el) => el.value)) === 'h\u00e9llo' &&
		(await error()) === 'Unsupported characters: \u00e9' &&
		(await exportOff()),
	await error(),
);
await page.click('.cg-extended input');
await sleep(150);
for (const name of ['Micro QR', 'Data Matrix', 'Aztec Code', 'PDF417']) {
	await pick('Code Type', name);
	for (const text of ['h\u00e9llo', '\u256d\u2229\u256e', '\u{1f44b}', 'plain 1']) {
		const read = await exported(text);
		check(`${name} reads back ${text}`, read === text, String(read));
	}
}
await pick('Code Type', 'Code 128');
await setContent('h\u00e9llo');
check(
	'Code 128 has no switch and still names the character',
	!(await page.$('.cg-extended')) &&
		(await error()) === 'Unsupported characters: \u00e9' &&
		(await exportOff()),
);
check('Code 128 reads back ASCII', (await exported('ABC-1')) === 'ABC-1');

await finish(browser);
