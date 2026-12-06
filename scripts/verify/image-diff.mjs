// the canon image-diff: slots, paste and drop, stats on a known rectangle, modes, swipe keys, alignment, export

import {
	launch,
	visit,
	check,
	finish,
	sleep,
	captureObjectUrl,
} from './harness.mjs';

const { browser, page } = await launch();
await visit(page, '/tools/image-diff');

check(
	'the split fills the sheet',
	await page.evaluate(
		() =>
			document.querySelector('.dt-canon-tool').getBoundingClientRect()
				.height ===
			document.querySelector('.image-diff').getBoundingClientRect().height,
	),
);

const state = () =>
	page.evaluate(() => {
		const tiles = Object.fromEntries(
			[...document.querySelectorAll('.idiff-stats .canon-tiles-tile, .idiff-stats > *')]
				.map((tile) => [
					tile.querySelector('.canon-tiles-label')?.textContent.trim(),
					tile.querySelector('.canon-tiles-value')?.textContent.trim(),
				])
				.filter(([label]) => label),
		);
		const swipe = document.querySelector('.idiff-frame--swipe');
		const box = document.querySelector('.idiff-box');
		return {
			slots: [...document.querySelectorAll('.idiff-slot')].map((s) =>
				s.className.includes('idiff-slot--a') ? 'a' : 'b',
			),
			prompt: document.querySelector('.idiff-slot .media-slot-prompt')
				?.textContent.trim(),
			rows: [...document.querySelectorAll('.idiff-row .canon-row-detail')].map(
				(d) => d.textContent.trim(),
			),
			tiles,
			mode: ['swipe', 'onion', 'difference', 'side'].find((m) =>
				document.querySelector(`.idiff-frame--${m}`),
			),
			value: swipe?.getAttribute('aria-valuenow'),
			box: box?.getAttribute('style'),
			boxes: document.querySelectorAll('.idiff-box').length,
			differ: !!document.querySelector('.idiff-differ'),
			align: !!document.querySelector('.idiff-align'),
			opacity: !!document.querySelector('.idiff-opacity'),
			exportOff: document.querySelector('.idiff-download').disabled,
			scrolls:
				document.documentElement.scrollWidth >
				document.documentElement.clientWidth,
		};
	});

let s = await state();
check(
	'empty: two dashed slots, A and B',
	s.slots.join() === 'a,b' && s.prompt === 'Drop an image here',
	s.slots.join(),
);
check(
	'empty: stats dashes, export off',
	s.tiles.Changed === '—' && s.exportOff,
	JSON.stringify(s.tiles),
);

// A 200 x 100 blue; B the same with a 50 x 20 red block at 40, 30
await page.evaluate(() => {
	const make = (width, height, name, block) => {
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext('2d');
		context.fillStyle = '#3366cc';
		context.fillRect(0, 0, width, height);
		if (block) {
			context.fillStyle = '#ff0000';
			context.fillRect(...block);
		}
		return new Promise((resolve) =>
			canvas.toBlob(
				(blob) => resolve(new File([blob], name, { type: 'image/png' })),
				'image/png',
			),
		);
	};
	window.__files = Promise.all([
		make(200, 100, 'a.png'),
		make(200, 100, 'b.png', [40, 30, 50, 20]),
		make(100, 50, 'small.png'),
		make(100, 200, 'tall-a.png'),
		make(100, 200, 'tall-b.png', [30, 40, 20, 50]),
	]);
});

const dropFiles = (indices) =>
	page.evaluate(async (indices) => {
		const files = await window.__files;
		const data = new DataTransfer();
		for (const i of indices) data.items.add(files[i]);
		document
			.querySelector('.image-diff')
			.dispatchEvent(
				new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
			);
	}, indices);

const pasteFile = (index) =>
	page.evaluate(async (index) => {
		const files = await window.__files;
		const data = new DataTransfer();
		data.items.add(files[index]);
		document.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
		);
	}, index);

const settled = async () => {
	await page.waitForFunction(
		() =>
			!document.querySelector('.idiff-busy') &&
			document.querySelector('.idiff-stats')?.textContent.includes('px'),
		{ timeout: 10000 },
	);
	await sleep(100);
};

await dropFiles([0]);
await sleep(500);
s = await state();
check(
	'a drop fills A, B stays a slot',
	s.rows[0]?.startsWith('a.png') && s.rows[1] === '—' && s.slots.join() === 'b',
	s.rows.join(' | '),
);

await pasteFile(1);
const started = Date.now();
await settled();
const small = Date.now() - started;
s = await state();
check('a paste fills the empty B', s.rows[1]?.startsWith('b.png'), s.rows[1]);
check('swipe is the first mode', s.mode === 'swipe', s.mode);
check(
	'changed pixels and share on the known block',
	s.tiles.Changed === '1,000 px' && s.tiles.Share === '5%',
	`${s.tiles.Changed} ${s.tiles.Share}`,
);
check(
	'bounding box and origin',
	s.tiles.Box === '50 × 20' && s.tiles.Origin === '40, 30',
	`${s.tiles.Box} @ ${s.tiles.Origin}`,
);
check('max delta', s.tiles['Max delta'] === '204', s.tiles['Max delta']);
check(
	'the box is drawn on the picture',
	/left: 20%; top: 30%; width: 25%; height: 20%/.test(s.box ?? ''),
	s.box,
);
check('same sizes: no alignment', !s.differ && !s.align);
check('export is on', !s.exportOff);

// swipe keys
await page.focus('.idiff-frame--swipe');
const keys = [];
for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowLeft', 'Home', 'End']) {
	await page.keyboard.press(key);
	await sleep(30);
	keys.push((await state()).value);
}
check(
	'arrows, Home and End move the swipe',
	keys.join() === '55,50,45,0,100',
	keys.join(),
);
await page.keyboard.press('Home');
await sleep(30);
check(
	'the divider follows',
	await page.evaluate(() =>
		document.querySelector('.idiff-divider').getAttribute('style').includes('--idiff-split: 0'),
	),
);

const pickMode = async (label) => {
	await page.evaluate((label) => {
		[...document.querySelectorAll('.idiff-modes button')]
			.find((b) => b.textContent.trim() === label)
			.click();
	}, label);
	await sleep(150);
	return state();
};

s = await pickMode('Onion skin');
check('onion: B layered with an opacity slider', s.mode === 'onion' && s.opacity);
const opacity = () =>
	page.evaluate(() => document.querySelector('.idiff-frame--onion .idiff-layer').style.opacity);
const before = await opacity();
await page.focus('.idiff-opacity [role="slider"], .idiff-opacity');
await page.keyboard.press('ArrowRight');
await sleep(50);
check('arrows step the opacity', Number(await opacity()) > Number(before), `${before} → ${await opacity()}`);

s = await pickMode('Difference');
const heat = await page.evaluate(() => {
	const canvas = document.querySelector('.idiff-heatmap');
	const context = canvas.getContext('2d');
	const inside = [...context.getImageData(60, 40, 1, 1).data];
	const outside = [...context.getImageData(5, 5, 1, 1).data];
	return { width: canvas.width, height: canvas.height, inside, outside, name: canvas.getAttribute('aria-label') };
});
check(
	'difference: full-size heatmap, changed lit, the rest dimmed',
	s.mode === 'difference' &&
		heat.width === 200 &&
		heat.height === 100 &&
		heat.inside[0] === 255 &&
		heat.inside[3] === 255 &&
		heat.outside[3] < 128 &&
		!!heat.name,
	JSON.stringify(heat),
);

s = await pickMode('Side by side');
check('side by side: two panes, a box on each', s.mode === 'side' && s.boxes === 2, `${s.mode} ${s.boxes}`);

// side by side geometry: arrangement, and each box over its block (as fractions of the pane)
const sideGeometry = () =>
	page.evaluate(() => {
		const [p, q] = [...document.querySelectorAll('.idiff-pane')].map((e) => e.getBoundingClientRect());
		const boxes = [...document.querySelectorAll('.idiff-pane .idiff-box')].map((e, i) => {
			const b = e.getBoundingClientRect();
			const pane = i ? q : p;
			return [b.left - pane.left, b.top - pane.top, b.width, b.height].map((v, k) =>
				v / (k % 2 ? pane.height : pane.width),
			);
		});
		return {
			row: Math.abs(p.top - q.top) < 1 && q.left > p.right - 1,
			column: Math.abs(p.left - q.left) < 1 && q.top > p.bottom - 1,
			boxes,
		};
	});
const near = (boxes, want) =>
	boxes.length === 2 && boxes.every((b) => b.every((v, k) => Math.abs(v - want[k]) < 0.02));
let g = await sideGeometry();
check(
	'side by side, landscape: panes stack, boxes line up',
	g.column && near(g.boxes, [0.2, 0.3, 0.25, 0.2]),
	JSON.stringify(g),
);
await dropFiles([3, 4]);
await settled();
g = await sideGeometry();
check(
	'side by side, portrait: panes in a row, boxes line up',
	g.row && near(g.boxes, [0.3, 0.2, 0.2, 0.25]),
	JSON.stringify(g),
);
await dropFiles([0, 1]);
await settled();

// threshold
await page.focus('.idiff-threshold [role="slider"], .idiff-threshold');
await page.keyboard.press('End');
await sleep(400);
s = await state();
check(
	'a threshold over the max delta: nothing changed, no box',
	s.tiles.Changed === '0 px' && s.tiles.Box === '—' && s.boxes === 0,
	`${s.tiles.Changed} ${s.tiles.Box}`,
);
await page.keyboard.press('Home');
await sleep(400);
s = await state();
check('threshold back to 0: the block again', s.tiles.Changed === '1,000 px', s.tiles.Changed);

// swap
await page.click('.idiff-swap');
await settled();
s = await state();
check(
	'swap exchanges A and B',
	s.rows[0]?.startsWith('b.png') && s.rows[1]?.startsWith('a.png') && s.tiles.Changed === '1,000 px',
	s.rows.join(' | '),
);

// export
await captureObjectUrl(page);
await page.click('.idiff-download');
await sleep(500);
const exported = await page.evaluate(async () => {
	const blob = window.__result;
	if (!blob) return null;
	const bitmap = await createImageBitmap(blob);
	return { type: blob.type, width: bitmap.width, height: bitmap.height };
});
check(
	'Download PNG saves the full-size heatmap',
	exported?.type === 'image/png' && exported.width === 200 && exported.height === 100,
	JSON.stringify(exported),
);

// different sizes: a smaller same-colour B
await page.evaluate(() =>
	[...document.querySelectorAll('.idiff-row--b button')].find((b) => b.textContent.includes('Clear')).click(),
);
await sleep(200);
s = await state();
check('clearing B brings its slot back', s.slots.join() === 'b' && s.tiles.Changed === '—', s.slots.join());
await page.click('.idiff-swap');
await sleep(200);
await pasteFile(0);
await settled();
await pasteFile(2);
await settled();
s = await state();
check('a paste with both full replaces B', s.rows[1]?.startsWith('small.png'), s.rows.join(' | '));
check('sizes differ is said, alignment shown', s.differ && s.align);
check(
	'top left: the uncovered frame changed',
	s.tiles.Changed === '15,000 px' && s.tiles.Share === '75%' && s.tiles.Box === '200 × 100',
	`${s.tiles.Changed} ${s.tiles.Share} ${s.tiles.Box}`,
);
const align = async (label) => {
	await page.evaluate((label) => {
		[...document.querySelectorAll('.idiff-align button')]
			.find((b) => b.textContent.trim() === label)
			.click();
	}, label);
	await settled();
	return state();
};
s = await align('Centre');
check(
	'centre: B sits in the middle',
	s.tiles.Changed === '15,000 px' &&
		/left: 25%; top: 25%; width: 50%; height: 50%/.test(
			await page.evaluate(() =>
				document.querySelectorAll('.idiff-pane .idiff-image')[1].getAttribute('style'),
			),
		),
	s.tiles.Changed,
);
s = await align('Scale B');
check('scale B to A: no change left', s.tiles.Changed === '0 px', s.tiles.Changed);

// two files at once fill both
await dropFiles([1, 0]);
await settled();
s = await state();
check(
	'two dropped files fill A and B',
	s.rows[0]?.startsWith('b.png') && s.rows[1]?.startsWith('a.png'),
	s.rows.join(' | '),
);

// timing on 4000 x 3000
await page.evaluate(() => {
	const make = (name, block) => {
		const canvas = document.createElement('canvas');
		canvas.width = 4000;
		canvas.height = 3000;
		const context = canvas.getContext('2d');
		const g = context.createLinearGradient(0, 0, 4000, 3000);
		g.addColorStop(0, '#123');
		g.addColorStop(1, '#fc8');
		context.fillStyle = g;
		context.fillRect(0, 0, 4000, 3000);
		if (block) {
			context.fillStyle = '#0f0';
			context.fillRect(...block);
		}
		return new Promise((resolve) =>
			canvas.toBlob((blob) => resolve(new File([blob], name, { type: 'image/png' })), 'image/png'),
		);
	};
	window.__files = Promise.all([make('big-a.png'), make('big-b.png', [1000, 1000, 400, 300])]);
	return window.__files;
});
const timing = await page.evaluate(async () => {
	const files = await window.__files;
	let longest = 0;
	const observer = new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) longest = Math.max(longest, entry.duration);
	});
	observer.observe({ type: 'longtask' });
	const t0 = performance.now();
	const data = new DataTransfer();
	for (const file of files) data.items.add(file);
	document
		.querySelector('.image-diff')
		.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
	await new Promise((resolve) => {
		const tick = () =>
			document.querySelector('.idiff-stats').textContent.includes('400 × 300')
				? resolve()
				: requestAnimationFrame(tick);
		tick();
	});
	const total = performance.now() - t0;
	observer.disconnect();
	return { total: Math.round(total), longest: Math.round(longest) };
});
check(
	'4000 × 3000: no main-thread task over 400 ms',
	timing.longest < 400,
	`${timing.total} ms to stats, longest task ${timing.longest} ms (small pair ${small} ms)`,
);

await page.setViewport({ width: 390, height: 844 });
await sleep(400);
s = await state();
check('390 px: no horizontal scroll', !s.scrolls);

await finish(browser);
