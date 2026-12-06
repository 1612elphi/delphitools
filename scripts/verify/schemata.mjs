// BASE_URL=http://localhost:<port> node scripts/verify/schemata.mjs

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BASE, check as record, finish, launch, sleep } from './harness.mjs';

let last = 'start';
const stalled = () => {
	console.log(`\nFAILURES: watchdog, no check for 2 min after "${last}"`);
	process.exit(2);
};
let watchdog = setTimeout(stalled, 120000);
const check = (label, ...rest) => {
	last = label;
	record(label, ...rest);
	clearTimeout(watchdog);
	watchdog = setTimeout(stalled, 120000);
};
const within = (ms, work) =>
	Promise.race([work, sleep(ms).then(() => Promise.reject(new Error(`timed out after "${last}"`)))]);

const { browser, page } = await launch();

async function drop(kind, name, extra = 0) {
	await page.evaluate(
		async (kind, name, extra) => {
			let blob;
			if (kind === 'text') {
				blob = new Blob(['# Title\n\nSome *text* here.\n']);
			} else if (kind === 'svg') {
				blob = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120"><rect width="200" height="120" fill="#c2ad61"/></svg>']);
			} else if (kind === 'png') {
				const canvas = new OffscreenCanvas(32, 16);
				const ctx = canvas.getContext('2d');
				ctx.fillStyle = '#c2ad61';
				ctx.fillRect(0, 0, 32, 16);
				blob = await canvas.convertToBlob({ type: 'image/png' });
			} else if (kind === 'webm') {
				const canvas = document.createElement('canvas');
				canvas.width = 320;
				canvas.height = 180;
				const ctx = canvas.getContext('2d');
				const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm;codecs=vp8' });
				const parts = [];
				recorder.ondataavailable = (e) => parts.push(e.data);
				const stopped = new Promise((resolve) => (recorder.onstop = resolve));
				recorder.start();
				const until = performance.now() + 1000;
				while (performance.now() < until) {
					ctx.fillStyle = `hsl(${performance.now() % 360} 60% 50%)`;
					ctx.fillRect(0, 0, 320, 180);
					await new Promise((resolve) => setTimeout(resolve, 33));
				}
				recorder.stop();
				await stopped;
				blob = new Blob(parts);
			} else {
				const rate = 8000;
				const bytes = new DataView(new ArrayBuffer(44 + rate * 2));
				const tag = (at, s) =>
					[...s].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
				tag(0, 'RIFF');
				bytes.setUint32(4, 36 + rate * 2, true);
				tag(8, 'WAVEfmt ');
				bytes.setUint32(16, 16, true);
				bytes.setUint16(20, 1, true);
				bytes.setUint16(22, 1, true);
				bytes.setUint32(24, rate, true);
				bytes.setUint32(28, rate * 2, true);
				bytes.setUint16(32, 2, true);
				bytes.setUint16(34, 16, true);
				tag(36, 'data');
				bytes.setUint32(40, rate * 2, true);
				for (let i = 0; i < rate; i++)
					bytes.setInt16(
						44 + i * 2,
						Math.sin((2 * Math.PI * 440 * i) / rate) * 20000,
						true,
					);
				blob = new Blob([bytes]);
			}
			const data = new DataTransfer();
			data.items.add(new File([blob], name));
			for (let i = 0; i < extra; i++) data.items.add(new File(['x'], `extra-${i}.txt`));
			document
				.querySelector('.sch-shell')
				.dispatchEvent(
					new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
				);
		},
		kind,
		name,
		extra,
	);
	await page.waitForFunction(
		(name) =>
			document.querySelector('.sch-targets') &&
			[...document.querySelectorAll('.sch-input .canon-row')].some((r) => r.textContent.includes(name)),
		{ timeout: 15000 },
		name,
	);
	// target checks settle
	await sleep(400);
}

// run waits for checks
async function convert() {
	await page.waitForFunction(() => !document.querySelector('.sch-run')?.disabled, { timeout: 30000 });
	await page.click('.sch-run');
}
const text = (selector) =>
	page.$eval(selector, (el) => el.textContent.replace(/\s+/g, ' ').trim());
const count = (selector) => page.$$eval(selector, (els) => els.length);

async function pick(label) {
	const found = await page.evaluate((label) => {
		const button = [...document.querySelectorAll('.sch-targets button')].find(
			(b) => b.textContent.trim() === label,
		);
		button?.click();
		return !!button;
	}, label);
	await sleep(150);
	return found;
}

async function run() {
	await convert();
	await page.waitForSelector('.sch-ticket', { timeout: 30000 });
	// the ticket prints for about 1.9 s
	await sleep(2300);
}

const choose = async (setting, label) => {
	const found = await page.evaluate((setting, label) => {
		const row = [...document.querySelectorAll('.sch-setting')].find((r) => r.textContent.includes(setting));
		const button = [...(row?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim() === label);
		button?.click();
		return !!button;
	}, setting, label);
	await sleep(150);
	return found;
};
const chosen = (setting) =>
	page.evaluate((setting) => {
		const row = [...document.querySelectorAll('.sch-setting')].find((r) => r.textContent.includes(setting));
		return row?.querySelector('[aria-checked="true"]')?.textContent.trim() ?? '';
	}, setting);
const target = () => page.$eval('.sch-targets [aria-checked="true"]', (b) => b.textContent.trim());
const reportRow = (label) =>
	page.$$eval('.sch-paper dl div', (rows, label) => rows.find((r) => r.querySelector('dt').textContent.trim() === label)?.querySelector('dd'), label);
const rowText = (label) =>
	page.$$eval(
		'.sch-paper dl div',
		(rows, label) => rows.find((r) => r.querySelector('dt').textContent.trim() === label)?.querySelector('dd').textContent.trim() ?? '',
		label,
	);
const box = (selector) =>
	page.$eval(selector, (el) => {
		const r = el.getBoundingClientRect();
		return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
	});
const inView = async (selector) => {
	const r = await box(selector);
	const height = await page.evaluate(() => innerHeight);
	return r.top >= 0 && r.bottom <= height;
};
const clipped = (selector) =>
	page.$$eval(selector, (els) =>
		els.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).map((el) => el.textContent.trim()),
	);
const DESKTOP = [[1024, 768], [1280, 720], [1440, 900], [1920, 1080], [2560, 1440]];
// modules centred between bars
async function placed(tag) {
	for (const [width, height] of DESKTOP) {
		await page.setViewport({ width, height });
		await sleep(300);
		const at = await page.evaluate(() => {
			const r = (s) => document.querySelector(s).getBoundingClientRect();
			const run = r('.sch-dock');
			const bar = r('.sch-top');
			const mods = ['.sch-input', '.sch-middle', '.sch-output'].map(r);
			const top = Math.min(...mods.map((m) => m.top));
			const bottom = Math.max(...mods.map((m) => m.bottom));
			const left = Math.min(...mods.map((m) => m.left));
			const right = Math.max(...mods.map((m) => m.right));
			const shell = document.querySelector('.sch-shell');
			return {
				inView: run.top >= 0 && run.bottom <= innerHeight,
				edge: Math.round(innerHeight - run.bottom - bar.top),
				fits: bottom - top <= run.top - bar.bottom,
				dy: Math.round((top + bottom) / 2 - (bar.bottom + run.top) / 2),
				dx: Math.round((left + right) / 2 - innerWidth / 2),
				runX: Math.round((run.left + run.right) / 2 - innerWidth / 2),
				scroll: shell.scrollHeight - shell.clientHeight,
			};
		});
		const size = `${width}x${height}`;
		check(`${tag} ${size}: the run button is in view at the bottom edge`, at.inView && Math.abs(at.edge) <= 1, JSON.stringify(at));
		check(`${tag} ${size}: modules and run button centred across`, Math.abs(at.dx) <= 1 && Math.abs(at.runX) <= 1, JSON.stringify(at));
		if (at.fits) check(`${tag} ${size}: modules centred between bar and run, no scroll`, Math.abs(at.dy) <= 2 && at.scroll === 0, JSON.stringify(at));
	}
	await page.setViewport({ width: 1400, height: 1000 });
	await sleep(300);
}
// legs join slots, 2px
async function legs(tag) {
	for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080]]) {
		await page.setViewport({ width, height });
		await sleep(300);
		const found = await page.evaluate(() => {
			const r = (s) => {
				const b = document.querySelector(s).getBoundingClientRect();
				return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, middle: (b.top + b.bottom) / 2, centre: (b.left + b.right) / 2 };
			};
			const svg = document.querySelector('.sch-path').getBoundingClientRect();
			const legs = [...document.querySelectorAll('.sch-path path')].map((p) => {
				const d = p.getAttribute('d') ?? '';
				const steps = [...d.matchAll(/([MHV])([-\d.]+)(?: ([-\d.]+))?/g)];
				const points = [];
				let x = 0;
				let y = 0;
				for (const [, op, a, b] of steps) {
					if (op === 'M') [x, y] = [Number(a), Number(b)];
					if (op === 'H') x = Number(a);
					if (op === 'V') y = Number(a);
					points.push([svg.left + x, svg.top + y]);
				}
				return { shape: steps.map((s) => s[1]).join(''), points };
			});
			return { legs, input: r('.sch-input'), to: r('.sch-slot-to'), set: r('.sch-slot-set'), output: r('.sch-output') };
		});
		const near = ([x, y], [ex, ey]) => Math.abs(x - ex) <= 2 && Math.abs(y - ey) <= 2;
		const { legs: [one, two, three], input, to, set, output } = found;
		const elbow = (leg, from, into) => {
			const [start, turn, rise, end] = leg.points;
			return leg.shape === 'MHVH' && near(start, [from.right, from.middle]) && near(end, [into.left, into.middle]) && turn[0] > start[0] && rise[1] < turn[1] && end[0] > rise[0];
		};
		const size = `${width}x${height}`;
		check(`path ${tag} ${size}: input right middle, right, up, right into the Convert-to left middle`, elbow(one, input, to), JSON.stringify([one, input, to]));
		check(`path ${tag} ${size}: Convert-to bottom centre straight down into the Settings top`, two.shape === 'MV' && near(two.points[0], [to.centre, to.bottom]) && near(two.points[1], [to.centre, set.top]), JSON.stringify([two, to, set]));
		check(`path ${tag} ${size}: Settings right middle, right, up, right into the Output left middle`, elbow(three, set, output), JSON.stringify([three, set, output]));
	}
	await page.setViewport({ width: 1400, height: 1000 });
	await sleep(300);
}
const focused = () => page.evaluate(() => document.activeElement?.className ?? '');
const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const unloadBlocked = () =>
	page.evaluate(() => {
		const event = new Event('beforeunload', { cancelable: true });
		window.dispatchEvent(event);
		return event.defaultPrevented;
	});

await browser.defaultBrowserContext().overridePermissions(BASE, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
await page.goto(`${BASE}/schemata`, { waitUntil: 'networkidle2' });
await page.waitForSelector('.sch-shell', { timeout: 15000 });
await page.evaluate(() => localStorage.removeItem('schemata-turbo'));

check('empty: skeleton modules', (await count('.sch-skeleton')) === 2);
check('empty: run disabled', await page.$eval('.sch-run', (b) => b.disabled));
check('empty: no output', (await text('.sch-preview')) === 'Empty');
check('empty: leaving is not blocked', !(await unloadBlocked()));
check('empty: the path is dimmed', (await count('.sch-path.is-dim')) === 1);
await placed('empty');
await legs('empty');

const left = (selector) =>
	page.$eval(selector, (el) => Math.round(el.getBoundingClientRect().left));
const outputLeft = await left('.sch-output');
const dropped = Date.now();
await drop('png', 'pic.jpg', 1);
check('load: the output module does not move sideways', (await left('.sch-output')) === outputLeft, `${outputLeft} then ${await left('.sch-output')}`);
check('two files: the second is reported as ignored', (await text('.sch-ignored')) === '1 ignored', await text('.sch-ignored'));
await sleep(600);
check('load: the path is lit once a target exists', (await count('.sch-path.is-dim')) === 0 && (await count('.sch-path')) === 1);
await legs('loaded');
await placed('loaded');
check('png: identified by content', (await text('.sch-type')).startsWith('PNG image'), await text('.sch-type'));
check('png: mime', (await text('.sch-mime')) === 'image/png');
check('png: extension mismatch flagged', (await count('.sch-mismatch')) === 1);
check('mismatch: the stripe fills both tokens', !/\{(ext|type)\}/.test(await text('.sch-mismatch')), await text('.sch-mismatch'));
check('png: input preview shows the image', (await count('.sch-input-preview img')) === 1);
const targets = await page.$$eval('.sch-targets button', (bs) => bs.map((b) => b.textContent.trim()));
check('png: targets exclude PNG', targets[0] === 'JPEG' && !targets.includes('PNG'), targets.join());
check('png: a target whose check fails is not offered', !targets.includes('Text chunks'), targets.join());
check('png: route on the run button', (await text('.sch-route')) === 'PNG → JPEG', await text('.sch-route'));
check('keyboard: the target grid is one tab stop', (await count('.sch-targets [role="radio"][tabindex="0"]')) === 1 && (await count('.sch-targets [role="radio"][tabindex="-1"]')) === targets.length - 1);
await page.focus('.sch-clear');
await page.keyboard.press('Tab');
check('keyboard: Tab enters the grid at the chosen target', (await page.evaluate(() => document.activeElement.textContent.trim())) === 'JPEG');
await page.keyboard.press('ArrowRight');
await sleep(150);
check('keyboard: an arrow key moves and picks', (await target()) === targets[1] && (await page.evaluate(() => document.activeElement.getAttribute('aria-checked'))) === 'true', await target());
await page.keyboard.press('Tab');
check('keyboard: Tab leaves the grid', !(await page.evaluate(() => !!document.activeElement.closest('.sch-targets'))), await focused());
await pick('JPEG');

const normal = await count('.sch-setting');
await page.click('.sch-nerd .canon-switch');
await sleep(150);
const nerd = await count('.sch-setting');
check('nerd mode shows more settings', normal === 0 && nerd === 3 && (await count('.sch-preset')) === 0, `${normal} then ${nerd}`);
const names = await page.evaluate(() =>
	[...document.querySelectorAll('.sch-setting')].map((row) => {
		const control = row.querySelector('[role="slider"], [role="switch"], [role="spinbutton"], [role="radiogroup"]');
		const id = control?.getAttribute('aria-labelledby');
		return id ? document.getElementById(id)?.textContent.trim() : '';
	}),
);
check('names: every setting control is named by its label', names.every(Boolean), JSON.stringify(names));
const sliderNames = await page.$$eval('.sch-setting:has(.canon-slider)', (rows) => rows.map((row) => [row.querySelector('.canon-row-title').textContent.trim(), row.querySelector('.canon-slider').getAttribute('aria-label'), row.querySelector('[role="spinbutton"]').getAttribute('aria-label')]));
check('names: sliders and their number fields carry the row label as aria-label', sliderNames.length > 0 && sliderNames.every(([t, s, n]) => t && s === t && n === t), JSON.stringify(sliderNames));
await page.focus('.sch-setting[data-setting="quality"] .canon-slider');
const quality = () => page.$eval('.sch-setting[data-setting="quality"] .canon-slider', (s) => Number(s.getAttribute('aria-valuenow')));
const q = await quality();
await page.keyboard.press('ArrowLeft');
await sleep(100);
check('slider: an arrow key steps the value', (await quality()) === q - 1, `${q} then ${await quality()}`);
await page.keyboard.press('ArrowRight');
const qualityField = '.sch-setting[data-setting="quality"] [role="spinbutton"]';
const typeSlider = async (value) => {
	await page.$eval(qualityField, (f) => (f.focus(), f.select()));
	await page.keyboard.type(value);
	await page.keyboard.press('Tab');
	await sleep(150);
	return quality();
};
check('slider: a typed value sets it', (await typeSlider('42')) === 42, String(await quality()));
check('slider: a typed value above the maximum clamps to it', (await typeSlider('500')) === 100, String(await quality()));
check('slider: the range is shown', (await page.$eval('.sch-setting[data-setting="quality"] .canon-row-detail', (d) => d.textContent)) === '1–100');
// plain click, no select()
const clickType = async (value) => {
	await page.click(qualityField);
	await page.keyboard.type(value);
	await page.keyboard.press('Tab');
	await sleep(150);
	return quality();
};
check('number field: a click selects the value, typing replaces it', (await clickType('50')) === 50, String(await quality()));
check('number field: a value below the minimum clamps to it', (await clickType('0')) === 1, String(await quality()));
await clickType('90');
await pick('PDF');
const field = '.sch-setting [role="spinbutton"]';
const [min, max] = await page.$eval(field, (f) => [f.getAttribute('aria-valuemin'), f.getAttribute('aria-valuemax')]);
check('number: the range is shown', (await page.$eval('.sch-setting:has([role="spinbutton"]) .canon-row-detail', (d) => d.textContent)) === `${min}–${max}`);
const typeInto = async (value, key) => {
	await page.$eval(field, (f) => (f.focus(), f.select()));
	await page.keyboard.type(value);
	await page.keyboard.press(key);
	await sleep(150);
	return page.$eval(field, (f) => f.value);
};
check('number: a value above the maximum clamps to it', (await typeInto('99999', 'Enter')) === max, max);
check('number: a value below the minimum clamps to it', (await typeInto('5', 'Tab')) === min, min);
await pick('JPEG');
await choose('Smoothing', 'Low');
// digest must not block
await page.evaluate(() => {
	const digest = crypto.subtle.digest.bind(crypto.subtle);
	crypto.subtle.digest = async (...args) => {
		await new Promise((resolve) => setTimeout(resolve, 3000));
		return digest(...args);
	};
});

await convert();
await page.waitForSelector('.sch-run.is-prep', { timeout: 2000 });
check('run: preparing state', true);
const locked = await page.evaluate(() => {
	const targets = document.querySelector('.sch-targets');
	const settings = document.querySelector('.sch-settings');
	const other = [...targets.querySelectorAll('[role="radio"]')].find((b) => b.getAttribute('aria-checked') === 'false');
	other.click();
	return { targets: targets.inert && targets.classList.contains('is-locked'), settings: settings.inert && settings.classList.contains('is-locked'), dim: Number(getComputedStyle(targets.querySelector('.sch-scroll')).opacity), turbo: !document.querySelector('.sch-nerd').closest('[inert]') };
});
await sleep(150);
check('run: targets and settings are inert and dimmed, turbo stays usable', locked.targets && locked.settings && locked.dim < 1 && locked.turbo, JSON.stringify(locked));
check('run: a click on another target during the run changes nothing', (await target()) === 'JPEG' && (await chosen('Smoothing')) === 'Low', await target());
await page.waitForSelector('.sch-run.is-run', { timeout: 5000 });
check('run: progress state', (await text('.sch-chip')).endsWith('%'));
check('run: the run button offers Cancel', (await text('.sch-cancel')) === 'Cancel');
await page.waitForSelector('.sch-ticket', { timeout: 30000 });
const sha = await rowText('SHA-256 out');
await sleep(2300);
check('done: output named', (await text('.sch-out-name')).includes('pic.jpg'), await text('.sch-out-name'));
check('done: image preview', (await count('.sch-preview img')) === 2);
check('done: output zone ready', (await count('.sch-output.is-ready')) === 1);
check('done: input stays loaded', (await count('.sch-drop')) === 0 && (await count('.sch-targets')) === 1);
check('done: target and settings kept', (await target()) === 'JPEG' && (await chosen('Smoothing')) === 'Low', `${await target()} ${await chosen('Smoothing')}`);
check('done: ticket rows', (await count('.sch-paper dl div')) === 8);
check('done: the time row reads in ms or tenths of a second', /^(\d+ ms|\d+\.\d s)$/.test(await rowText('Time')), await rowText('Time'));
const ticketHeight = await page.$eval('.sch-ticket', (el) => el.getBoundingClientRect().height);
check('done: ticket printed in full', ticketHeight > 200, `${ticketHeight}px`);
check('done: the ticket prints before the digest is known', sha === '…', sha);
await sleep(1500);
const digest = await page.$eval('.sch-digest', (b) => b.title);
check('done: the full SHA-256 of the output is on the row', /^[0-9a-f]{64}$/.test(digest), digest);
await page.click('.sch-digest');
await sleep(200);
check('done: clicking the digest copies it', (await page.evaluate(() => navigator.clipboard.readText())) === digest);
check('done: the digest confirms Copied, announced politely', (await text('.sch-digest')) === 'Copied' && (await text('.sch-status')) === 'Copied' && (await page.$eval('.sch-status', (s) => s.getAttribute('role'))) === 'status', await text('.sch-digest'));
const outType = await page.evaluate(async () => {
	const response = await fetch(document.querySelector('.sch-output .sch-preview img').src);
	const bytes = new Uint8Array(await response.arrayBuffer());
	return [bytes[0], bytes[1], bytes[2]].map((b) => b.toString(16)).join(' ');
});
check('done: output is a JPEG', outType === 'ff d8 ff', outType);
check('done: leaving with an undownloaded output is blocked', await unloadBlocked());

await pick('WebP');
await pick('JPEG');
check('settings: kept per target across a switch', (await chosen('Smoothing')) === 'Low');
await page.click('.sch-tear');
await sleep(700);
check('tear: ticket removed', (await count('.sch-ticket')) === 0);
await drop('png', 'second.png');
check('new file: the shown output is retired, Recent keeps it', (await count('.sch-output.is-ready')) === 0 && (await page.$eval('.sch-download', (b) => b.disabled)) && (await page.$eval('.sch-reuse', (b) => b.disabled)) && (await page.$eval('.sch-send', (b) => b.disabled)) && (await count('.sch-recent-file')) === 1, await text('.sch-out-name'));
check('settings: a new file of the same kind keeps target and settings', (await target()) === 'JPEG' && (await chosen('Smoothing')) === 'Low', `${await target()} ${await chosen('Smoothing')}`);
check('second drop: the ignored notice is gone', (await count('.sch-ignored')) === 0);

await drop('wav', 'tone.mp3');
check('wav: identified by content', (await text('.sch-mime')) === 'audio/wav', await text('.sch-mime'));
check('wav: extension mismatch flagged', (await count('.sch-mismatch')) === 1);
check('wav: input preview is an audio player', (await count('.sch-input-preview audio')) === 1);
check('wav: spectrogram offered', await pick('Spectrogram'));
await run();
check('spectrogram: output named', (await text('.sch-out-name')).includes('tone.spectrogram.png'), await text('.sch-out-name'));
const size = await page.$eval('.sch-output .sch-preview img', (img) => `${img.naturalWidth}x${img.naturalHeight}`);
check('spectrogram: 1024 x 512 image', size === '1024x512', size);
const peak = await page.evaluate(async () => {
	const img = document.querySelector('.sch-output .sch-preview img');
	const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
	const ctx = canvas.getContext('2d');
	ctx.drawImage(img, 0, 0);
	const column = ctx.getImageData(512, 0, 1, img.naturalHeight).data;
	let best = 0;
	for (let y = 0; y < img.naturalHeight; y++)
		if (column[y * 4] + column[y * 4 + 1] > column[best * 4] + column[best * 4 + 1]) best = y;
	// decodeAudioData resamples to the context rate; log axis from 20 Hz to Nyquist
	const nyquist = new AudioContext().sampleRate / 2;
	return 20 * (nyquist / 20) ** (1 - best / (img.naturalHeight - 1));
});
check('spectrogram: brightest row is near 440 Hz', Math.abs(peak - 440) < 40, `${peak.toFixed(0)} Hz`);

const recent = await page.$$eval('.sch-recent-file', (bs) => bs.map((b) => ({ name: b.title, label: b.textContent.trim() })));
check('recent: both conversions listed, newest first', recent.map((r) => r.name).join() === 'tone.spectrogram.png,pic.jpg', JSON.stringify(recent));
check('recent: entries name the target and size', recent.every((r) => / · \d/.test(r.label)) && recent[0].label.startsWith('Spectrogram') && recent[1].label.startsWith('JPEG'), JSON.stringify(recent));
await page.click('.sch-recent-file:last-child');
await sleep(200);
check('recent: a row returns its file to the output', (await text('.sch-out-name')).includes('pic.jpg'));
const marks = await page.$$eval('.sch-recent-file', (bs) => bs.map((b) => [b.getAttribute('aria-current'), b.classList.contains('canon-button--filled')]));
check('recent: the shown entry is marked, aria-current, the other not', JSON.stringify(marks) === JSON.stringify([[null, false], ['true', true]]), JSON.stringify(marks));
check('recent: the report of another output is torn off', (await count('.sch-ticket:not(.sch-torn)')) === 0);
await page.click('.sch-recent-file:first-child');
await sleep(200);

await page.setViewport({ width: 390, height: 844 });
await sleep(300);
await page.click('.sch-send');
await sleep(700);
check('phone: Send to sits below Recent', (await box('.sch-tools')).top >= (await box('.sch-recent')).bottom, JSON.stringify([await box('.sch-recent'), await box('.sch-tools')]));
check('phone: tool names are not cut', (await clipped('.sch-tool .canon-button-title')).length === 0, (await clipped('.sch-tool .canon-button-title')).join());
await page.setViewport({ width: 1400, height: 1000 });
await sleep(300);
const tools = await count('.sch-tool');
check('send: tools that accept an image listed', tools > 3, `${tools} tools`);
check('send: input and run button hidden', (await count('.sch-input')) === 0 && (await count('.sch-run')) === 0);
check('send: ticket torn off', (await count('.sch-ticket')) === 0);
const sentTop = (await box('.sch-output')).top;
await page.click('.sch-back');
check('back: the targets do not fall again', (await count('.is-tumbling')) === 0);
await sleep(600);
check('back: the output keeps its height on screen', Math.abs((await box('.sch-output')).top - sentTop) <= 1, `${sentTop} then ${(await box('.sch-output')).top}`);
check('back: input returns', (await count('.sch-input')) === 1);
await legs('back');

await page.click('.sch-reuse');
await page.waitForFunction(() => document.querySelector('.sch-type')?.textContent.startsWith('PNG image'), { timeout: 15000 });
check('reuse: output loaded as input', (await text('.sch-type')).startsWith('PNG image'));
check('reuse: the shown output is retired', (await count('.sch-output.is-ready')) === 0 && (await page.$eval('.sch-download', (b) => b.disabled)));
check('hex: offered', await pick('Hex dump'));
await page.waitForFunction(() => !document.querySelector('.sch-run').disabled, { timeout: 30000 });
await page.focus('.sch-run');
const ring = await page.$eval('.sch-run', (b) => getComputedStyle(b).outlineWidth);
check('keyboard: the run button shows a thick focus ring', parseFloat(ring) >= 3, ring);
await page.keyboard.press('Enter');
await sleep(150);
check('keyboard: a started run moves focus to Cancel', (await focused()).includes('sch-cancel'), await focused());
const cancelBar = await page.evaluate(() => {
	const dock = document.querySelector('.sch-dock').getBoundingClientRect();
	const cancel = document.querySelector('.sch-cancel');
	const r = cancel.getBoundingClientRect();
	const style = getComputedStyle(cancel);
	return { reach: parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth), right: r.right, dock: dock.right, width: dock.width };
});
check('cancel: the focused Cancel and its ring stay inside the bar', cancelBar.reach <= 0 && cancelBar.right <= cancelBar.dock + 0.5 && Math.abs(cancelBar.width - 400) <= 1, JSON.stringify(cancelBar));
await page.waitForSelector('.sch-ticket', { timeout: 30000 });
await sleep(2300);
check('keyboard: focus moves to Download when the output arrives', (await focused()).includes('sch-download'), await focused());
const took = await rowText('Time');
const tookS = took.endsWith(' ms') ? parseFloat(took) / 1000 : parseFloat(took);
check('time: the hold is not counted, a quick dump takes under 0.7 s', /^(\d+ ms|\d+\.\d s)$/.test(took) && tookS < 0.7, took);
await page.focus('.sch-run');
await page.keyboard.press('Tab');
check('keyboard: the ticket comes right after the run button', await page.evaluate(() => !!document.activeElement.closest('.sch-ticket')), await focused());
await page.keyboard.press('Escape');
await sleep(700);
check('keyboard: Escape closes the ticket and returns to the run button', (await count('.sch-ticket')) === 0 && (await focused()).includes('sch-run'), await focused());
const dump = await text('.sch-output .sch-preview pre');
check('hex: dump starts with the PNG signature', dump.startsWith('00000000 89 50 4e 47 0d 0a 1a 0a'), dump.slice(0, 40));
const pre = await page.$eval('.sch-output .sch-preview pre', (el) => {
	const style = getComputedStyle(el);
	return { overflow: style.overflow, select: style.userSelect, tall: el.scrollHeight > el.clientHeight, wide: el.scrollWidth > el.clientWidth };
});
check('text preview: scrolls both ways and is selectable', pre.overflow === 'auto' && pre.select === 'text' && pre.tall && pre.wide, JSON.stringify(pre));
await page.setViewport({ width: 1440, height: 900 });
await sleep(300);
const sideways = await page.$eval('.sch-output .sch-preview pre', (el) => {
	el.scrollLeft = el.scrollWidth;
	const end = el.scrollLeft > 0 && Math.abs(el.scrollLeft + el.clientWidth - el.scrollWidth) <= 1;
	el.scrollLeft = 0;
	// headless hides scrollbars
	const styled = [...document.styleSheets].some((sheet) => [...sheet.cssRules].some((r) => r.selectorText?.includes('.sch-preview pre::-webkit-scrollbar')));
	return { end, styled };
});
check('text preview 1440x900: the ASCII column scrolls into view, scrollbars styled to stay visible', sideways.end && sideways.styled, JSON.stringify(sideways));
await page.setViewport({ width: 1400, height: 1000 });
await sleep(300);
await page.click('.sch-copy');
await sleep(300);
const copied = await page.evaluate(() => navigator.clipboard.readText());
check('text preview: Copy puts the whole output on the clipboard', copied.startsWith('00000000  89 50 4e 47') && copied.length > dump.length, `${copied.length} chars`);

await drop('text', 'doc.md');
check('text input: preview shows the first lines', (await text('.sch-input-preview pre')).startsWith('# Title'));
check('route: uses the short format name', (await text('.sch-route')) === 'MD → HTML', await text('.sch-route'));
const many = await count('.sch-targets [role="radio"]');
for (const [width, height] of [[1280, 720], [1024, 768], [1440, 900]]) {
	await page.setViewport({ width, height });
	await sleep(300);
	check(`layout ${width}x${height}: the run button is in view with ${many} targets`, await inView('.sch-run'), JSON.stringify(await box('.sch-run')));
	check(`layout ${width}x${height}: target labels are not cut`, (await clipped('.sch-targets .canon-button-title')).length === 0, (await clipped('.sch-targets .canon-button-title')).join());
	check(`layout ${width}x${height}: no page scroll with ${many} targets`, await page.$eval('.sch-shell', (s) => s.scrollHeight === s.clientHeight));
}
await page.setViewport({ width: 1280, height: 720 });
await sleep(300);
check('slots: the long target list scrolls inside its slot', await page.$eval('.sch-targets .sch-scroll', (s) => s.scrollHeight > s.clientHeight && getComputedStyle(s).overflowY === 'auto'));
const shown = () =>
	page.evaluate(() => {
		const scroller = document.querySelector('.sch-targets .sch-scroll').getBoundingClientRect();
		const r = document.activeElement.getBoundingClientRect();
		return r.top >= scroller.top - 1 && r.bottom <= scroller.bottom + 1;
	});
await page.focus('.sch-targets [tabindex="0"]');
await page.keyboard.press('End');
await sleep(200);
check('keyboard: End scrolls the last target into view', (await shown()) && (await page.evaluate(() => document.activeElement === [...document.querySelectorAll('.sch-targets [role="radio"]')].at(-1))));
await page.keyboard.press('Home');
await sleep(200);
check('keyboard: Home scrolls the first target back into view', await shown());
await page.setViewport({ width: 1400, height: 1000 });
await sleep(300);
await page.setViewport({ width: 390, height: 844 });
await sleep(300);
const widths = await page.evaluate(() => ['.sch-input', '.sch-middle', '.sch-out'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return `${Math.round(r.left)}-${Math.round(r.right)}`; }));
check('phone: the three modules share one width', new Set(widths).size === 1, widths.join());
check('phone: no connector beside a module', await page.$$eval('.sch-line', (ls) => ls.every((l) => l.getBoundingClientRect().width === 0)));
await page.$eval('.sch-shell', (s) => s.scrollTo(0, 0));
check('phone: the run button covers no targets', !overlaps(await box('.sch-dock'), await box('.sch-targets')), JSON.stringify([await box('.sch-dock'), await box('.sch-targets')]));
check('phone: target labels are not cut', (await clipped('.sch-targets .canon-button-title')).length === 0, (await clipped('.sch-targets .canon-button-title')).join());
check('phone: the run button comes before the output', await page.evaluate(() => !!(document.querySelector('.sch-run').compareDocumentPosition(document.querySelector('.sch-output')) & Node.DOCUMENT_POSITION_FOLLOWING)) && (await box('.sch-dock')).bottom <= (await box('.sch-output')).top + 1);
await convert();
await page.waitForSelector('.sch-cancel', { timeout: 2000 });
const bar = await page.evaluate(() => {
	const r = (s) => {
		const { left, right, width } = document.querySelector(s).getBoundingClientRect();
		return { left, right, width };
	};
	const chip = document.querySelector('.sch-chip');
	return { chip: r('.sch-chip'), cancel: r('.sch-cancel'), whole: chip.scrollWidth <= chip.clientWidth, width: innerWidth };
});
check('phone: Cancel sits beside a whole progress chip', bar.whole && bar.chip.right <= bar.cancel.left && bar.cancel.right <= bar.width - 16 && bar.cancel.width >= 44, JSON.stringify(bar));
await page.waitForSelector('.sch-ticket', { timeout: 30000 });
await sleep(2300);
check('phone: the ticket leaves the output controls clear', !overlaps(await box('.sch-ticket'), await box('.sch-output')), JSON.stringify([await box('.sch-ticket'), await box('.sch-output')]));
check('phone: the whole ticket and the output preview are in view together', (await inView('.sch-ticket')) && (await box('.sch-output .sch-preview')).top < 844 - 60 && (await box('.sch-ticket')).bottom <= (await box('.sch-run')).top + 1, JSON.stringify([await box('.sch-ticket'), await box('.sch-output .sch-preview')]));
await page.setViewport({ width: 1400, height: 1000 });
await sleep(300);
await pick('HTML');
const off = () => page.$eval('.sch-setting[data-setting="standalone"]', (r) => r.classList.contains('is-off') && r.inert);
const before = await off();
const centred = await page.$eval('.sch-setting[data-setting="toc"]', (row) => {
	const r = row.getBoundingClientRect();
	const s = row.querySelector('.canon-switch').getBoundingClientRect();
	return Math.abs(r.top + r.bottom - s.top - s.bottom) / 2;
});
check('switch: centred in its row', centred <= 1, `${centred}px off`);
await page.$eval('.sch-setting[data-setting="toc"] .canon-switch', (s) => s.click());
await sleep(150);
check('offWhen: a setting is disabled while its switch is on', !before && (await off()));
await page.$eval('.sch-setting[data-setting="toc"] .canon-switch', (s) => s.click());

await drop('svg', 'shape.svg');
check('svg input: preview shows the image', await page.$eval('.sch-input-preview img', (img) => img.complete && img.naturalWidth > 0).catch(() => false));

const long = `${'a-very-long-file-name-without-spaces_'.repeat(5)}.md`;
await drop('text', long);
await run();
for (const [width, height] of [[1280, 720], [390, 844]]) {
	await page.setViewport({ width, height });
	await sleep(300);
	const spill = await page.evaluate(() =>
		[...document.querySelectorAll('.sch-input, .sch-output .sch-module, .sch-recent .sch-module')].flatMap((module) => {
			const edge = module.getBoundingClientRect().right;
			// button clips the watermark
			return [...module.querySelectorAll('*')].filter((el) => !el.closest('.canon-button-watermark') && el.getBoundingClientRect().right > edge + 1).map((el) => el.className);
		}),
	);
	check(`long name ${width}x${height}: nothing runs past its card`, spill.length === 0, spill.join());
}
await page.setViewport({ width: 1400, height: 1000 });
await sleep(300);

await drop('webm', 'clip.webm');
check('video: identified by content', (await text('.sch-mime')) === 'video/webm', await text('.sch-mime'));
check('video: input preview is a video', (await count('.sch-input-preview video')) === 1);
check('video: MP4 offered', await pick('MP4'));
check('video: route on the run button', (await text('.sch-route')) === 'WEBM → MP4', await text('.sch-route'));

await convert();
await page.waitForSelector('.sch-run.is-run', { timeout: 5000 });
check('retire: a new run empties the output', (await count('.sch-output.is-ready')) === 0 && (await text('.sch-out-name')).endsWith('—'));
check('cancel: the progress is not a cancel target', await page.$eval('.sch-run', (b) => b.disabled));
check('cancel: a button of its own, named Cancel', await page.$eval('.sch-cancel', (b) => b.tagName === 'BUTTON' && b.textContent.trim() === 'Cancel' && b.querySelector('[aria-hidden="true"] svg') !== null));
await page.focus('.sch-cancel');
const cancelRing = await page.$eval('.sch-cancel', (b) => getComputedStyle(b).outlineWidth);
check('keyboard: Cancel shows a thick focus ring', parseFloat(cancelRing) >= 3, cancelRing);
await page.keyboard.press('Space');
await page.waitForSelector('.sch-run.is-idle', { timeout: 5000 });
check('keyboard: Space on Cancel stops the run and focus returns to the run button', (await count('.sch-cancel')) === 0 && (await focused()).includes('sch-run'), await focused());
await convert();
await page.waitForSelector('.sch-run.is-run', { timeout: 5000 });
await page.hover('.sch-cancel');
const hovered = await page.$eval('.sch-cancel', (b) => getComputedStyle(b).backgroundColor);
check('cancel: hover inverts the cell', hovered === (await page.$eval('.sch-run', (b) => getComputedStyle(b).borderTopColor)), hovered);
await page.click('.sch-cancel');
await page.waitForSelector('.sch-run.is-idle', { timeout: 5000 });
check('cancel: the run button returns to idle', (await count('.sch-run.is-idle')) === 1);
check('cancel: the run button says Cancelled, announced politely', (await text('.sch-run')) === 'Cancelled' && (await text('.sch-status')) === 'Cancelled', await text('.sch-run'));
await sleep(4000);
check('cancel: the Cancelled state passes', (await text('.sch-verb')) === 'Convert' && (await text('.sch-status')) === '', await text('.sch-run'));
check('cancel: the cancelled result never appears', (await count('.sch-output.is-ready')) === 0 && (await count('.sch-ticket')) === 0);
await convert();
await page.waitForSelector('.sch-run.is-run', { timeout: 5000 });
await page.click('.sch-clear');
await sleep(300);
check('clear: a cleared run says Cancelled', (await text('.sch-run')) === 'Cancelled' && (await text('.sch-status')) === 'Cancelled', await text('.sch-run'));
await sleep(3700);
check('clear: a cleared run never delivers', (await count('.sch-output.is-ready')) === 0 && (await count('.sch-ticket')) === 0);

await drop('webm', 'clip.webm');
await pick('MP4');
await run();
check('video: output named', (await text('.sch-out-name')).includes('clip.mp4'), await text('.sch-out-name'));
const clip = await page.evaluate(async () => {
	const video = document.querySelector('.sch-output .sch-preview video');
	if (video.readyState < 1) await new Promise((resolve) => (video.onloadedmetadata = resolve));
	const bytes = new Uint8Array(await (await fetch(video.src)).arrayBuffer());
	return { brand: String.fromCharCode(...bytes.subarray(4, 8)), duration: video.duration, width: video.videoWidth };
});
check('video: output is a playable MP4', clip.brand === 'ftyp' && clip.duration > 0.5 && clip.width === 320, JSON.stringify(clip));
const codecRow = () => rowText('Codecs');
check('video: ticket names the codec written', (await codecRow()).includes('avc1'), await codecRow());

await page.click('.sch-reuse');
await page.waitForFunction(() => document.querySelector('.sch-mime')?.textContent === 'video/mp4', { timeout: 15000 });
await sleep(400);
await pick('WebM');
check('copy: offered', await choose('Codec', 'Copy'));
await convert();
await page.waitForSelector('.sch-failure', { timeout: 15000 });
check('copy: H.264 into WebM is refused', (await text('.sch-failure')) === 'webm excludes avc', await text('.sch-failure'));
check('failure: the old output is retired', (await count('.sch-output.is-ready')) === 0 && (await count('.sch-output.is-failed')) === 1);
check('failure: the run button reads Retry', (await text('.sch-verb')) === 'Retry');
await page.waitForSelector('.sch-ticket', { timeout: 5000 });
check('failure: a Failed ticket carries the error', (await text('.sch-paper strong')) === 'Failed' && (await rowText('Error')) === 'webm excludes avc', await rowText('Error'));
await sleep(2300);
const failedTicket = await page.evaluate(() => {
	const t = document.querySelector('.sch-ticket');
	const r = t.getBoundingClientRect();
	return { height: r.height, full: t.scrollHeight, bottom: r.bottom, dock: document.querySelector('.sch-dock').getBoundingClientRect().top };
});
check('failure: the Failed ticket prints in full, resting on the run button', Math.abs(failedTicket.height - failedTicket.full) <= 1 && Math.abs(failedTicket.bottom - failedTicket.dock) <= 1, JSON.stringify(failedTicket));
await pick('MP4');
await choose('Codec', 'Copy');
await run();
check('copy: MP4 to MP4 keeps the codec', (await codecRow()).includes('avc1'), await codecRow());

await page.click('.sch-reuse');
await page.waitForFunction(() => document.querySelector('.sch-mime')?.textContent === 'video/mp4', { timeout: 15000 });
await sleep(400);
await page.evaluate(() => {
	const supported = VideoEncoder.isConfigSupported.bind(VideoEncoder);
	VideoEncoder.isConfigSupported = (config) => (config.codec.startsWith('hvc1') || config.codec.startsWith('hev1') ? Promise.resolve({ supported: false, config }) : supported(config));
});
await pick('MP4');
await choose('Codec', 'HEVC');
await run();
check('fallback: H.264 written when HEVC cannot be encoded', (await codecRow()).includes('avc1'), await codecRow());

await pick('Frames');
await run();
check('send: disabled when no tool accepts the output', await page.$eval('.sch-send', (b) => b.disabled), await text('.sch-out-name'));

await page.setViewport({ width: 1440, height: 900 });
await sleep(300);
await page.$eval('.sch-shell', (s) => s.scrollTo(0, 0));
check('layout 1440x900: four Recent entries in view', (await count('.sch-recent-file')) === 4 && (await inView('.sch-recent-file:last-child')), JSON.stringify(await box('.sch-recent-file:last-child')));
await page.setViewport({ width: 1400, height: 1000 });
await sleep(300);

await page.click('.sch-home');
await page.waitForFunction(() => !document.querySelector('.sch-shell'), { timeout: 10000 });
await page.goBack();
await page.waitForSelector('.sch-shell', { timeout: 15000 });
check('navigation: the targets do not fall again', (await count('.is-tumbling')) === 0);
await sleep(500);
check('navigation: output and Recent survive Home and Back', (await text('.sch-out-name')).includes('clip.frames') || (await text('.sch-out-name')).includes('.zip'), await text('.sch-out-name'));
check('navigation: input and target survive', (await text('.sch-mime')) === 'video/mp4' && (await target()) === 'Frames');

let asked = '';
page.once('dialog', (dialog) => {
	asked = dialog.type();
	void dialog.accept();
});
await page.reload({ waitUntil: 'networkidle2' });
check('reload: the browser asks before an undownloaded output is lost', asked === 'beforeunload', asked);
await page.waitForSelector('.sch-shell', { timeout: 15000 });
check('reload: turbo nerd mode kept', await page.$eval('.sch-nerd .canon-switch', (s) => s.checked));

const SAMPLES = process.env.SAMPLES ?? join(homedir(), 'Downloads', 'schemata-samples');
const turbo = async (on) => {
	if ((await page.$eval('.sch-nerd .canon-switch', (s) => s.checked)) === on) return;
	await page.click('.sch-nerd .canon-switch');
	await sleep(200);
};
const sample = (name) => readFileSync(join(SAMPLES, name)).toString('base64');
async function dropBytes(name, base64) {
	await page.evaluate(
		(name, base64) => {
			const data = new DataTransfer();
			data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name));
			document.querySelector('.sch-shell').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
		},
		name,
		base64,
	);
	await page.waitForFunction((name) => document.querySelector('.sch-targets') && document.querySelector('.sch-input .canon-row[title]')?.title === name, { timeout: 15000 }, name);
	await sleep(800);
}
const SLOTS = ['.sch-input', '.sch-slot-to', '.sch-slot-set', '.sch-output', '.sch-run', '.sch-recent'];
const STILL = [[1280, 720], [1440, 900]];
const boxes = () =>
	page.evaluate(
		(slots) =>
			slots.map((s) => {
				const r = document.querySelector(s).getBoundingClientRect();
				return [r.left, r.top, r.width, r.height];
			}),
		SLOTS,
	);
const baseline = {};
async function still(step) {
	for (const [width, height] of STILL) {
		await page.setViewport({ width, height });
		await sleep(250);
		const now = await boxes();
		const key = `${width}x${height}`;
		baseline[key] ??= now;
		const moved = SLOTS.filter((s, i) => now[i].some((v, j) => Math.abs(v - baseline[key][i][j]) > 0.5));
		check(`no reflow ${key}: ${step}`, moved.length === 0, moved.map((s) => `${s} ${JSON.stringify(baseline[key][SLOTS.indexOf(s)])} -> ${JSON.stringify(now[SLOTS.indexOf(s)])}`).join('; '));
	}
}
const runStill = async () => {
	await convert();
	await page.waitForSelector('.sch-ticket', { timeout: 30000 });
	await sleep(2300);
};
await page.click('.sch-nerd .canon-switch');
await sleep(150);
check('no reflow: starts empty, turbo off', (await count('.sch-skeleton')) === 2 && (await count('.sch-recent-file')) === 0 && !(await page.$eval('.sch-nerd .canon-switch', (s) => s.checked)));
await still('empty');
await dropBytes('image.png', sample('image.png'));
await still('image.png loaded');
// next read waits __slow
await page.evaluate(() => {
	const read = Blob.prototype.arrayBuffer;
	Blob.prototype.arrayBuffer = async function () {
		const ms = window.__slow;
		window.__slow = 0;
		if (ms) await new Promise((resolve) => setTimeout(resolve, ms));
		return read.call(this);
	};
});
const dropSoon = (name, base64, slow = 0) =>
	page.evaluate(
		(name, base64, slow) => {
			window.__slow = slow;
			const data = new DataTransfer();
			data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name));
			document.querySelector('.sch-shell').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
			return new Promise((resolve) => requestAnimationFrame(() => resolve(!!document.querySelector('.sch-input.is-loading[aria-busy="true"] .sch-loading'))));
		},
		name,
		base64,
		slow,
	);
const loadingState = () =>
	page.evaluate(() => {
		const loader = document.querySelector('.sch-loading [role="status"]');
		return { busy: document.querySelector('.sch-input')?.getAttribute('aria-busy'), name: loader?.getAttribute('aria-label'), shown: loader ? getComputedStyle(loader).opacity : '', inert: !!document.querySelector('.sch-input .canon-rows')?.inert };
	});
check('loading: the grey card and loader appear within one frame of the drop', await dropSoon('slow.png', sample('image.png'), 4000));
await sleep(400);
const loadingNow = await loadingState();
check('loading: the card is busy, inert, and the loader named Loading shows', loadingNow.busy === 'true' && loadingNow.name === 'Loading' && loadingNow.shown === '1' && loadingNow.inert, JSON.stringify(loadingNow));
await still('while loading');
await page.waitForFunction(() => !document.querySelector('.sch-loading'), { timeout: 15000 });
check('loading: gone once the file shows', (await loadingState()).busy == null && (await text('.sch-type')).startsWith('PNG'), JSON.stringify(await loadingState()));
await dropSoon('pending.png', sample('image.png'), 4000);
await sleep(300);
await dropSoon('second.md', sample('document.md'));
await page.waitForFunction(() => !document.querySelector('.sch-loading'), { timeout: 15000 });
await sleep(4000);
check('loading: a second drop replaces the pending file', (await page.$eval('.sch-input .canon-row[title]', (r) => r.title)) === 'second.md' && (await text('.sch-mime')) !== 'image/png' && !(await count('.sch-loading')), await text('.sch-mime'));
await dropBytes('image.png', sample('image.png'));
await page.click('.sch-nerd .canon-switch');
await sleep(150);
await dropBytes('document.md', sample('document.md'));
check('no reflow: document.md offers a long list in turbo nerd mode', (await count('.sch-targets [role="radio"]')) >= 20 && (await count('.sch-setting')) >= 3, `${await count('.sch-targets [role="radio"]')} targets, ${await count('.sch-setting')} settings`);
await still('document.md, turbo on');
for (const label of ['Plain text', 'HTML', 'Hex dump']) {
	check(`no reflow: ${label} offered`, await pick(label));
	await still(`target ${label} (${await count('.sch-setting')} settings)`);
}
await runStill();
await still('conversion done, ticket open');
await page.click('.sch-tear');
await sleep(700);
await still('ticket closed');
await dropBytes('cut.png', readFileSync(join(SAMPLES, 'image.png')).subarray(0, 300).toString('base64'));
await convert();
await page.waitForSelector('.sch-failure', { timeout: 15000 });
await sleep(2300);
await still('failed conversion');
await dropBytes('document.md', sample('document.md'));
for (const label of ['Plain text', 'HTML', 'Markdown']) {
	await pick(label);
	await runStill();
}
check('no reflow: Recent holds four entries', (await count('.sch-recent-file')) === 4, String(await count('.sch-recent-file')));
await still('four Recent entries');
await page.click('.sch-clear');
await sleep(500);
await still('cleared');

await page.setViewport({ width: 1440, height: 900 });
await sleep(300);
const watch = () =>
	page.evaluate(() => {
		window.__falls = [];
		window.__fallObserver?.disconnect();
		window.__fallObserver = new MutationObserver(() => {
			const on = !!document.querySelector('.is-tumbling');
			const last = window.__falls.at(-1);
			if (on !== (last?.[0] ?? false)) window.__falls.push([on, performance.now()]);
		});
		window.__fallObserver.observe(document.querySelector('.sch-shell'), { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
	});
const falls = () => page.evaluate(() => window.__falls);
const settled = () =>
	page.evaluate(() => {
		const scroll = document.querySelector('.sch-targets .sch-scroll');
		const radios = [...scroll.querySelectorAll('[role="radio"]')];
		const chosen = scroll.querySelector('[aria-checked="true"]').getBoundingClientRect();
		const frame = scroll.getBoundingClientRect();
		return {
			moved: radios.filter((r) => r.style.transform || r.style.transformOrigin).length,
			stops: radios.filter((r) => r.tabIndex === 0).length,
			checked: radios.filter((r) => r.getAttribute('aria-checked') === 'true').length,
			top: scroll.scrollTop,
			shown: chosen.top >= frame.top - 1 && chosen.bottom <= frame.bottom + 1,
			overflow: getComputedStyle(scroll).overflowY,
		};
	});
const endState = (s) => s.moved === 0 && s.stops === 1 && s.checked === 1 && s.top === 0 && s.shown && s.overflow === 'auto';
const floor = () =>
	page.evaluate(() => {
		const grid = document.querySelector('.sch-slot-to .canon-segmented, .sch-slot-to .sch-ghost-grid').getBoundingClientRect();
		const body = document.querySelector('.sch-slot-to .canon-rows').getBoundingClientRect();
		const heading = document.querySelector('.sch-slot-to .canon-rows > :first-child').getBoundingClientRect();
		return { bottom: Math.round(grid.bottom), top: Math.round(grid.top), floor: Math.round(body.bottom), heading: Math.round(heading.bottom) };
	});
const ghostFloor = await floor();
check('empty: the ghost cells rest at the bottom of the slot', ghostFloor.floor - ghostFloor.bottom <= 3 && ghostFloor.top - ghostFloor.heading > 40, JSON.stringify(ghostFloor));
const dropNow = (name) =>
	page.evaluate(
		(name, b64) => {
			const data = new DataTransfer();
			data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name));
			document.querySelector('.sch-shell').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
		},
		name,
		sample(name),
	);
await watch();
await dropBytes('document.md', sample('document.md'));
await sleep(1300);
const md = await falls();
const mdTime = md.length === 2 && !md[1][0] ? md[1][1] - md[0][1] : -1;
check('tumble: 26 targets fall once, within 1.7 s', mdTime > 300 && mdTime <= 1700, JSON.stringify(md));
check('tumble: the end state is the plain grid', endState(await settled()), JSON.stringify(await settled()));
await watch();
await pick('HTML');
await page.click('.sch-nerd .canon-switch');
await sleep(150);
await page.click('.sch-nerd .canon-switch');
await sleep(150);
check('tumble: picking a target or toggling turbo does not replay it', (await falls()).length === 0, JSON.stringify(await falls()));
await watch();
await dropBytes('image.png', sample('image.png'));
await sleep(1300);
const png = await falls();
const pngTime = png.length === 2 ? png[1][1] - png[0][1] : -1;
check('tumble: a short list falls within 1.3 s', pngTime > 300 && pngTime <= 1300, JSON.stringify(png));
const pngFloor = await floor();
check('tumble: a short list rests at the bottom of the slot, where the ghost cells were', pngFloor.bottom === ghostFloor.bottom && pngFloor.top - pngFloor.heading > 40, JSON.stringify([ghostFloor, pngFloor]));
await dropNow('image.png');
await page.waitForSelector('.sch-targets .sch-scroll.is-tumbling:not(.is-holding)', { timeout: 5000 });
await sleep(450);
const aim = await page.evaluate(() => {
	const frame = document.querySelector('.sch-targets .sch-scroll').getBoundingClientRect();
	const radios = [...document.querySelectorAll('.sch-targets [role="radio"]')];
	const index = radios.findIndex((r) => {
		const b = r.getBoundingClientRect();
		return r.style.transform && r.getAttribute('aria-checked') !== 'true' && b.top > frame.top + 4 && b.bottom < frame.bottom - 4;
	});
	const b = radios[index]?.getBoundingClientRect();
	return b ? { index, x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2, label: radios[index].textContent.trim() } : null;
});
await page.evaluate(() => document.addEventListener('pointerdown', (e) => (window.__pressed = e.target.closest('[role="radio"]')?.textContent.trim() ?? ''), { capture: true, once: true }));
if (aim) await page.mouse.click(aim.x, aim.y);
await sleep(150);
const pressed = await page.evaluate(() => window.__pressed);
check('tumble: clicking a falling cell ends the fall and picks that target', !!aim && !!pressed && (await count('.is-tumbling')) === 0 && (await target()) === pressed, `${JSON.stringify(aim)} pressed ${pressed}, picked ${await target()}`);
await pick('JPEG');
await page.evaluate((b64) => {
	const data = new DataTransfer();
	data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'image.png'));
	document.querySelector('.sch-shell').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
}, sample('image.png'));
await page.waitForSelector('.sch-targets .is-tumbling', { timeout: 5000 });
await sleep(250);
await page.keyboard.down('Shift');
await page.keyboard.up('Shift');
check('tumble: a key press during the fall completes it at once', (await count('.is-tumbling')) === 0 && endState(await settled()), JSON.stringify(await settled()));
await page.evaluate((b64) => {
	for (const name of ['document.md', 'image.png']) {
		const data = new DataTransfer();
		data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name));
		document.querySelector('.sch-shell').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
	}
}, sample('image.png'));
await sleep(1600);
check('tumble: a second file during the fall ends on the plain grid', (await count('.is-tumbling')) === 0 && endState(await settled()), JSON.stringify(await settled()));

await convert();
await page.waitForSelector('.sch-ticket', { timeout: 30000 });
await sleep(2300);
const ticketBox = await box('.sch-ticket');
await page.focus('.sch-tear');
await page.keyboard.press('Enter');
await page.keyboard.press('Escape');
const tearing = await page.evaluate(({ left, right, top, bottom }) => {
	const shell = document.querySelector('.sch-shell');
	const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
	return {
		real: document.querySelectorAll('.sch-ticket:not(.sch-torn)').length,
		torn: document.querySelectorAll('.sch-torn').length,
		inert: [...document.querySelectorAll('.sch-torn')].every((t) => t.inert && getComputedStyle(t).pointerEvents === 'none'),
		hit: !!hit?.closest('.sch-torn'),
		focus: document.activeElement.className,
	};
}, ticketBox);
check('tear: the ticket leaves at once, two inert pieces tear', tearing.real === 0 && tearing.torn === 2 && tearing.inert && !tearing.hit, JSON.stringify(tearing));
check('tear: Close then Escape returns focus to the run button', tearing.focus.includes('sch-run'), tearing.focus);
const tornAt = Date.now();
let scrolled = false;
while ((await count('.sch-torn')) && Date.now() - tornAt < 2000) {
	scrolled ||= await page.$eval('.sch-shell', (s) => s.scrollHeight > s.clientHeight);
	await sleep(40);
}
const tearTime = Date.now() - tornAt;
check('tear: the pieces are gone within 800 ms', tearTime <= 800, `${tearTime} ms`);
check('tear: the falling piece adds no page scroll', !scrolled);

await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await watch();
await dropBytes('document.md', sample('document.md'));
check('reduced motion: the targets do not fall', (await falls()).length === 0 && endState(await settled()), JSON.stringify(await falls()));
await runStill();
await page.click('.sch-tear');
check('reduced motion: the ticket is removed at once', (await count('.sch-ticket')) === 0 && (await count('.sch-torn')) === 0);
await page.emulateMediaFeatures([]);

await page.setViewport({ width: 1440, height: 900 });
await page.evaluate(() => localStorage.removeItem('schemata-turbo'));
page.on('dialog', (dialog) => void dialog.accept());
// hundreds of dev modules
await page.evaluateOnNewDocument(() => performance.setResourceTimingBufferSize(10000));
await page.reload({ waitUntil: 'networkidle2' });
await page.waitForSelector('.sch-shell', { timeout: 15000 });
// last object url: output
await page.evaluate(() => {
	// before timing buffer fills
	window.__convertUrl = performance
		.getEntriesByType('resource')
		.map((e) => e.name)
		.find((n) => n.includes('/app/lib/schemata/convert.ts'));
	const create = URL.createObjectURL;
	URL.createObjectURL = (blob) => {
		window.__shown = blob;
		return create(blob);
	};
	const click = HTMLAnchorElement.prototype.click;
	HTMLAnchorElement.prototype.click = function () {
		if (!this.download) click.call(this);
	};
});
const cells = () => page.$$eval('.sch-targets [role="radio"]', (bs) => bs.map((b) => ({ title: b.querySelector('.canon-button-title').textContent.trim(), via: b.querySelector('.sch-via')?.textContent.trim() ?? '', routed: !!b.closest('.sch-routed'), waterfall: !!b.querySelector('.canon-button-watermark[aria-hidden="true"] svg') && b.getAttribute('aria-describedby') === 'sch-waterfall' && !b.hasAttribute('aria-label') })));
const pickTitle = async (title) => {
	const found = await page.evaluate((title) => {
		const button = [...document.querySelectorAll('.sch-targets [role="radio"]')].find((b) => b.querySelector('.canon-button-title').textContent.trim() === title && (b.closest('.sch-routed') || !b.querySelector('.sch-via')));
		button?.click();
		return !!button;
	}, title);
	await sleep(150);
	return found;
};
const pickRouted = async (title) => {
	const found = await page.evaluate((title) => {
		const button = [...document.querySelectorAll('.sch-routed [role="radio"]')].find((b) => b.querySelector('.canon-button-title').textContent.trim() === title);
		button?.click();
		return !!button;
	}, title);
	await sleep(150);
	return found;
};
const expand = async () => {
	if (await count('.sch-more')) await page.click('.sch-more');
	await sleep(200);
};
const shownBytes = async (n = 16) => page.evaluate(async (n) => Array.from(new Uint8Array(await window.__shown.slice(0, n).arrayBuffer())), n);
const ascii = (bytes) => String.fromCharCode(...bytes);
const runRoute = async () => {
	await convert();
	await page.waitForSelector('.sch-ticket', { timeout: 120000 });
	await sleep(2300);
	await page.evaluate(() => document.querySelector('.sch-download')?.click());
};

await dropBytes('image.png', sample('image.png'));
const normalCells = await cells();
check('normal mode: no byte tools or inspections', normalCells.length > 0 && normalCells.some((c) => c.title === 'TIFF') && !normalCells.some((c) => ['Hex dump', 'Checksums', 'Metadata'].includes(c.title)), normalCells.map((c) => c.title).join());
await page.click('.sch-nerd .canon-switch');
await sleep(200);
const pngCells = await cells();
check('waterfall: hex dump carries the mark, JPEG does not', pngCells.find((c) => c.title === 'Hex dump')?.waterfall === true && pngCells.find((c) => c.title === 'JPEG')?.waterfall === false, JSON.stringify(pngCells.filter((c) => c.waterfall).map((c) => c.title)));
check('waterfall: checksums carry no mark', pngCells.find((c) => c.title === 'Checksums')?.waterfall === false);
const hexNode = [];
const walkAx = (n) => {
	if (n.role === 'radio' && n.name?.startsWith('Hex dump')) hexNode.push(n);
	(n.children ?? []).forEach(walkAx);
};
walkAx(await page.accessibility.snapshot());
const tip = await page.$eval('.sch-targets [aria-describedby="sch-waterfall"] .canon-button-watermark', (m) => [m.title, getComputedStyle(m).pointerEvents]);
check('waterfall: the cell is named by its label alone, Waterfall is its description', hexNode[0]?.name === 'Hex dump' && hexNode[0]?.description === 'Waterfall', JSON.stringify(hexNode));
check('waterfall: the mark carries a tooltip and takes the hover', tip[0].length > 0 && tip[1] === 'auto', JSON.stringify(tip));
await turbo(true);
await sleep(200);
const marked = await page.evaluate(() => {
	const cell = document.querySelector('.sch-direct .canon-button--oversized');
	const mark = cell?.querySelector('.canon-button-watermark');
	return mark ? [getComputedStyle(mark).position, getComputedStyle(cell).overflow].join() : '';
});
check('waterfall: the mark sits clipped behind the label and sizes nothing', marked === 'absolute,hidden', marked);
check('routes: a PNG has no routed targets', (await count('.sch-routed, .sch-more')) === 0);
await dropBytes('document.docx', sample('document.docx'));
await page.setViewport({ width: 1280, height: 720 });
await sleep(300);
const mimeLines = await page.$eval('.sch-mime', (code) => {
	const parts = [...code.childNodes].filter((n) => n.nodeType === 3);
	const range = document.createRange();
	const lines = parts.map((n) => {
		range.selectNodeContents(n);
		return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
	});
	return { parts: parts.length, lines, wraps: code.getClientRects().length || 1, height: code.getBoundingClientRect().height };
});
check('mime 1280x720: a long type breaks only after slashes, dots and hyphens', mimeLines.parts > 3 && mimeLines.lines.every((n) => n === 1), JSON.stringify(mimeLines));
await page.setViewport({ width: 1440, height: 900 });
await sleep(300);
const docxCells = await cells();
check('waterfall: DOCX to ZIP carries the mark', docxCells.find((c) => c.title === 'ZIP')?.waterfall === true, JSON.stringify(docxCells.find((c) => c.title === 'ZIP')));
check('routes: DOCX to Markdown stays direct', docxCells.some((c) => c.title === 'Markdown' && !c.routed && !c.via) && !docxCells.some((c) => c.routed));
await dropBytes('archive.zip', sample('archive.zip'));
check('waterfall: a real ZIP to TAR.GZ carries no mark', (await cells()).find((c) => c.title === 'TAR.GZ')?.waterfall === false, JSON.stringify(await cells()));

await dropBytes('video-h264-aac.mp4', sample('video-h264-aac.mp4'));
const slotBeforeFacts = await box('.sch-input');
const facts = await page
	.waitForFunction(() => /\d+ x \d+/.test(document.querySelector('.sch-details .canon-row-detail')?.textContent ?? '') && document.querySelector('.sch-details .canon-row-detail').textContent, { timeout: 10000 })
	.then((h) => h.jsonValue())
	.catch(() => '');
check('details: a video shows its resolution and duration, the slot keeps its size', /\d+ x \d+/.test(facts) && /\d+:\d{2}/.test(facts) && JSON.stringify(slotBeforeFacts) === JSON.stringify(await box('.sch-input')), facts);
const mp4Cells = await cells();
const firstRouted = mp4Cells.findIndex((c) => c.routed);
check('routes: MP4 lists routed targets after the direct ones, not collapsed', firstRouted > 0 && mp4Cells.slice(firstRouted).every((c) => c.routed) && (await count('.sch-more')) === 0, JSON.stringify(mp4Cells.map((c) => c.title + (c.via ? ` (${c.via})` : ''))));
check('routes: every routed label says what it goes through in three words at most', mp4Cells.filter((c) => c.routed).every((c) => /^via \S+( \S+)?$/.test(c.via)), mp4Cells.map((c) => c.via).join());
check('routes: no inspection output is a routed target', !mp4Cells.some((c) => c.routed && ['Hex dump', 'Base64', 'Checksums', 'Strings', 'Metadata', 'Text chunks', 'File list'].includes(c.title)));
check('keyboard: routed targets join the one tab stop', (await count('.sch-targets [role="radio"][tabindex="0"]')) === 1 && (await count('.sch-targets [role="radio"][tabindex="-1"]')) === mp4Cells.length - 1);
await page.focus('.sch-targets [tabindex="0"]');
await page.keyboard.press('End');
await sleep(200);
check('keyboard: End reaches the last routed target', await page.evaluate(() => document.activeElement.closest('.sch-routed') && document.activeElement === [...document.querySelectorAll('.sch-targets [role="radio"]')].at(-1) && document.activeElement.getAttribute('aria-checked') === 'true'));
check('routes: MP4 to PDF goes through the contact sheet', await pickRouted('PDF'));
check('route line: the whole chain', (await text('.sch-route')) === 'MP4 → contact sheet → PDF', await text('.sch-route'));
await turbo(false);
const normalRows = await page.$$eval('.sch-setting', (rs) => rs.map((r) => r.dataset.setting));
check('route settings: normal mode shows the last step only, ungrouped', (normalRows.length > 0 || (await count('.sch-preset')) > 0) && normalRows.every((id) => !id.includes('.')) && (await count('.sch-group')) === 0, normalRows.join());
await turbo(true);
await sleep(200);
const groups = await page.$$eval('.sch-group', (gs) => gs.map((g) => g.textContent.trim()));
check('route settings: turbo nerd mode shows each step, labelled', JSON.stringify(groups) === JSON.stringify(['Contact sheet', 'PDF']) && (await count('.sch-setting[data-setting="1.count"]')) === 1, groups.join());
await turbo(true);
await sleep(200);
await runRoute();
const pdfPages = await within(30000, page.evaluate(async () => {
	const { getMupdf } = await import('/app/lib/mupdf.ts');
	const mupdf = await getMupdf();
	const doc = mupdf.Document.openDocument(await window.__shown.arrayBuffer(), 'application/pdf');
	return doc.countPages();
}));
check('run MP4 → PNG → PDF: a one-page PDF', ascii(await shownBytes(5)) === '%PDF-' && pdfPages === 1, `${ascii(await shownBytes(5))} ${pdfPages} pages`);
check('run MP4 → PNG → PDF: the ticket names the route', (await rowText('Via')) === 'contact sheet' && (await rowText('Target')) === 'PDF', await rowText('Via'));
check('run MP4 → PNG → PDF: Recent holds it', (await page.$$eval('.sch-recent-file', (rs) => rs.map((r) => r.textContent.trim()))).some((t) => t.startsWith('PDF ·')));
check('run MP4 → PNG → PDF: output named after the input', (await text('.sch-out-name')).endsWith(' video-h264-aac.pdf'), await text('.sch-out-name'));
check('declared output: routed PDF has its type', await page.evaluate(() => window.__shown.type === 'application/pdf'));

const docxText = async () =>
	within(30000, page.evaluate(async () => {
		const bytes = new Uint8Array(await window.__shown.arrayBuffer());
		const view = new DataView(bytes.buffer);
		let end = bytes.length - 22;
		while (end > 0 && view.getUint32(end, true) !== 0x06054b50) end--;
		let at = view.getUint32(end + 16, true);
		const names = [];
		let doc = '';
		for (let i = 0; i < view.getUint16(end + 10, true); i++) {
			const method = view.getUint16(at + 10, true);
			const size = view.getUint32(at + 20, true);
			const nameLength = view.getUint16(at + 28, true);
			const local = view.getUint32(at + 42, true);
			const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
			names.push(name);
			if (name === 'word/document.xml') {
				const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
				const raw = bytes.slice(start, start + size);
				doc = method === 8 ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(raw);
			}
			at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
		}
		return { names: names.length, text: doc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() };
	}));
await dropBytes('document.pdf', sample('document.pdf'));
await page.waitForFunction(() => !document.querySelector('.is-tumbling'), { timeout: 5000 });
const slotBefore = await box('.sch-slot-to');
check('routes: PDF collapses its long routed group behind More', (await count('.sch-more')) === 1 && (await count('.sch-routed')) === 0 && (await text('.sch-more')) === 'More');
const pdfDirect = await count('.sch-targets [role="radio"]');
await page.focus('.sch-more');
await page.keyboard.press('Enter');
await sleep(300);
const slotAfter = await box('.sch-slot-to');
check('routes: More expands in place, the slot does not move', (await count('.sch-more')) === 0 && (await count('.sch-routed [role="radio"]')) > pdfDirect && JSON.stringify(slotBefore) === JSON.stringify(slotAfter), JSON.stringify([slotBefore, slotAfter]));
check('routes: focus lands on the first routed target', await page.evaluate(() => !!document.activeElement.closest('.sch-routed')));
check('routes: PDF to Word goes through text', await pickRouted('Word'));
check('route line: PDF → TXT → Word', (await text('.sch-route')) === 'PDF → TXT → Word', await text('.sch-route'));

await runRoute();
check('run PDF → TXT → Word: a DOCX', ascii(await shownBytes(2)) === 'PK');
const word = await docxText();
check('run PDF → TXT → Word: unzips and holds the text', word.names > 3 && word.text.length > 20, JSON.stringify(word).slice(0, 200));
check('declared output: routed Word has its type', await page.evaluate(() => window.__shown.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'));

// step 2 refuses input
await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	const docx = CONVERSIONS.find((c) => c.id === 'docx');
	window.__check = docx.check;
	docx.check = async () => false;
});
await pickRouted('Word');
await convert();
await page.waitForSelector('.sch-failure', { timeout: 60000 });
await sleep(2300);
check('failed step 2: the error names the step', (await text('.sch-failure')) === 'step 2 unsupported', await text('.sch-failure'));
check('failed step 2: the ticket names the step', (await rowText('Step')) === '2 · Word' && (await page.$eval('.sch-ticket', (t) => t.classList.contains('is-failed'))), await rowText('Step'));
await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	CONVERSIONS.find((c) => c.id === 'docx').check = window.__check;
});

await dropBytes('font.otf', sample('font.otf'));
check('routes: font to JPEG goes through the specimen', await pickRouted('JPEG'));
await runRoute();
const jpeg = await shownBytes(3);
check('run OTF → PNG → JPEG: a JPEG', jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg[2] === 0xff, jpeg.join());

await dropBytes('audio.wav', sample('audio.wav'));
check('routes: audio to WebP goes through the spectrogram', await pickRouted('WebP') && (await text('.sch-route')) === 'WAV → spectrogram → WebP', await text('.sch-route'));
await runRoute();
const webp = ascii(await shownBytes(12));
check('run WAV → PNG → WebP: a WebP', webp.startsWith('RIFF') && webp.endsWith('WEBP'), webp);

await dropBytes('data.sqlite', sample('data.sqlite'));
check('routes: two SQLite tables have no route', (await count('.sch-routed, .sch-more')) === 0, JSON.stringify(await cells()));

// audio webm: three steps
await within(30000, page.evaluate(async () => {
	const ctx = new AudioContext();
	const tone = ctx.createOscillator();
	const sink = ctx.createMediaStreamDestination();
	tone.connect(sink);
	tone.start();
	const recorder = new MediaRecorder(sink.stream, { mimeType: 'audio/webm;codecs=opus' });
	const parts = [];
	recorder.ondataavailable = (e) => parts.push(e.data);
	const stopped = new Promise((r) => (recorder.onstop = r));
	recorder.start();
	await new Promise((r) => setTimeout(r, 1000));
	recorder.stop();
	await stopped;
	const data = new DataTransfer();
	data.items.add(new File(parts, 'voice.webm'));
	document.querySelector('.sch-shell').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
}));
await page.waitForFunction(() => document.querySelector('.sch-input .canon-row[title]')?.title === 'voice.webm', { timeout: 15000 });
await sleep(1500);
await expand();
check('routes: an audio-only WebM reaches JPEG in three steps', await pickRouted('JPEG'));
check('route line: three steps', (await text('.sch-route')) === 'WEBM → FLAC → spectrogram → JPEG', await text('.sch-route'));
await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/route-line-3-steps.png` : '/dev/null' });
// nerd mode slows step
await turbo(true);
await sleep(200);
check('route settings: step 2 settings shown in turbo nerd mode', (await choose('Window', '4096')) && (await count('.sch-setting[data-setting="2.width"]')) === 1);
const wide = await page.$('.sch-setting[data-setting="2.width"] [role="spinbutton"]');
await wide.click({ clickCount: 3 });
await wide.type('4096');
await page.keyboard.press('Tab');
await sleep(150);
// hold step 2, abortable
await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	const step = CONVERSIONS.find((c) => c.id === 'spectrogram');
	window.__spectrogram = step.run;
	step.run = async (file, identity, values, progress, signal) => {
		for (let i = 1; i <= 30; i++) {
			await new Promise((resolve) => setTimeout(resolve, 100));
			signal?.throwIfAborted();
			progress(i / 60);
		}
		return window.__spectrogram(file, identity, values, progress, signal);
	};
});
await convert();
await page.waitForFunction(() => { const p = parseInt(document.querySelector('.sch-chip')?.textContent ?? ''); return p > 34 && p < 60; }, { timeout: 60000, polling: 10 });
const atCancel = parseInt(await text('.sch-chip'));
await page.click('.sch-cancel');
await page.waitForFunction(() => document.querySelector('.sch-run.is-idle'), { timeout: 10000 });
await sleep(300);
check('cancel in step 2: back to idle, no output, no failure', atCancel > 33 && atCancel < 67 && (await count('.sch-ticket')) === 0 && (await count('.sch-failure')) === 0 && (await text('.sch-out-name')).endsWith('—'), `cancelled at ${atCancel} %, ${await text('.sch-out-name')}`);
await runRoute();
await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	CONVERSIONS.find((c) => c.id === 'spectrogram').run = window.__spectrogram;
});
await turbo(true);
const three = await shownBytes(3);
check('route settings: the step 2 width reached the output', (await page.evaluate(async () => (await createImageBitmap(window.__shown)).width)) === 4096);
check('run WEBM → FLAC → PNG → JPEG: a JPEG', three[0] === 0xff && three[1] === 0xd8 && three[2] === 0xff && (await rowText('Via')) === 'FLAC → spectrogram', `${three.join()} ${await rowText('Via')}`);

await page.setViewport({ width: 1280, height: 720 });
await sleep(300);
const routedShown = () =>
	page.evaluate(() => {
		const scroll = document.querySelector('.sch-targets .sch-scroll').getBoundingClientRect();
		const chosen = document.querySelector('.sch-targets [aria-checked="true"]');
		const r = chosen?.getBoundingClientRect();
		return { more: !!document.querySelector('.sch-more'), routed: !!chosen?.closest('.sch-routed'), label: chosen?.textContent.trim(), shown: !!r && r.top >= scroll.top - 1 && r.bottom <= scroll.bottom + 1 };
	});
await dropBytes('document.pdf', sample('document.pdf'));
await page.waitForFunction(() => !document.querySelector('.is-tumbling'), { timeout: 5000 });
await sleep(200);
const pdfMemory = await routedShown();
check('memory: a remembered routed target opens More and is in view after the fall', !pdfMemory.more && pdfMemory.routed && pdfMemory.label.startsWith('Word') && pdfMemory.shown, JSON.stringify(pdfMemory));
await page.click('.sch-home');
await page.waitForFunction(() => !document.querySelector('.sch-shell'), { timeout: 10000 });
await page.goBack();
await page.waitForSelector('.sch-targets', { timeout: 15000 });
await sleep(500);
check('memory: after Home and Back the routed target is in view', (await routedShown()).shown, JSON.stringify(await routedShown()));
await page.setViewport({ width: 390, height: 844 });
await sleep(300);
const phoneCells = await page.evaluate(() =>
	[...document.querySelectorAll('.sch-targets [role="radio"]')].map((cell) => {
		const title = cell.querySelector('.canon-button-title');
		const via = cell.querySelector('.sch-via')?.getBoundingClientRect();
		const t = title.getBoundingClientRect();
		const lines = Math.round(t.height / parseFloat(getComputedStyle(title).lineHeight));
		return { label: title.textContent.trim(), lines, apart: !via || via.top >= t.bottom - 0.5, row: Math.round(cell.getBoundingClientRect().top), height: Math.round(cell.getBoundingClientRect().height) };
	}),
);
check('phone: a via line sits below its label', phoneCells.every((c) => c.apart), JSON.stringify(phoneCells.filter((c) => !c.apart)));
const viaFit = async () => page.$$eval('.sch-via', (vs) => vs.filter((v) => { const cell = v.closest('[role="radio"]').getBoundingClientRect(); const r = v.getBoundingClientRect(); return v.scrollWidth > v.clientWidth + 1 || r.left < cell.left - 0.5 || r.right > cell.right + 0.5; }).map((v) => v.textContent));
check('phone: every via line fits its cell', (await count('.sch-via')) > 0 && (await viaFit()).length === 0, (await viaFit()).join());
await page.setViewport({ width: 1440, height: 900 });
await sleep(300);
check('1440x900: every via line fits its cell', (await viaFit()).length === 0, (await viaFit()).join());
await page.setViewport({ width: 390, height: 844 });
await sleep(300);
check('phone: OpenDocument stays one word on one line', phoneCells.find((c) => c.label === 'OpenDocument')?.lines === 1, JSON.stringify(phoneCells.find((c) => c.label === 'OpenDocument')));
const rowHeights = Object.values(Object.groupBy(phoneCells, (c) => c.row)).map((cs) => new Set(cs.map((c) => c.height)).size);
check('phone: cells in one row share one height, rows size alone', rowHeights.every((n) => n === 1) && new Set(phoneCells.map((c) => c.height)).size > 1, JSON.stringify(phoneCells.map((c) => [c.label, c.row, c.height])));

// injected: none exist yet
await page.setViewport({ width: 1400, height: 1000 });
await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	const jpg = CONVERSIONS.find((c) => c.id === 'jpg');
	window.__jpg = { settings: jpg.settings, run: jpg.run };
	jpg.settings = [...jpg.settings, { type: 'text', id: 'note', label: 'Note', initial: '', max: 8, required: true }, { type: 'text', id: 'key', label: 'Key', initial: '', max: 16, secret: true }];
	jpg.run = (file, identity, values, ...rest) => {
		window.__values = values;
		return window.__jpg.run(file, identity, values, ...rest);
	};
});
await dropBytes('image.png', sample('image.png'));
await pickTitle('JPEG');
const textField = (id) => `.sch-setting[data-setting="${id}"] input`;
const field2 = await page.evaluate(() =>
	['note', 'key'].map((id) => {
		const input = document.querySelector(`.sch-setting[data-setting="${id}"] input`);
		return { type: input?.type, auto: input?.autocomplete, name: document.getElementById(input?.getAttribute('aria-labelledby'))?.textContent.trim() };
	}),
);
check('text setting: a text field and a password field, named by their rows', JSON.stringify(field2) === JSON.stringify([{ type: 'text', auto: 'off', name: 'Note' }, { type: 'password', auto: 'off', name: 'Key' }]), JSON.stringify(field2));
const textBox = await page.$eval(textField('note'), (input) => {
	const box = input.closest('.canon-stepper-centre');
	const style = getComputedStyle(box);
	const r = box.getBoundingClientRect();
	const row = input.closest('.sch-setting').getBoundingClientRect();
	return { border: parseFloat(style.borderTopWidth), inset: r.top - row.top, placeholder: input.placeholder, required: input.required };
});
check('text setting: a visible box inside the row, a required one says Required', textBox.border >= 1 && textBox.inset >= 4 && textBox.placeholder === 'Required' && textBox.required, JSON.stringify(textBox));
check('text setting: Convert is disabled while a required text is empty', await page.$eval('.sch-run', (b) => b.disabled));
await page.type(textField('note'), 'abcdefghijkl');
check('text setting: Convert is enabled once it is filled', !(await page.$eval('.sch-run', (b) => b.disabled)));
await page.type(textField('key'), 'hunter2');
check('text setting: typing stops at the maximum length', (await page.$eval(textField('note'), (i) => i.value)) === 'abcdefgh', await page.$eval(textField('note'), (i) => i.value));
await pickTitle('WebP');
await pickTitle('JPEG');
check('text setting: kept per target across a switch', (await page.$eval(textField('note'), (i) => i.value)) === 'abcdefgh' && (await page.$eval(textField('key'), (i) => i.value)) === 'hunter2');
await runRoute();
check('text setting: the values reach run', await page.evaluate(() => window.__values.note === 'abcdefgh' && window.__values.key === 'hunter2'), await page.evaluate(() => JSON.stringify(window.__values)));
await page.setViewport({ width: 390, height: 844 });
await sleep(300);
const textFit = await page.evaluate(() => {
	const r = (s) => document.querySelector(s).getBoundingClientRect();
	const card = r('.sch-settings');
	return ['note', 'key'].map((id) => {
		const row = r(`.sch-setting[data-setting="${id}"]`);
		const input = r(`.sch-setting[data-setting="${id}"] input`);
		return row.left >= card.left - 0.5 && row.right <= card.right + 0.5 && input.right <= row.right + 0.5 && input.width >= 100;
	});
});
check('text setting: the rows fit at 390 px', textFit.every(Boolean), JSON.stringify(textFit));
await page.setViewport({ width: 1400, height: 1000 });
await sleep(300);
await page.click('.sch-home');
await page.waitForFunction(() => !document.querySelector('.sch-shell'), { timeout: 10000 });
await page.goBack();
await page.waitForSelector(textField('key'), { timeout: 15000 });
await sleep(300);
check('text setting: after Home and Back the text stays, the secret is gone', (await page.$eval(textField('note'), (i) => i.value)) === 'abcdefgh' && (await page.$eval(textField('key'), (i) => i.value)) === '');
await pickTitle('WebP');
await pickTitle('JPEG');
check('text setting: the secret is gone from the target memory too', (await page.$eval(textField('key'), (i) => i.value)) === '');
await page.type(textField('key'), 'hunter2');
await page.click('.sch-clear');
await sleep(300);
await dropBytes('image.png', sample('image.png'));
await pickTitle('JPEG');
check('text setting: Clear forgets the secret', (await page.$eval(textField('key'), (i) => i.value)) === '' && (await page.$eval(textField('note'), (i) => i.value)) === 'abcdefgh');
await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	Object.assign(CONVERSIONS.find((c) => c.id === 'jpg'), window.__jpg);
});

await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	const jpg = CONVERSIONS.find((c) => c.id === 'jpg');
	window.__check = jpg.check;
	jpg.check = (...args) => new Promise((resolve) => setTimeout(resolve, 2500)).then(() => window.__check?.(...args) ?? true);
});
await dropSoon('checking.png', sample('image.png'));
await page.waitForFunction(() => document.querySelector('.sch-targets [role="radio"]'), { timeout: 15000 });
await sleep(300);
check('checks pending: targets shown, Convert disabled', (await count('.sch-targets [role="radio"]')) > 0 && (await page.$eval('.sch-run', (b) => b.disabled)));
await page.waitForFunction(() => !document.querySelector('.sch-run').disabled, { timeout: 15000 });
check('checks done: Convert enabled', true);
await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	CONVERSIONS.find((c) => c.id === 'jpg').check = window.__check;
});

// previews sanitised, bytes untouched
const evil = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" onload="window.__ran = 1"><script>window.__ran = 2</script><rect width="40" height="20" fill="#c2ad61" onclick="window.__ran = 3"/><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject></svg>';
const previewOf = (selector) =>
	page.$eval(selector, (img) => {
		const src = img.getAttribute('src') ?? '';
		const markup = src.startsWith('data:') ? decodeURIComponent(src.slice(src.indexOf(',') + 1)) : '';
		return { src: src.slice(0, 30), markup, shows: img.complete && img.naturalWidth > 0 };
	});
const inert = (p) => p.src.startsWith('data:image/svg+xml') && !/script|onload|onclick|foreignObject/i.test(p.markup) && p.markup.includes('<rect') && p.shows;
await dropBytes('evil.svg', Buffer.from(evil).toString('base64'));
const evilIn = await previewOf('.sch-input-preview img');
check('svg input: the preview is a sanitised data URL, no blob', inert(evilIn), JSON.stringify(evilIn));
await page.evaluate(async (evil) => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	const target = CONVERSIONS.find((c) => c.id === 'png');
	window.__png = target.run;
	target.run = async () => new File([evil], 'evil-out.svg', { type: 'image/svg+xml' });
}, evil);
await pickTitle('PNG');
await runRoute();
const evilOut = await previewOf('.sch-output .sch-preview img');
check('svg output: the preview is a sanitised data URL, no blob', inert(evilOut), JSON.stringify(evilOut));
const saved = await page.evaluate(async () => ({ text: await window.__shown.text(), type: window.__shown.type }));
check('svg output: the saved file keeps its bytes', saved.text === evil && saved.type === 'image/svg+xml', JSON.stringify(saved).slice(0, 120));
await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	CONVERSIONS.find((c) => c.id === 'png').run = window.__png;
});
const restoreIndex = await page.$$eval('.sch-recent-file', (rs) => rs.findIndex((r) => r.title === 'evil-out.svg'));
await page.$$eval('.sch-recent-file', (rs) => rs.at(-1).click());
await sleep(300);
await page.$$eval('.sch-recent-file', (rs, i) => rs[i].click(), restoreIndex);
await sleep(300);
const evilBack = await previewOf('.sch-output .sch-preview img');
check('svg from Recent: the preview is a sanitised data URL', restoreIndex >= 0 && inert(evilBack), JSON.stringify(evilBack));
check('svg: no script ran', await page.evaluate(() => window.__ran === undefined));
check('previews: no blob URL of a scriptable type', await page.evaluate(async () => {
	const srcs = [...document.querySelectorAll('.sch-shell [src^="blob:"]')].map((el) => el.src);
	const types = await Promise.all(srcs.map((src) => fetch(src).then((r) => r.blob()).then((b) => b.type)));
	return types.every((t) => !/svg|html|xml/.test(t));
}));

await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	const jpg = CONVERSIONS.find((c) => c.id === 'jpg');
	window.__accepts = jpg.accepts;
	let calls = 0;
	// call 2 is per-file
	jpg.accepts = (identity) => {
		if (++calls === 2) throw new Error('boom');
		return window.__accepts(identity);
	};
	window.__made = [];
	window.__revoked = [];
	const create = URL.createObjectURL;
	URL.createObjectURL = (blob) => {
		const url = create(blob);
		window.__made.push(url);
		window.__shown = blob;
		return url;
	};
	const revoke = URL.revokeObjectURL;
	URL.revokeObjectURL = (url) => {
		window.__revoked.push(url);
		revoke(url);
	};
});
await dropSoon('failing.png', sample('image.png'));
await page.waitForFunction(() => !document.querySelector('.sch-loading'), { timeout: 15000 });
await sleep(500);
const leak = await page.evaluate(() => ({ made: window.__made, revoked: window.__revoked, error: !!document.querySelector('.sch-error') }));
check('failed load: the preview URL is revoked', leak.made.length > 0 && leak.made.every((u) => leak.revoked.includes(u)), JSON.stringify(leak));
await page.evaluate(async () => {
	const { CONVERSIONS } = await import(window.__convertUrl);
	CONVERSIONS.find((c) => c.id === 'jpg').accepts = window.__accepts;
});

const polyglot = Buffer.concat([readFileSync(join(SAMPLES, 'image.png')), readFileSync(join(SAMPLES, 'archive.zip'))]).toString('base64');
const detected = await within(30000, page.evaluate(async (b64) => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const identity = await identify(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'poly.png'));
	return Object.hasOwn(identity, 'also');
}, polyglot));
// no detector: findings injected
if (!detected)
	await page.evaluate(() =>
		Object.defineProperty(Object.prototype, 'also', {
			configurable: true,
			get() {
				return this.mime === 'image/png' && 'kind' in this ? window.__also : undefined;
			},
		}),
	);
await page.evaluate(() => (window.__also = [{ mime: 'application/zip', label: 'ZIP archive', offset: 1000, length: 200 }]));
for (const [width, height] of [[1280, 720], [390, 844]]) {
	await page.setViewport({ width, height });
	await dropBytes('plain.png', sample('image.png'));
	const plain = await box('.sch-input');
	await dropBytes('poly.png', polyglot);
	const rows = await page.$$eval('.sch-input .sch-also .canon-row', (rs) => rs.map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
	check(`polyglot ${width}x${height}: an Also row names the finding${detected ? '' : ' (injected)'}`, rows.length === 1 && rows[0] === 'Also ZIP archive', rows.join());
	const poly = await box('.sch-input');
	const clear = await box('.sch-clear');
	if (width > 1000) check(`polyglot ${width}x${height}: the Input slot keeps its size and Clear stays inside`, JSON.stringify(plain) === JSON.stringify(poly) && clear.bottom <= poly.bottom, JSON.stringify([plain, poly, clear]));
	else check(`polyglot ${width}x${height}: the row fits the card`, (await box('.sch-also')).right <= poly.right + 0.5);
}
if (!detected) {
	await page.setViewport({ width: 1280, height: 720 });
	await page.evaluate(() => (window.__also = ['ZIP archive', 'PDF document', 'JPEG image', 'MP3 audio'].map((label, i) => ({ mime: 'x/y', label, offset: i, length: 1 }))));
	const plain = await box('.sch-input');
	await dropBytes('many.png', polyglot);
	const many = await page.$eval('.sch-also', (s) => ({ rows: s.children.length, scrolls: s.scrollHeight > s.clientHeight && getComputedStyle(s).overflowY === 'auto' }));
	const clear = await box('.sch-clear');
	check('polyglot: four findings scroll inside the Input slot, Clear stays inside', many.rows === 4 && many.scrolls && JSON.stringify(plain) === JSON.stringify(await box('.sch-input')) && clear.bottom <= plain.bottom, JSON.stringify([many, plain, clear]));
	await page.evaluate(() => delete Object.prototype.also);
}
const errataPdf = Buffer.concat([readFileSync(join(SAMPLES, 'document.pdf')), Buffer.from('\n9 0 obj << /Type /EmbeddedFile /Subtype /application#2Fx-errata-document >> endobj\n')]).toString('base64');
const ataHeader = Buffer.alloc(30);
ataHeader.writeUInt32LE(0x04034b50, 0);
ataHeader.writeUInt16LE(8, 26);
const ata = Buffer.concat([ataHeader, Buffer.from('mimetypeapplication/x-errata-document')]).toString('base64');
const title = () =>
	page.evaluate(() => {
		const type = document.querySelector('.sch-type');
		const logo = type.querySelector('.sch-logo');
		const r = document.querySelector('.sch-identity').getBoundingClientRect();
		return { text: type.textContent.trim(), logo: !!logo?.querySelector('svg'), hidden: logo?.getAttribute('aria-hidden'), leading: !logo || logo.getBoundingClientRect().left <= type.getBoundingClientRect().left + 1, height: r.height };
	});
for (const [width, height] of [[1440, 900], [390, 844]]) {
	await page.setViewport({ width, height });
	await dropBytes('plain.pdf', sample('document.pdf'));
	const plain = await title();
	const slot = await box('.sch-input');
	await dropBytes('errata.pdf', errataPdf);
	const errata = await title();
	check(`errata ${width}x${height}: an ordinary PDF has no logo`, !plain.logo, JSON.stringify(plain));
	check(`errata ${width}x${height}: an Errata PDF has the logo, hidden, before the title`, errata.text === 'Errata PDF' && errata.logo && errata.hidden === 'true' && errata.leading, JSON.stringify(errata));
	check(`errata ${width}x${height}: the title block and slot keep their size`, errata.height === plain.height && (width < 1000 || JSON.stringify(slot) === JSON.stringify(await box('.sch-input'))), JSON.stringify([plain.height, errata.height]));
	await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/errata-${width}.png` : '/dev/null' });
}
await dropSoon('doc.ata', ata);
await page.waitForFunction(() => document.querySelector('.sch-mime')?.textContent && !document.querySelector('.sch-loading'), { timeout: 15000 });
check('errata: a standalone Errata document has the logo', (await title()).logo && (await text('.sch-mime')) === 'application/x-errata-document', JSON.stringify(await title()));
await page.setViewport({ width: 1400, height: 1000 });

const searched = await within(60000, page.evaluate(async (files) => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const { conversionsForFile } = await import('/app/lib/schemata/convert.ts');
	const { routesFor } = await import('/app/lib/schemata/routes.ts');
	const out = {};
	for (const [name, b64] of Object.entries(files)) {
		const file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name);
		const identity = await identify(file);
		const direct = await conversionsForFile(file, identity);
		const started = performance.now();
		for (let i = 0; i < 10; i++) routesFor(identity, direct);
		out[name] = (performance.now() - started) / 10;
	}
	return out;
}, Object.fromEntries(['image.png', 'image-animated.gif', 'image.svg', 'video-h264-aac.mp4', 'audio.mp3', 'document.pdf', 'document.docx', 'document.md', 'data.csv', 'data.json', 'data.sqlite', 'archive.zip', 'font.otf', 'model.stl'].map((n) => [n, sample(n)]))));
check('routes: the search takes under 5 ms per input', Object.values(searched).every((ms) => ms < 5), Object.entries(searched).map(([n, ms]) => `${n} ${ms.toFixed(2)}`).join(', '));

// batch: two pngs, zip
await page.goto(`${BASE}/schemata`, { waitUntil: 'networkidle2' });
await page.evaluate(() => [...document.querySelectorAll('.sch-mode button')].find((b) => /batch/i.test(b.textContent)).click());
await page.evaluate((files) => {
	const data = new DataTransfer();
	for (const [name, b64] of files) data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name));
	document.querySelector('.sch-shell').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
}, [['a.png', sample('image.png')], ['b.png', sample('image.png')]]);
await page.waitForFunction(() => document.querySelectorAll('.sch-queue tbody tr').length === 2 && document.querySelector('.sch-targets [data-target]') && !document.querySelector('.sch-input.is-loading'), { timeout: 15000 });
await page.evaluate(() => document.querySelector('.sch-targets [data-target="webp"]')?.click());
await page.click('.sch-run');
const batched = await page.waitForFunction(() => document.querySelectorAll('.sch-queue tr.is-done').length === 2 && /schemata-webp\.zip/.test(document.querySelector('.sch-output')?.innerText ?? ''), { timeout: 30000 }).then(() => true, () => false);
check('batch: two pngs convert into one zip', batched, await page.$$eval('.sch-queue tbody tr', (r) => r.map((x) => x.className + ' ' + x.innerText.replace(/\s+/g, ' ')).join(' | ')));

await finish({ close: () => within(15000, browser.close()) });
process.exit();
