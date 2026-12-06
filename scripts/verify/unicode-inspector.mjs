// needs npm start first

import { BASE, launch, visit, check, sleep, finish } from './harness.mjs';

const { browser, page } = await launch();
await page
	.browserContext()
	.overridePermissions(BASE, [
		'clipboard-read',
		'clipboard-write',
		'clipboard-sanitized-write',
	]);

const state = () =>
	page.evaluate(() => ({
		text: document.querySelector('.media-marked-source').value,
		marks: Object.fromEntries(
			['invisible', 'bidi', 'confusable', 'mixed', 'nfc', 'space'].map(
				(kind) => [
					kind,
					[...document.querySelectorAll(`.ui-mark--${kind}`)].map(
						(el) => el.textContent,
					),
				],
			),
		),
		flags: Object.fromEntries(
			[...document.querySelectorAll('.ui-flag')].map((el) => [
				el.querySelector('.ui-flag-label').textContent.trim(),
				Number(el.querySelector('.ui-flag-count').textContent),
			]),
		),
		head: document
			.querySelector('.ui-picture-head .canon-figure-said')
			?.textContent.trim(),
		tiles: [...document.querySelectorAll('.canon-tiles-tile')].map((t) =>
			t.textContent.replace(/\s+/g, ' ').trim(),
		),
	}));

const button = (label) =>
	page.evaluateHandle(
		(l) =>
			[...document.querySelectorAll('.unicode-inspector button')].find(
				(b) =>
					b.getAttribute('aria-label') === l ||
					b.textContent.trim() === l,
			),
		label,
	);

await visit(page, '/tools/unicode-inspector');
check(
	'the split fills the sheet',
	await page.evaluate(
		() =>
			document.querySelector('.dt-canon-tool').getBoundingClientRect()
				.height ===
			document.querySelector('.unicode-inspector').getBoundingClientRect()
				.height,
	),
);
const editor = await page.$eval('.media-marked-source', (area) => ({
	inPicture: !!area.closest('.canon-split-sidebar .canon-canvas'),
	dashed: getComputedStyle(area).borderTopStyle,
}));
check('the editor is the picture', editor.inPicture);
check('empty, it is the dashed box', editor.dashed === 'dashed');
check(
	'and the main pane has no text box',
	!(await page.$('.canon-split-main textarea')),
);
check(
	'actions wait for text',
	(await (await button('NFC')).evaluate((b) => b.disabled)) &&
		(await (await button('Strip Invisibles')).evaluate((b) => b.disabled)),
);
check(
	'Inspect waits for text',
	await (await button('Inspect')).evaluate((b) => b.disabled),
);

await page.click('.media-marked-source');
await page.keyboard.type('zero');
await page.keyboard.sendCharacter('\u200B');
await page.keyboard.type('width ');
await page.keyboard.sendCharacter('\u202E');
await page.keyboard.type('evil p');
await page.keyboard.sendCharacter('\u0430');
await page.keyboard.type('ypal cafe');
await page.keyboard.sendCharacter('\u0301');
let s = await state();
check(
	'the zero-width space is marked',
	s.marks.invisible.join() === '\u200B',
	JSON.stringify(s.marks.invisible),
);
check(
	'the RLO override is marked',
	s.marks.bidi.join() === '\u202E',
	JSON.stringify(s.marks.bidi),
);
check(
	'the Cyrillic a is marked as a lookalike',
	s.marks.confusable.join() === '\u0430',
	JSON.stringify(s.marks.confusable),
);
check(
	'its word is marked as mixed scripts',
	s.marks.mixed.join('') === 'p\u0430ypal',
	JSON.stringify(s.marks.mixed),
);
check('the decomposed accent is not NFC', s.marks.nfc.join('') === 'e\u0301');
check(
	'each is counted',
	s.flags.Invisible === 1 &&
		s.flags['Bidi Controls'] === 1 &&
		s.flags.Lookalikes === 1 &&
		s.flags['Mixed Scripts'] === 1 &&
		s.flags['Not NFC'] === 1,
	JSON.stringify(s.flags),
);
check('the head counts the flags', s.head === '5', s.head);
check(
	'counts: code points, UTF-16, UTF-8, graphemes',
	s.tiles.join('|') ===
		'Code Points 29|UTF-16 Units 29|UTF-8 Bytes 35|Graphemes 28',
	s.tiles.join('|'),
);
check(
	'the code point list is gone; Inspect shows code points',
	!(await page.$('.ui-code')),
);

const box = (sel) =>
	page.$eval(sel, (el) => {
		const r = el.getBoundingClientRect();
		return [Math.round(r.x), Math.round(r.y), Math.round(r.width)];
	});
check(
	'the editor sits exactly on the marks',
	JSON.stringify(await box('.media-marked-source')) ===
		JSON.stringify(await box('.media-marked-marks')),
);

// inspect mode
const card = () =>
	page.evaluate(() => {
		const panel = document.querySelector('.ui-card-panel:popover-open');
		if (!panel) return null;
		return {
			code: panel.querySelector('.ui-card-figure').getAttribute('aria-label'),
			name: panel.querySelector('.ui-card-name').textContent.trim(),
			points: [...panel.querySelectorAll('.ui-card-point-code')].map(
				(el) => el.textContent,
			),
			values: Object.fromEntries(
				[...panel.querySelectorAll('.canon-value-line')].map((line) => [
					line.querySelector('.canon-value-line-label').textContent.trim(),
					line.querySelector('.canon-value-line-value').textContent.trim(),
				]),
			),
		};
	});
const grapheme = (text) =>
	page.evaluateHandle(
		(t) =>
			[...document.querySelectorAll('.ui-inspect i')].find(
				(el) => el.textContent === t,
			),
		text,
	);

const passed = () =>
	page.evaluate(async () => {
		const t0 = performance.now();
		while (document.querySelector('.ui-tracers'))
			await new Promise((r) => setTimeout(r, 10));
		return performance.now() - t0;
	});
const noStamp = () =>
	page.evaluate(
		() => !document.querySelector('.unicode-inspector [class*="ui-stamp"]'),
	);
// each tracer's trace, its landings and whether every leg is straight along an axis
const traces = () =>
	page.evaluate(() => ({
		tracers: [...document.querySelectorAll('.ui-tracers .ui-tracer')].map(
			(g) => {
				const lines = [...g.querySelectorAll('polyline')];
				const points = lines[0]
					.getAttribute('points')
					.split(' ')
					.map((p) => p.split(',').map(Number));
				return {
					lines: lines.length,
					same: lines.every(
						(l) => l.getAttribute('points') === lines[0].getAttribute('points'),
					),
					points: points.length,
					square: points
						.slice(1)
						.every(
							([x, y], i) =>
								(x === points[i][0]) !== (y === points[i][1]),
						),
				};
			},
		),
		lit: [...document.querySelectorAll('.ui-inspect .ui-lit')].map((el) => ({
			text: el.textContent,
			flagged: el.matches('.ui-mark'),
		})),
	}));

await (await button('Inspect')).click();
const clickedAt = Date.now();
const scanning = await page.evaluate(() => ({
	pressed: document
		.querySelector('.ui-inspect-toggle')
		.getAttribute('aria-pressed'),
	layer: !!document.querySelector('.ui-inspect'),
	inert: document.querySelector('.ui-picture .media-marked').inert,
}));
let traced = await traces();
check(
	'Inspect turns inspect mode on and sends out three tracers',
	scanning.pressed === 'true' &&
		scanning.layer &&
		scanning.inert &&
		traced.tracers.length === 3 &&
		(await noStamp()),
	JSON.stringify({ ...scanning, tracers: traced.tracers.length }),
);
check(
	'each is a head and a fading trail on one trace, every leg horizontal or vertical',
	traced.tracers.every((t) => t.lines === 4 && t.same && t.points >= 3 && t.square),
	JSON.stringify(traced.tracers),
);
check(
	'they visit only the flagged characters, one per flagged run',
	traced.lit.length === 4 && traced.lit.every((h) => h.flagged),
	JSON.stringify(traced.lit),
);
await sleep(150);
const moving = await page.evaluate(() =>
	[...document.querySelectorAll('.ui-tracer polyline')].every(
		(l) => getComputedStyle(l).strokeDashoffset !== l.getAttribute('stroke-dasharray').split(' ')[0] + 'px',
	),
);
check('mid-pass the tracers move along their traces', moving);
await (await grapheme('d')).click();
check(
	'a click during the pass opens the card',
	!!(await page.$('.ui-tracers')) &&
		!!(await page.$('.ui-card-panel:popover-open')),
);
await passed();
const passMs = Date.now() - clickedAt;
check(
	'the pass ends in 600-800 ms, the tracers gone and no stamp',
	passMs >= 600 && passMs < 800 && (await noStamp()),
	`${passMs} ms`,
);
await page.keyboard.press('Escape');
check(
	'every character is an element, a bidi control no longer reorders',
	(await page.$$eval('.ui-inspect i', (els) => els.length)) === 28 &&
		(await page.$eval('.ui-inspect', (el) => el.textContent)) ===
			'zerowidth evil p\u0430ypal cafe\u0301',
);

await (await grapheme('z')).click();
await page.waitForSelector('.ui-card-panel:popover-open .ui-card-name', {
	timeout: 3000,
});
await page.waitForFunction(
	() => document.querySelector('.ui-card-name')?.textContent.trim(),
	{ timeout: 5000 },
);
let c = await card();
check(
	'a plain character opens its card',
	c?.code === 'Code Point, U+007A' &&
		c.name === 'LATIN SMALL LETTER Z' &&
		c.points.length === 0 &&
		c.values.Category === 'Lowercase Letter · Ll' &&
		c.values.Block === 'Basic Latin' &&
		c.values['UTF-8'] === '7A' &&
		c.values['UTF-16'] === '007A',
	JSON.stringify(c),
);
check(
	'next to the character',
	await page.evaluate(() => {
		const at = document.querySelector('.ui-inspect .ui-active');
		const panel = document.querySelector('.ui-card-panel');
		const a = at.getBoundingClientRect();
		const p = panel.getBoundingClientRect();
		return Math.abs(p.top - a.bottom) < 24 && Math.abs(p.left - a.left) < 340;
	}),
);

await (await grapheme('e\u0301')).click();
await sleep(300);
c = await card();
check(
	'a combined character lists its code points',
	c?.code === 'Code Point, U+0065' &&
		c.points.join() === 'U+0065,U+0301',
	JSON.stringify(c),
);
await page.click('.ui-card-panel .ui-card-point:nth-child(2)');
await sleep(200);
c = await card();
check(
	'and each code point opens in the card',
	c?.code === 'Code Point, U+0301' &&
		c.name === 'COMBINING ACUTE ACCENT' &&
		c.values['UTF-8'] === 'CC 81' &&
		c.values.Block === 'Combining Diacritical Marks',
	JSON.stringify(c),
);

const zwsp = await page.$eval('.ui-inspect .ui-box[aria-label="U+200B"]', (el) => {
	const r = el.getBoundingClientRect();
	const style = getComputedStyle(el);
	return {
		width: r.width,
		border: style.borderTopWidth,
		colour: style.borderTopColor,
		danger: getComputedStyle(
			document.querySelector('.unicode-inspector'),
		).getPropertyValue('--ui-invisible'),
	};
});
check(
	'the zero-width space is a visible red box',
	zwsp.width >= 6 && zwsp.border === '2px',
	JSON.stringify(zwsp),
);
await page.click('.ui-inspect .ui-box[aria-label="U+200B"]');
await sleep(300);
c = await card();
check(
	'which opens its card too',
	c?.code === 'Code Point, U+200B' &&
		c.name === 'ZERO WIDTH SPACE' &&
		c.values.Category === 'Format · Cf',
	JSON.stringify(c),
);

await page.keyboard.press('Escape');
await sleep(150);
check('Escape closes the card', !(await card()));
await page.focus('.ui-inspect');
await page.keyboard.press('ArrowRight');
await sleep(250);
c = await card();
check(
	'the arrows walk the characters with the card',
	c?.code === 'Code Point, U+007A',
	JSON.stringify(c),
);
await page.keyboard.press('ArrowRight');
await sleep(250);
c = await card();
check('to the next one', c?.code === 'Code Point, U+0065', JSON.stringify(c));
await page.keyboard.press('Escape');

await (await button('Inspect')).click();
await sleep(150);
check(
	'Inspect again returns to editing',
	!(await page.$('.ui-inspect')) &&
		!(await page.$eval('.ui-picture .media-marked', (el) => el.inert)),
);

await (await button('\\u{…}')).click();
await sleep(200);
const copied = await page.evaluate(() => navigator.clipboard.readText());
check(
	'Copy As escapes the text',
	copied.startsWith('zero\\u{200B}width \\u{202E}evil p\\u{430}ypal'),
	JSON.stringify(copied),
);
check(
	'and the toast shows',
	await page.$eval('.canon-toast', (t) => t.style.opacity === '1'),
);

await (await button('NFC')).click();
await sleep(100);
s = await state();
check(
	'NFC composes the accent',
	s.text.endsWith('caf\u00e9') && s.flags['Not NFC'] === 0,
	JSON.stringify(s.text.slice(-5)),
);
await (await button('NFD')).click();
await sleep(100);
s = await state();
check('NFD decomposes it again', s.text.endsWith('cafe\u0301'));

await (await button('Strip Invisibles')).click();
await sleep(100);
s = await state();
check(
	'Strip Invisibles drops the zero-width space and the override',
	s.text === 'zerowidth evil p\u0430ypal cafe\u0301' &&
		s.flags.Invisible === 0 &&
		s.flags['Bidi Controls'] === 0,
	JSON.stringify(s.text),
);
check('the lookalike stays flagged', s.flags.Lookalikes === 1);

const started = Date.now();
await page.$eval('.media-marked-source', (el) => {
	el.value = 'word\u200B '.repeat(20000);
	el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForFunction(
	() =>
		document.querySelector('.ui-flag-count')?.textContent === '20000',
	{ timeout: 5000 },
);
const took = Date.now() - started;
check('100k characters inspect under 400 ms', took < 400, `${took} ms`);

// tooltips and info
const tips = await page.evaluate(() =>
	['NFC', 'NFD', 'NFKC', 'NFKD'].map((form) => {
		const b = [
			...document.querySelectorAll('.unicode-inspector button'),
		].find((x) => x.textContent.trim() === form);
		const tip = document.getElementById(b.getAttribute('aria-describedby'));
		return !!tip?.matches('.canon-tooltip') && !!tip.textContent.trim();
	}),
);
check('NFC, NFD, NFKC and NFKD each carry a tooltip', tips.every(Boolean));
const nfc = await button('NFC');
await nfc.hover();
await sleep(200);
check(
	'hovering NFC shows it',
	!!(await page.$('.canon-tooltip:popover-open')),
);
await page.mouse.move(0, 0);
const infos = await page.$$eval('.ui-flag .dt-info-open', (els) =>
	els.map((el) => el.getAttribute('aria-label')),
);
check(
	'every flag has a named info button',
	infos.join() ===
		'About Invisible,About Bidi Controls,About Unusual Spaces,About Controls,About Lookalikes,About Mixed Scripts,About Not NFC',
	infos.join(),
);
await (await button('About Bidi Controls')).click();
await sleep(200);
check(
	'which opens its explanation',
	await page.evaluate(() => {
		const open = document.querySelector('.dt-info:popover-open');
		return (
			open?.querySelector('[role="dialog"]').getAttribute('aria-label') ===
				'Bidi Controls' && !!open.querySelector('.dt-info-text').textContent.trim()
		);
	}),
);
await page.keyboard.press('Escape');

// files: drop onto the editor, paste
const dropText = 'dropped p\u0430ypal\u200B\n';
await page.$eval(
	'.media-marked-source',
	(el, text) => {
		const data = new DataTransfer();
		data.items.add(new File([text], 'mangled.txt', { type: 'text/plain' }));
		el.dispatchEvent(
			new DragEvent('dragover', { dataTransfer: data, bubbles: true, cancelable: true }),
		);
		el.dispatchEvent(
			new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
		);
	},
	dropText,
);
await sleep(300);
s = await state();
check(
	'dropping a .txt onto the editor loads its text',
	s.text === dropText && s.flags.Invisible === 1 && s.flags.Lookalikes === 1,
	JSON.stringify(s.text),
);
await page.evaluate(() => {
	const data = new DataTransfer();
	data.items.add(new File(['pasted\u00A0file'], 'notes.md', { type: '' }));
	document.dispatchEvent(
		new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
	);
});
await sleep(300);
s = await state();
check(
	'pasting a text file loads it too',
	s.text === 'pasted\u00A0file' && s.flags['Unusual Spaces'] === 1,
	JSON.stringify(s.text),
);

// the pass on 10k characters
await page.$eval('.media-marked-source', (el) => {
	el.value = 'Lorem ipsum p\u0430ypal \u200Bcafe\u0301 dolor sit amet.\n'.repeat(250);
	el.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(300);
const pass = await page.evaluate(async () => {
	const toggle = document.querySelector('.ui-inspect-toggle');
	const t0 = performance.now();
	toggle.click();
	while (!document.querySelector('.ui-inspect'))
		await new Promise((r) => setTimeout(r));
	const rendered = performance.now() - t0;
	await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
	return {
		chars: document.querySelector('.media-marked-source').value.length,
		graphemes: document.querySelectorAll('.ui-inspect i').length,
		rendered: Math.round(rendered),
		painted: Math.round(performance.now() - t0),
	};
});
check(
	'the inspection pass on 10k characters renders under 400 ms',
	pass.chars >= 10000 && pass.painted < 400,
	`${pass.chars} chars, ${pass.graphemes} graphemes, ${pass.rendered} ms to the layer, ${pass.painted} ms to paint`,
);
traced = await traces();
check(
	'on 10k: three tracers split nine flagged landings, every leg square',
	traced.tracers.length === 3 &&
		traced.tracers.every((t) => t.square) &&
		traced.lit.length === 9 &&
		traced.lit.every((h) => h.flagged),
	JSON.stringify(traced.tracers),
);
const tenkPass = await passed();
check(
	'and the tracers finish under 800 ms from the click',
	tenkPass + pass.painted < 800,
	`${Math.round(tenkPass + pass.painted)} ms from the click`,
);
const clickTook = await page.evaluate(async () => {
	const el = document.querySelectorAll('.ui-inspect i')[9000];
	const t0 = performance.now();
	el.click();
	await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
	return Math.round(performance.now() - t0);
});
check(
	'and a card deep in it opens under 400 ms',
	clickTook < 400 && !!(await card()),
	`${clickTook} ms`,
);
await page.keyboard.press('Escape');
await (await button('Inspect')).click();

// reduced motion: an instant switch
await page.emulateMediaFeatures([
	{ name: 'prefers-reduced-motion', value: 'reduce' },
]);
await (await button('Inspect')).click();
const reduced = await page.evaluate(() => ({
	layer: !!document.querySelector('.ui-inspect'),
	scanning: !!document.querySelector('.ui-picture--scanning, .ui-tracers'),
}));
check(
	'under reduced motion Inspect switches at once, no tracers, no stamp',
	reduced.layer && !reduced.scanning && (await noStamp()),
	JSON.stringify(reduced),
);
await page.emulateMediaFeatures([]);

await (await button('Clear')).click();
await sleep(100);
await page.click('.media-marked-source');
await page.keyboard.type('ab');
await sleep(100);
s = await state();
check(
	'Clear leaves inspect mode, so typing goes on',
	s.text === 'ab' && !(await page.$('.ui-inspect')),
	JSON.stringify(s.text),
);

await (await button('Inspect')).click();
traced = await traces();
await passed();
check(
	'clean text: tracers visit random characters, then go, with no stamp',
	traced.tracers.length === 2 &&
		traced.tracers.every((t) => t.square) &&
		traced.lit.length === 2 &&
		!(await page.$('.ui-tracers')) &&
		(await noStamp()),
	JSON.stringify(traced),
);

await finish(browser);
