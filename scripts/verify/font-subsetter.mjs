// font-subsetter: one centred column, load, live counts, text files, HarfBuzz subset to Basic Latin in four formats, output smaller and loadable, size scale in the output, layout and axes kept, CSS unicode-range, cancel

import { existsSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, launch, visit, check, finish, sleep, captureObjectUrl } from './harness.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fonts = {
	woff2: `${root}public/fonts/Iosevka-400.woff2`,
	variable: `${root}public/fonts/OpenSansCondensedV.woff2`,
	otf: `${root}public/fonts/fluoWrite-Regular.otf`,
	big: process.env.BIG_FONT ?? '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
};
const { browser, page } = await launch({ ignore: [/Font load failed/, /Subset failed/] });
await page.browserContext().overridePermissions(BASE, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
await visit(page, '/tools/font-subsetter');
await captureObjectUrl(page);

const glyphTile = () =>
	page.evaluate(() =>
		[...document.querySelectorAll('.fs-counts .canon-tiles-tile')]
			.find((t) => t.querySelector('.canon-tiles-label').textContent.trim() === 'Glyphs')
			?.querySelector('.canon-tiles-value')
			.textContent.trim(),
	);
// the live glyph count comes back from the worker
const settle = async () => {
	await sleep(250);
	await page
		.waitForFunction(
			() => /\d/.test([...document.querySelectorAll('.fs-counts .canon-tiles-value')].at(-1)?.textContent ?? ''),
			{ timeout: 10000 },
		)
		.catch(() => {});
};
const load = async (file) => {
	const input = await page.$('.font-subsetter input[type="file"]');
	const started = Date.now();
	await input.uploadFile(file);
	await page.waitForSelector('.fs-source .canon-button', { timeout: 30000 }).catch(() => {});
	const ms = Date.now() - started;
	await settle();
	return ms;
};
const clear = async () => {
	await page.evaluate(() => document.querySelector('.fs-source .canon-button')?.click());
	await sleep(150);
};
const pick = (selector, label) =>
	page.evaluate(
		(selector, label) => [...document.querySelectorAll(`${selector} button`)].find((b) => b.textContent.trim() === label).click(),
		selector,
		label,
	);
const runSubset = async () => {
	const started = Date.now();
	await page.click('.media-job-run');
	const progress = await page
		.waitForSelector('.media-job-progress', { timeout: 400 })
		.then(() => Date.now() - started)
		.catch(() => null);
	await page.waitForSelector('.media-job-result, .media-job-run + .canon-status', { timeout: 60000 }).catch(() => {});
	return { ms: Date.now() - started, progress };
};
const state = () =>
	page.evaluate(() => {
		const tiles = Object.fromEntries(
			[...document.querySelectorAll('.fs-counts .canon-tiles-tile')].map((t) => [
				t.querySelector('.canon-tiles-label').textContent.trim(),
				Number(t.querySelector('.canon-tiles-value').textContent.replace(/,/g, '')),
			]),
		);
		const lines = Object.fromEntries(
			[...document.querySelectorAll('.canon-value-line')].map((l) => [
				l.querySelector('.canon-value-line-label')?.textContent.trim(),
				l.querySelector('.canon-value-line-value')?.textContent.trim(),
			]),
		);
		return {
			tiles,
			lines,
			css: document.querySelector('.fs-css .canon-code-block')?.textContent ?? '',
			result: document.querySelector('.media-job-result')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
			failed: !!document.querySelector('.media-job-run + .canon-status'),
			dropped: [...document.querySelectorAll('.fs-dropped .canon-value-line-label')].map((l) => l.textContent.trim()),
			formats: [...document.querySelectorAll('.fs-formats button')].map((b) => b.textContent.trim()),
			disabledFormats: [...document.querySelectorAll('.fs-formats button:disabled')].map((b) => b.textContent.trim()),
			format: document.querySelector('.fs-formats [aria-checked="true"]')?.textContent.trim(),
			note: document.querySelector('.fs-format-note')?.textContent.trim(),
			scale: document.querySelector('.fs-output .canon-compression-scale')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
			scales: document.querySelectorAll('.font-subsetter .canon-compression-scale').length,
			files: [...document.querySelectorAll('.fs-text-file')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
			preview: document.querySelector('.fs-preview') && getComputedStyle(document.querySelector('.fs-preview')).fontFamily,
			error: document.querySelector('.fs-error')?.textContent.trim(),
			bad: document.querySelector('.fs-bad')?.textContent.trim(),
		};
	});
const cssLine = (css) => css.match(/unicode-range.*|format.*/g)?.join(' ');
// every section one column, the same width, centred in the sheet, nothing wider than the page
const layout = () =>
	page.evaluate(() => {
		const sheet = document.querySelector('.font-subsetter').getBoundingClientRect();
		const rows = [...document.querySelectorAll('.font-subsetter .canon-rows--framed')]
			.map((r) => r.getBoundingClientRect())
			.filter((r) => r.width);
		const body = document.querySelector('.font-subsetter .canon-split-body');
		const first = rows[0];
		return {
			sections: rows.length,
			one: new Set(rows.map((r) => Math.round(r.left))).size === 1 && new Set(rows.map((r) => Math.round(r.width))).size === 1,
			width: Math.round(first.width),
			centred: Math.abs(first.left - sheet.left - (sheet.right - first.right)) <= 1,
			scroll: document.documentElement.scrollWidth > document.documentElement.clientWidth || body.scrollWidth > body.clientWidth,
		};
	});
// a FontFace that names the file's format the way the CSS does
const loadsAs = (format) =>
	page.evaluate(async (format) => {
		const url = URL.createObjectURL(window.__result);
		return new FontFace(`verify-hint-${format}`, `url(${url}) format('${format}')`).load().then(
			() => 'loaded',
			(e) => String(e),
		);
	}, format);
// the downloaded file: its size, its sfnt tables when it is one, whether Chrome's sanitiser takes it, and how wide it sets text at two weights
let downloads = 0;
const download = async () => {
	await page.evaluate(() => (window.__result = null));
	await page.click('.media-job-save');
	await sleep(200);
	return page.evaluate(async (family) => {
		const bytes = await window.__result.arrayBuffer();
		const view = new DataView(bytes);
		const tag = (at) => String.fromCharCode(...new Uint8Array(bytes, at, 4));
		const tables = [0x10000, 0x4f54544f].includes(view.getUint32(0))
			? Array.from({ length: view.getUint16(4) }, (_, i) => tag(12 + i * 16))
			: [];
		const face = new FontFace(family, bytes);
		const status = await face.load().then(
			() => 'loaded',
			(e) => String(e),
		);
		let widths = [];
		if (status === 'loaded') {
			document.fonts.add(face);
			widths = ['wght' + ' 300', 'wght' + ' 800'].map((axis) => {
				const span = document.createElement('span');
				span.style.cssText = `position:absolute;font:40px ${family};font-variation-settings:'${axis.slice(0, 4)}' ${axis.slice(5)}`;
				span.textContent = 'Hamburgefonstiv';
				document.body.append(span);
				const width = span.getBoundingClientRect().width;
				span.remove();
				return Math.round(width);
			});
		}
		return { size: bytes.byteLength, signature: tag(0), tables, status, widths };
	}, `verify-out-${downloads++}`);
};

check('the split fills the sheet', await page.evaluate(() => document.querySelector('.dt-canon-tool').getBoundingClientRect().height === document.querySelector('.font-subsetter').getBoundingClientRect().height));
check('empty: the drop slot', !!(await page.$('.font-subsetter .media-slot')));

const openWoff2 = await load(fonts.woff2);
let s = await state();
check('a WOFF2 opens and reads its names', s.lines.Family === 'Iosevka' && s.lines.Style === 'Regular', JSON.stringify(s.lines));
check('and shows glyph count and size', Number(s.lines.Glyphs.replace(/,/g, '')) > 500 && /KB|MB/.test(s.lines.Size), `${s.lines.Glyphs} ${s.lines.Size}`);
const latin = s.tiles;
check('Basic Latin is picked, counts are live', latin.Characters >= 95 && latin.Characters <= 128 && latin.Glyphs > 0, JSON.stringify(latin));
let shape = await layout();
check('one centred column at 1400', shape.sections >= 3 && shape.one && shape.centred && shape.width <= 720 && !shape.scroll, JSON.stringify(shape));
check('no size scale before a subset', (await state()).scales === 0);
check('the glyph count follows the layout to alternates and ligatures', latin.Glyphs > latin.Characters + 1, JSON.stringify(latin));
check('no warning rows', !(await page.$('.font-subsetter .canon-status')));
check('the CSS carries the unicode-range and format', s.css.includes('unicode-range: U+0000-007F;') && s.css.includes("format('woff2')") && s.css.includes("font-family: 'Iosevka'"), cssLine(s.css));
check('the preview is set in the source face', /^fs-source-\d+/.test(s.preview ?? ''), s.preview);

const firstRun = await runSubset();
s = await state();
check('progress shows within 400 ms', firstRun.progress !== null && firstRun.progress < 400, String(firstRun.progress));
check('Subset gives a result', !!s.result && !s.failed, s.result);
check('the size scale sits in the output section', s.scales === 1 && s.scale.includes('Original 30.4 KB') && /WOFF2 \d/.test(s.scale), s.scale);
check('the result glyph count matches the live count', s.result.includes(`${latin.Glyphs} glyphs`), `${s.result} vs ${latin.Glyphs}`);
let out = await download();
const sourceSize = statSync(fonts.woff2).size;
check('the WOFF2 is a WOFF2 and smaller than the source', out.signature === 'wOF2' && out.size < sourceSize / 2, `${out.signature} ${out.size} of ${sourceSize}`);
check('the subset loads through FontFace', out.status === 'loaded', out.status);
check('the preview switches to the subset face', /^fs-subset-\d+/.test(s.preview ?? ''), s.preview);
check('no table is dropped', s.dropped.length === 0, s.dropped.join());

await pick('.fs-formats', 'TTF');
await sleep(100);
check('a format change drops the result', !(await state()).result);
await runSubset();
out = await download();
check('the TTF keeps its layout and hinting', ['glyf', 'cmap', 'name', 'GSUB', 'GPOS', 'GDEF', 'fpgm', 'prep'].every((t) => out.tables.includes(t)), out.tables.join());
check('and loads through FontFace', out.status === 'loaded', out.status);
s = await state();
check('the CSS follows the format', s.css.includes("format('truetype')") && s.css.includes('-subset.ttf'), cssLine(s.css));

await pick('.fs-formats', 'WOFF');
await runSubset();
out = await download();
check('the WOFF is a WOFF and loads', out.signature === 'wOFF' && out.status === 'loaded', `${out.signature} ${out.status}`);
s = await state();
check('a TrueType font offers all four formats', s.formats.join() === 'WOFF2,WOFF,TTF,OTF' && !s.disabledFormats.length && !s.note, `${s.formats} | ${s.disabledFormats}`);
await pick('.fs-formats', 'OTF');
await runSubset();
out = await download();
s = await state();
check('its OTF is an sfnt with the TrueType outlines', out.signature === '\0\x01\0\0' && ['glyf', 'GSUB', 'GPOS', 'fpgm'].every((t) => out.tables.includes(t)), `${JSON.stringify(out.signature)} ${out.tables}`);
check('named .otf, declared opentype', s.result.includes('-subset.otf') && s.css.includes("format('opentype')") && s.css.includes('-subset.otf'), cssLine(s.css));
check('and loads through FontFace, with the opentype hint too', out.status === 'loaded' && (await loadsAs('opentype')) === 'loaded', out.status);
await pick('.fs-formats', 'WOFF2');

await page.click('.fs-text textarea');
await page.keyboard.type('€ß');
await sleep(900);
await settle();
s = await state();
check('typed text adds its characters', s.tiles.Characters === latin.Characters + 2 && !s.result, JSON.stringify(s.tiles));
check('and their glyphs', s.tiles.Glyphs >= latin.Glyphs + 2, JSON.stringify(s.tiles));
check('and the unicode-range lists them', s.css.includes('U+0000-007F, U+00DF, U+20AC'), cssLine(s.css));

// a text file adds its distinct characters, controls left out; drop takes them too
const txt = join(tmpdir(), 'fs-chars.txt');
writeFileSync(txt, 'ÀÉ ÀÉ\nÀ');
await (await page.$('.fs-hidden-input')).uploadFile(txt);
await page.waitForSelector('.fs-text-file', { timeout: 3000 }).catch(() => {});
await settle();
s = await state();
check('an uploaded text file adds its characters', s.tiles.Characters === latin.Characters + 4 && s.css.includes('U+00C0, U+00C9'), `${JSON.stringify(s.tiles)} ${cssLine(s.css)}`);
check('and lists the file with its character count', s.files.length === 1 && s.files[0].startsWith('fs-chars.txt 3 characters'), s.files.join());
await page.evaluate(() => {
	const data = new DataTransfer();
	data.items.add(new File(['ÿÿ'], 'more.txt', { type: 'text/plain' }));
	document.querySelector('.fs-output').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
});
await sleep(200);
await settle();
s = await state();
check('a dropped text file adds its characters', s.tiles.Characters === latin.Characters + 5 && s.files.length === 2 && !!s.lines.Family, `${JSON.stringify(s.tiles)} ${s.files}`);
for (let i = 0; i < 2; i++) await page.click('.fs-text-file .canon-button');
await settle();
s = await state();
check('Remove takes a file and its characters out', s.tiles.Characters === latin.Characters + 2 && !s.files.length, JSON.stringify(s.tiles));

await page.click('.fs-custom');
await page.keyboard.type('U+0400-04FF, nonsense');
await sleep(100);
s = await state();
check('a bad custom entry is flagged', s.bad?.endsWith(': nonsense'), s.bad);
check('the good custom range still counts', s.tiles.Characters >= latin.Characters + 2 && s.css.includes('U+0400-04FF'), `${s.tiles.Characters}`);
await page.$eval('.fs-custom', (el) => {
	el.value = '';
	el.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(100);
await pick('.fs-presets', 'Basic Latin');
await settle();
s = await state();
check('presets toggle off', s.tiles.Characters === 2 && (await page.$eval('.fs-presets button', (b) => b.getAttribute('aria-pressed'))) === 'false', JSON.stringify(s.tiles));
await pick('.fs-presets', 'Basic Latin');

await clear();
check('Clear returns to the slot', !!(await page.$('.font-subsetter .media-slot')));

await load(fonts.variable);
await pick('.fs-formats', 'TTF');
await runSubset();
out = await download();
s = await state();
check('the variable subset keeps layout and axes', ['GSUB', 'GPOS', 'fvar', 'gvar'].every((t) => out.tables.includes(t)) && s.dropped.length === 0, `${out.tables} | dropped ${s.dropped}`);
check('and loads through FontFace', out.status === 'loaded', out.status);
check('and its weight axis still moves', out.widths[1] > out.widths[0], out.widths.join(' → '));
check('the CSS declares the weight axis range', /font-weight: \d+ \d+;/.test(s.css), s.css.match(/font-(weight|stretch).*/g)?.join(' '));
await clear();

await load(fonts.otf);
s = await state();
check('an OTF opens and offers four formats, TTF greyed', s.tiles.Characters > 0 && s.formats.join() === 'WOFF2,WOFF,TTF,OTF' && s.disabledFormats.join() === 'TTF', `${JSON.stringify(s.tiles)} ${s.formats} | ${s.disabledFormats}`);
check('with the reason, and TTF picked before moves to OTF', s.note === 'TTF: CFF outlines' && s.format === 'OTF', `${s.note} ${s.format}`);
await runSubset();
out = await download();
s = await state();
check('a CFF font stays CFF', out.signature === 'OTTO' && out.tables.includes('CFF ') && !out.tables.includes('glyf'), `${out.signature} ${out.tables}`);
check('and loads through FontFace', out.status === 'loaded', out.status);
check('the CSS says opentype', s.css.includes("format('opentype')") && s.css.includes('-subset.otf'), cssLine(s.css));
await clear();

// paste anywhere
await page.evaluate(async (url) => {
	const blob = await (await fetch(url)).blob();
	const data = new DataTransfer();
	data.items.add(new File([blob], 'Iosevka-400.woff2', { type: 'font/woff2' }));
	document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, '/fonts/Iosevka-400.woff2');
await page.waitForSelector('.fs-source .canon-button', { timeout: 10000 }).catch(() => {});
check('a pasted font file opens', (await state()).lines.Family === 'Iosevka');
await clear();

await page.evaluate(() => {
	const input = document.querySelector('.font-subsetter input[type="file"]');
	const data = new DataTransfer();
	data.items.add(new File(['nope'], 'broken.ttf', { type: 'font/ttf' }));
	input.files = data.files;
	input.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForSelector('.fs-error', { timeout: 10000 }).catch(() => {});
s = await state();
check('a broken font says so', s.error === 'Failed to load font. The file may be corrupted or invalid.', s.error);

if (existsSync(fonts.big)) {
	const openBig = await load(fonts.big);
	check('a 23 MB font opens', (await state()).tiles.Glyphs > 0, `${openBig} ms`);
	// main-thread work per selection change, the heaviest live path
	const toggle = await page.evaluate(async () => {
		const button = [...document.querySelectorAll('.fs-presets button')].find((b) => b.textContent.trim() === 'Cyrillic');
		const t = performance.now();
		button.click();
		await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
		return performance.now() - t;
	});
	check('a preset toggle on a big font answers under 400 ms', toggle < 400, `${toggle.toFixed(0)} ms`);
	const countStarted = Date.now();
	await settle();
	const countMs = Date.now() - countStarted;
	const big = await runSubset();
	check('the big font subsets', !!(await state()).result, `${big.ms} ms`);

	await page.click('.fs-custom');
	await page.keyboard.type('U+0000-FFFF');
	await runSubset();
	s = await state();
	check('a subset too large for the HarfBuzz heap fails instead of shipping a broken font', s.failed && !s.result, `${s.failed} ${s.result}`);

	await page.$eval('.fs-custom', (el) => {
		el.value = 'U+0000-5FFF';
		el.dispatchEvent(new Event('input', { bubbles: true }));
	});
	await pick('.fs-formats', 'WOFF2');
	await sleep(300);
	await page.click('.media-job-run');
	await page.waitForSelector('.media-job-cancel', { timeout: 400 });
	await sleep(200);
	await page.click('.media-job-cancel');
	await sleep(100);
	s = await state();
	check('Cancel stops a running subset', !!(await page.$('.media-job-run')) && !s.result && !s.failed);
	await settle();
	check('and the count comes back after it', (await glyphTile()) !== '—', await glyphTile());
	console.log(`  timings: open woff2 ${openWoff2} ms, subset woff2 ${firstRun.ms} ms, open big ${openBig} ms, toggle big ${toggle.toFixed(0)} ms, recount big ${countMs} ms, subset big ${big.ms} ms`);
	await clear();
}

await page.setViewport({ width: 390, height: 844 });
await visit(page, '/tools/font-subsetter');
await load(fonts.woff2);
shape = await layout();
check('one column on a phone, no horizontal scroll', shape.one && !shape.scroll && shape.width <= 390, JSON.stringify(shape));
await runSubset();
s = await state();
shape = await layout();
check('the result and its scale fit the phone', s.scales === 1 && !!s.result && !shape.scroll, JSON.stringify(shape));

await finish(browser);
