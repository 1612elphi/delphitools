// BASE_URL=http://localhost:<port> node scripts/verify/schemata.mjs

import { BASE, check, finish, launch, sleep } from './harness.mjs';

const { browser, page } = await launch();

// a 32x16 PNG, a one-second 440 Hz WAV and a one-second WebM, built in the page
async function drop(kind, name) {
	await page.evaluate(
		async (kind, name) => {
			let blob;
			if (kind === 'png') {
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
			document
				.querySelector('.sch-shell')
				.dispatchEvent(
					new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
				);
		},
		kind,
		name,
	);
	await page.waitForSelector('.sch-targets', { timeout: 15000 });
	await sleep(150);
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
	await page.click('.sch-run');
	await page.waitForSelector('.sch-ticket', { timeout: 30000 });
	// the ticket prints for about 1.9 s
	await sleep(2300);
}

await page.goto(`${BASE}/schemata`, { waitUntil: 'networkidle2' });
await page.waitForSelector('.sch-shell', { timeout: 15000 });

check('empty: skeleton modules', (await count('.sch-skeleton')) === 2);
check('empty: run disabled', await page.$eval('.sch-run', (b) => b.disabled));
check('empty: no output', (await text('.sch-preview')) === 'Empty');

const left = (selector) =>
	page.$eval(selector, (el) => Math.round(el.getBoundingClientRect().left));
const outputLeft = await left('.sch-output');
await drop('png', 'pic.jpg');
check('load: the output module does not move sideways', (await left('.sch-output')) === outputLeft, `${outputLeft} then ${await left('.sch-output')}`);
await sleep(600);
const joined = await page.evaluate(() => {
	const box = (s) => document.querySelector(s).getBoundingClientRect();
	const y = box('.sch-line').top;
	return ['.sch-input', '.sch-middle', '.sch-output'].every((s) => box(s).top < y && box(s).bottom > y);
});
check('load: the line meets all three modules', joined);
check('png: identified by content', (await text('.sch-type')).startsWith('PNG image data'), await text('.sch-type'));
check('png: mime', (await text('.sch-mime')) === 'image/png');
check('png: extension mismatch flagged', (await count('.sch-mismatch')) === 1);
const targets = await page.$$eval('.sch-targets button', (bs) => bs.map((b) => b.textContent.trim()));
check('png: targets exclude PNG', targets.join() === 'JPEG,WebP,AVIF,JPEG XL,TIFF,PDF,ICO,Metadata,Text chunks,Hex dump,Base64,Checksums,Strings', targets.join());
check('png: route on the run button', (await text('.sch-route')) === 'PNG → JPEG', await text('.sch-route'));

const normal = await count('.sch-setting');
await page.click('.sch-nerd .canon-switch');
await sleep(150);
const nerd = await count('.sch-setting');
check('nerd mode shows more settings', normal === 2 && nerd === 3, `${normal} then ${nerd}`);

await page.click('.sch-run');
await page.waitForSelector('.sch-run.is-prep', { timeout: 2000 });
check('run: preparing state', true);
await page.waitForSelector('.sch-run.is-run', { timeout: 5000 });
check('run: progress state', (await text('.sch-chip')).endsWith('%'));
await page.waitForSelector('.sch-ticket', { timeout: 30000 });
await sleep(2300);
check('done: output named', (await text('.sch-out-name')).includes('pic.jpg'), await text('.sch-out-name'));
check('done: image preview', (await count('.sch-preview img')) === 1);
check('done: output zone ready', (await count('.sch-output.is-ready')) === 1);
check('done: input empty again', (await count('.sch-drop')) === 1 && (await count('.sch-skeleton')) === 2);
check('done: ticket rows', (await count('.sch-paper dl div')) === 8);
const ticketHeight = await page.$eval('.sch-ticket', (el) => el.getBoundingClientRect().height);
check('done: ticket printed in full', ticketHeight > 200, `${ticketHeight}px`);
const outType = await page.evaluate(async () => {
	const response = await fetch(document.querySelector('.sch-preview img').src);
	const bytes = new Uint8Array(await response.arrayBuffer());
	return [bytes[0], bytes[1], bytes[2]].map((b) => b.toString(16)).join(' ');
});
check('done: output is a JPEG', outType === 'ff d8 ff', outType);

await page.click('.sch-tear');
await sleep(700);
check('tear: ticket removed', (await count('.sch-ticket')) === 0);

await drop('wav', 'tone.mp3');
check('wav: identified by content', (await text('.sch-mime')) === 'audio/x-wav', await text('.sch-mime'));
check('wav: extension mismatch flagged', (await count('.sch-mismatch')) === 1);
check('wav: spectrogram offered', await pick('Spectrogram'));
await run();
check('spectrogram: output named', (await text('.sch-out-name')).includes('tone.png'), await text('.sch-out-name'));
const size = await page.$eval('.sch-preview img', (img) => `${img.naturalWidth}x${img.naturalHeight}`);
check('spectrogram: 1024 x 512 image', size === '1024x512', size);
const peak = await page.evaluate(async () => {
	const img = document.querySelector('.sch-preview img');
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

check('recent: both conversions listed, newest first', (await page.$$eval('.sch-recent-file', (bs) => bs.map((b) => b.textContent.trim()).join())) === 'tone.png,pic.jpg');
await page.click('.sch-recent-file:last-child');
await sleep(200);
check('recent: a row returns its file to the output', (await text('.sch-out-name')).includes('pic.jpg'));
await page.click('.sch-recent-file:first-child');
await sleep(200);

await page.click('.sch-send');
await sleep(700);
const tools = await count('.sch-tool');
check('send: tools that accept an image listed', tools > 3, `${tools} tools`);
check('send: input and run button hidden', (await count('.sch-input')) === 0 && (await count('.sch-run')) === 0);
check('send: ticket torn off', (await count('.sch-ticket')) === 0);
await page.click('.sch-back');
await sleep(600);
check('back: input returns', (await count('.sch-input')) === 1);

await page.click('.sch-reuse');
await page.waitForSelector('.sch-targets', { timeout: 15000 });
check('reuse: output loaded as input', (await text('.sch-type')).startsWith('PNG image data'));
check('hex: offered', await pick('Hex dump'));
await run();
const dump = await text('.sch-preview pre');
check('hex: dump starts with the PNG signature', dump.startsWith('00000000 89 50 4e 47 0d 0a 1a 0a'), dump.slice(0, 40));

await drop('webm', 'clip.webm');
check('video: identified by content', (await text('.sch-mime')) === 'video/webm', await text('.sch-mime'));
check('video: MP4 offered', await pick('MP4'));
check('video: route on the run button', (await text('.sch-route')) === 'WEBM → MP4', await text('.sch-route'));
await run();
check('video: output named', (await text('.sch-out-name')).includes('clip.mp4'), await text('.sch-out-name'));
const clip = await page.evaluate(async () => {
	const video = document.querySelector('.sch-preview video');
	if (video.readyState < 1) await new Promise((resolve) => (video.onloadedmetadata = resolve));
	const bytes = new Uint8Array(await (await fetch(video.src)).arrayBuffer());
	return { brand: String.fromCharCode(...bytes.subarray(4, 8)), duration: video.duration, width: video.videoWidth };
});
check('video: output is a playable MP4', clip.brand === 'ftyp' && clip.duration > 0.5 && clip.width === 320, JSON.stringify(clip));
const codecRow = () => page.$$eval('.sch-paper dl div', (rows) => rows.map((r) => r.textContent.replace(/\s+/g, ' ').trim()).find((t) => t.startsWith('Codecs')) ?? '');
check('video: ticket names the codec written', (await codecRow()).includes('avc1'), await codecRow());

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

await page.click('.sch-reuse');
await page.waitForSelector('.sch-targets', { timeout: 15000 });
await pick('WebM');
check('copy: offered', await choose('Codec', 'Copy'));
await page.click('.sch-run');
await page.waitForSelector('.sch-error', { timeout: 15000 });
check('copy: H.264 into WebM is refused', (await text('.sch-error')) === 'webm excludes avc', await text('.sch-error'));
await pick('MP4');
await choose('Codec', 'Copy');
await run();
check('copy: MP4 to MP4 keeps the codec', (await codecRow()).includes('avc1'), await codecRow());

await page.click('.sch-reuse');
await page.waitForSelector('.sch-targets', { timeout: 15000 });
await page.evaluate(() => {
	const supported = VideoEncoder.isConfigSupported.bind(VideoEncoder);
	VideoEncoder.isConfigSupported = (config) => (config.codec.startsWith('hvc1') || config.codec.startsWith('hev1') ? Promise.resolve({ supported: false, config }) : supported(config));
});
await pick('MP4');
await choose('Codec', 'HEVC');
await run();
check('fallback: H.264 written when HEVC cannot be encoded', (await codecRow()).includes('avc1'), await codecRow());

await finish(browser);
