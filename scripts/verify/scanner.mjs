// settings scanner against a fake camera: Chrome plays a y4m built from a
// settings QR; native BarcodeDetector run, zxing run, no-camera run
// SHOTS=<dir> saves a picture of each state

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE, launch, check, finish, sleep } from './harness.mjs';

const shots = process.env.SHOTS;
const dir = mkdtempSync(join(tmpdir(), 'dt-scanner-'));
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2 };

const VALUES = {
	'appearance.mode': 'dark',
	'colour.hexCase': 'upper',
	'tools.jsonIndent': '4',
	'tools.angleUnit': 'rad',
	'drawer.recentsCount': 3,
};
const EXPORT = JSON.stringify({ v: 1, values: VALUES });

async function allowStorage(page) {
	await page.goto(BASE, { waitUntil: 'domcontentloaded' });
	await page.evaluate(() => {
		localStorage.clear();
		localStorage.setItem('ls-allowed', 'true');
	});
}

// the QR matrix and a PNG of it, from the app's own encoder
const { browser: plain, page: plainPage } = await launch();
await allowStorage(plainPage);
const { matrix, png } = await plainPage.evaluate(async (json) => {
	const { encodeSettingsQR } = await import('/app/lib/settings-qr.ts');
	const { matrix } = await encodeSettingsQR(json);
	const scale = 8;
	const side = (matrix.length + 8) * scale;
	const canvas = new OffscreenCanvas(side, side);
	const ctx = canvas.getContext('2d');
	ctx.fillStyle = '#fff';
	ctx.fillRect(0, 0, side, side);
	ctx.fillStyle = '#000';
	matrix.forEach((row, y) =>
		row.forEach((dark, x) => {
			if (dark)
				ctx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
		}),
	);
	const blob = await canvas.convertToBlob({ type: 'image/png' });
	const bytes = new Uint8Array(await blob.arrayBuffer());
	return { matrix, png: [...bytes] };
}, EXPORT);
await plain.close();
check('settings QR encodes', matrix.length >= 21, `${matrix.length} modules`);
const pngPath = join(dir, 'settings-qr.png');
writeFileSync(pngPath, Buffer.from(png));

// y4m 4:2:0, the code centred on white, ten identical frames
const W = 640;
const H = 480;
const module = Math.floor(440 / (matrix.length + 8));
const offset = (n) => Math.floor((n - matrix.length * module) / 2);
const luma = Buffer.alloc(W * H, 235);
for (let y = 0; y < matrix.length; y++)
	for (let x = 0; x < matrix.length; x++)
		if (matrix[y][x])
			for (let dy = 0; dy < module; dy++)
				luma.fill(
					16,
					(offset(H) + y * module + dy) * W + offset(W) + x * module,
					(offset(H) + y * module + dy) * W + offset(W) + (x + 1) * module,
				);
const chroma = Buffer.alloc((W / 2) * (H / 2) * 2, 128);
const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, chroma]);
const y4mPath = join(dir, 'settings-qr.y4m');
writeFileSync(
	y4mPath,
	Buffer.concat([
		Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`),
		...Array.from({ length: 10 }, () => frame),
	]),
);
check('y4m written', true, `${module} px a module`);

const CAMERA = [
	'--use-fake-device-for-media-stream',
	`--use-file-for-fake-video-capture=${y4mPath}`,
];

const state = (page) =>
	page.evaluate(() =>
		document.querySelector('.dt-scan')?.getAttribute('data-state'),
	);

const waitState = (page, want, timeout = 10000) =>
	page
		.waitForFunction(
			(w) =>
				document
					.querySelector('.dt-scan')
					?.getAttribute('data-state') === w,
			{ timeout },
			want,
		)
		.then(
			() => true,
			() => false,
		);

const clickText = (page, root, text) =>
	page.evaluate(
		(r, t) => {
			const b = [...document.querySelectorAll(`${r} button`)].find(
				(x) =>
					x.textContent.trim() === t ||
					x.getAttribute('aria-label') === t,
			);
			b?.click();
			return !!b;
		},
		root,
		text,
	);

async function openPrivacy(page) {
	await page.goto(BASE, { waitUntil: 'networkidle2' });
	await page.waitForSelector('.dt-main', { timeout: 15000 });
	await page.evaluate(() =>
		[...document.querySelectorAll('button')]
			.find((b) => b.textContent.trim() === 'Settings')
			?.click(),
	);
	// desktop: a tab; phone: a row that pushes the section
	await page.waitForFunction(
		() => {
			const b = [...document.querySelectorAll('dialog[open] button')].find(
				(x) => x.textContent.trim() === 'Privacy & data',
			);
			b?.click();
			return !!b;
		},
		{ timeout: 5000 },
	);
	await sleep(300);
}

/** ms from the Scan settings click to the first camera frame on screen */
const clickScanAndTime = (page) =>
	page.evaluate(
		() =>
			new Promise((resolve) => {
				const scan = [...document.querySelectorAll('button')].find(
					(b) => b.textContent.trim() === 'Scan settings',
				);
				const t0 = performance.now();
				scan.click();
				const poll = () => {
					const v = document.querySelector('.dt-scan-video');
					if (v && v.readyState >= 2 && !v.paused)
						return resolve(performance.now() - t0);
					if (performance.now() - t0 > 10000) return resolve(-1);
					requestAnimationFrame(poll);
				};
				poll();
			}),
	);

async function shot(page, name) {
	if (!shots) return;
	await sleep(400);
	await page.screenshot({ path: join(shots, `${name}.png`) });
}

const stored = (page) =>
	page.evaluate(
		() => JSON.parse(localStorage.getItem('dt:settings') ?? '{}').values ?? {},
	);

// run 1: native BarcodeDetector, fake camera
{
	const { browser, page } = await launch({
		viewport: PHONE,
		args: [...CAMERA, '--use-fake-ui-for-media-stream'],
	});
	await allowStorage(page);
	await openPrivacy(page);
	const native = await page.evaluate(
		async () =>
			typeof BarcodeDetector !== 'undefined' &&
			(await BarcodeDetector.getSupportedFormats()).includes('qr_code'),
	);
	check('native BarcodeDetector reads QR here', native);
	const ms = await clickScanAndTime(page);
	check('camera preview after Scan settings', ms > 0, `${ms.toFixed(0)} ms`);
	console.log(`MEASURE native: Scan settings to preview ${ms.toFixed(0)} ms`);
	check('no loading state with native decoding', (await state(page)) !== 'loading');
	await shot(page, 'scan-live');
	check('found', await waitState(page, 'found'));
	await shot(page, 'scan-found');
	const panel = (await page.$eval('.dt-scan-panel', (el) => el.textContent)).replace(/\s+/g, ' ').trim();
	check('counts per section', /5 values/.test(panel) && /Tools\s*2/.test(panel), panel);
	check('Cancel returns to scanning', (await clickText(page, '.dt-scan', 'Cancel')) && (await state(page)) === 'scanning');
	check('found again', await waitState(page, 'found'));
	await clickText(page, '.dt-scan', 'Import');
	await page.waitForFunction(() => !document.querySelector('.dt-scan'), { timeout: 3000 }).catch(() => {});
	check('scanner closed after Import', !(await page.$('.dt-scan')));
	const values = await stored(page);
	check(
		'imported settings stored',
		Object.entries(VALUES).every(([k, v]) => values[k] === v),
		JSON.stringify(values),
	);
	check('settings sheet still open under it', !!(await page.$('dialog[open]')));

	// close stops the camera
	await clickText(page, 'body', 'Scan settings');
	await waitState(page, 'scanning');
	await page.evaluate(() => {
		window.__scanTracks = document.querySelector('.dt-scan-video').srcObject.getTracks();
	});
	await clickText(page, '.dt-scan', 'Close');
	const ended = await page.evaluate(() => window.__scanTracks.every((t) => t.readyState === 'ended'));
	check('Close ends the camera tracks', ended);
	await page.waitForFunction(() => !document.querySelector('.dt-scan'), { timeout: 3000 });

	// an in-app route change stops the camera and closes the scanner
	await clickText(page, 'body', 'Scan settings');
	check('scanner opens again', await waitState(page, 'scanning'));
	const routed = await page.evaluate(() => {
		window.__scanTracks = document.querySelector('.dt-scan-video').srcObject.getTracks();
		const link = document.querySelector('a[href^="/tools/"]');
		link?.click();
		return link?.getAttribute('href');
	});
	await page.waitForFunction(() => !document.querySelector('.dt-scan'), { timeout: 3000 }).catch(() => {});
	check('route change closes the scanner', !(await page.$('.dt-scan')), `${routed} -> ${new URL(page.url()).pathname}`);
	check(
		'route change ends the camera tracks',
		await page.evaluate(() => window.__scanTracks.every((t) => t.readyState === 'ended')),
	);
	await browser.close();
}

// run 2: no BarcodeDetector, zxing downloads with progress
{
	const { browser, page } = await launch({
		viewport: PHONE,
		args: [...CAMERA, '--use-fake-ui-for-media-stream'],
	});
	await page.evaluateOnNewDocument(() => {
		delete globalThis.BarcodeDetector;
	});
	// cold HTTP cache for the decoder
	const cdp = await page.createCDPSession();
	await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
	await allowStorage(page);
	await openPrivacy(page);
	const timing = await page.evaluate(
		() =>
			new Promise((resolve) => {
				const scan = [...document.querySelectorAll('button')].find(
					(b) => b.textContent.trim() === 'Scan settings',
				);
				const t0 = performance.now();
				let loadingAt = -1;
				let progress = '';
				scan.click();
				const poll = () => {
					const s = document.querySelector('.dt-scan')?.getAttribute('data-state');
					if (s === 'loading' && loadingAt < 0) loadingAt = performance.now() - t0;
					if (s === 'loading')
						progress =
							document.querySelector('.dt-scan-line-row .dt-scan-muted')?.textContent ?? progress;
					if (s === 'scanning' || s === 'found')
						return resolve({ loadingAt, ready: performance.now() - t0, progress });
					if (performance.now() - t0 > 20000) return resolve({ loadingAt, ready: -1, progress });
					requestAnimationFrame(poll);
				};
				poll();
			}),
	);
	check('loading state shown without native decoding', timing.loadingAt >= 0, `at ${timing.loadingAt.toFixed(0)} ms`);
	check('progress in KB', /KB/.test(timing.progress), timing.progress);
	check('decoder ready', timing.ready > 0, `${timing.ready.toFixed(0)} ms`);
	console.log(`MEASURE zxing: Scan settings to decoder ready ${timing.ready.toFixed(0)} ms (loading shown at ${timing.loadingAt.toFixed(0)} ms, last progress ${timing.progress})`);
	check('zxing finds the code', await waitState(page, 'found', 15000));
	await browser.close();
}

// run 3: camera refused; From image fallback
{
	const { browser, page } = await launch({
		viewport: PHONE,
		args: CAMERA,
		ignore: [/NotAllowedError|Permission/],
	});
	await allowStorage(page);
	await page.browserContext().overridePermissions(BASE, []);
	await openPrivacy(page);
	await clickText(page, 'body', 'Scan settings');
	check('refused camera shows the error state', await waitState(page, 'error'));
	check('From image, Paste and Retry offered', (await page.$eval('.dt-scan-panel', (el) => el.textContent)).match(/From image|Paste|Retry/g)?.length === 3);
	await shot(page, 'scan-error');
	const input = await page.$('.dt-scan input[type=file]');
	await input.uploadFile(pngPath);
	check('a QR image is found', await waitState(page, 'found'));
	await browser.close();
}

await finish(undefined);
