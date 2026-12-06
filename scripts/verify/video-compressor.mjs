// the canon video-compressor: slot, source, platform targets, Auto and Manual, compress under a size, no audio, cancel, paste, clear
import { launch, visit, check, finish, sleep, dropClip, captureObjectUrl } from './harness.mjs';

const { browser, page } = await launch();
await visit(page, '/tools/video-compressor');

// harness makeClip paints flat colour; noise gives the encoder real work
function makeNoise({ width = 640, height = 360, ms = 3000, share = 1, name = 'noise.webm', audio = true } = {}) {
	return page.evaluate(
		async ({ width, height, ms, share, name, audio }) => {
			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
			const ctx = canvas.getContext('2d');
			const stream = canvas.captureStream(30);
			const ac = new AudioContext();
			const osc = ac.createOscillator();
			const dest = ac.createMediaStreamDestination();
			osc.connect(dest);
			osc.start();
			if (audio) for (const track of dest.stream.getAudioTracks()) stream.addTrack(track);
			const recorder = new MediaRecorder(stream, {
				mimeType: audio ? 'video/webm;codecs=vp8,opus' : 'video/webm;codecs=vp8',
				videoBitsPerSecond: 4_000_000,
			});
			const chunks = [];
			recorder.ondataavailable = (e) => chunks.push(e.data);
			const stopped = new Promise((r) => (recorder.onstop = r));
			recorder.start(100);
			const t0 = performance.now();
			await new Promise((resolve) => {
				const tick = () => {
					for (let y = 0; y < height; y += 20)
						for (let x = 0; x < width; x += 20) {
							if (Math.random() > share) continue;
							ctx.fillStyle = `hsl(${Math.random() * 360} 70% ${30 + Math.random() * 40}%)`;
							ctx.fillRect(x, y, 20, 20);
						}
					if (performance.now() - t0 < ms) requestAnimationFrame(tick);
					else resolve();
				};
				tick();
			});
			recorder.stop();
			await stopped;
			osc.stop();
			window.__clip = new File([new Blob(chunks, { type: 'video/webm' })], name, { type: 'video/webm' });
			return window.__clip.size;
		},
		{ width, height, ms, share, name, audio },
	);
}

// a cell's name: its label when it shows a platform cell, else its title
const cells = (selector) =>
	page.$$eval(`${selector} [role="radio"]`, (cs) =>
		cs.map(
			(c) =>
				`${c.getAttribute('aria-label') || c.textContent.trim()}${c.disabled ? '!' : ''}${c.getAttribute('aria-checked') === 'true' ? '*' : ''}`,
		),
	);
const pick = (selector, text) =>
	page.evaluate(
		(selector, text) =>
			[...document.querySelectorAll(`${selector} [role="radio"]`)]
				.find((b) => (b.getAttribute('aria-label') || b.textContent.trim()) === text)
				.click(),
		selector,
		text,
	);
const typeInto = async (selector, text) => {
	await page.$eval(`${selector} input`, (el) => (el.focus(), el.select()));
	await page.keyboard.type(text);
	await page.keyboard.press('Tab');
	await sleep(200);
};
const tiles = (selector) =>
	page.$$eval(`${selector} .canon-tiles-value`, (vs) => vs.map((v) => v.textContent.trim()));
// blocks under the floating transport, by class and top
const covered = () =>
	page.evaluate(() => {
		const f = document.querySelector('.video-compressor .canon-split-footer').getBoundingClientRect();
		return [...document.querySelectorAll('.video-compressor .canon-split-pane > *')]
			.filter((el) => !el.matches('.canon-split-footer, .canon-split-end'))
			.filter((el) => {
				const r = el.getBoundingClientRect();
				return r.bottom > f.top + 1 && r.top < f.bottom - 1 && r.right > f.left && r.left < f.right;
			})
			.map((el) => `${el.className.split(' ')[0]}@${Math.round(el.getBoundingClientRect().top)}`)
			.join(',');
	});
const runEnabled = () =>
	page.evaluate(() => document.querySelector('.media-job-run')?.disabled === false);

check(
	'the split fills the sheet',
	await page.evaluate(
		() =>
			document.querySelector('.dt-canon-tool').getBoundingClientRect().height ===
			document.querySelector('.video-compressor').getBoundingClientRect().height,
	),
);
check(
	'empty: the slot fills the picture and asks for a video, Compress is off',
	await page.evaluate(() => {
		const slot = document.querySelector('.vc-preview .vc-slot.media-slot--fills');
		const picture = document.querySelector('.vc-preview .canon-canvas-content');
		return (
			slot?.textContent.includes('Drop a video here') &&
			slot.getBoundingClientRect().height > picture.getBoundingClientRect().height * 0.8 &&
			!document.querySelector('.media-slot--row') &&
			document.querySelector('.media-job-run')?.disabled === true &&
			!document.querySelector('.vc-preview video')
		);
	}),
);
check(
	'empty: size mode, Discord, Auto, no resolution pick, H.264, keep audio at 128 kbps',
	(await cells('.vc-mode')).join('|') === 'Size*|Quality' &&
		(await cells('.vc-presets'))[0] === 'Discord 20 MB*' &&
		(await cells('.vc-plans')).join('|') === 'Auto*|Manual' &&
		!(await page.$('.vc-caps')) &&
		(await cells('.vc-codecs'))[0] === 'H.264*' &&
		(await cells('.vc-audio'))[0] === 'Keep*' &&
		(await cells('.vc-audio-rate')).includes('128 kbps*'),
	[await cells('.vc-presets'), await cells('.vc-plans')].join(' / '),
);
const shownTargets = await page.$$eval('.vc-presets [role="radio"]', (cs) =>
	cs.map((c) => [...c.querySelectorAll('.vc-target, .canon-button-title')].map((el) => el.innerText.replace(/\s+/g, ' ').trim()).join('')),
);
check(
	'the targets show each platform with its limit, then Custom',
	shownTargets.join('|') ===
		'Discord 20 MB|Nitro Basic 50 MB|Nitro 1 GB|Email 15 MB|WhatsApp 64 MB|GitHub 10 MB|Slack 1 GB|Telegram 2 GB|X 512 MB|Custom',
	shownTargets.join('|'),
);

const sourceBytes = await makeNoise();
await captureObjectUrl(page);
await dropClip(page, '.video-compressor');
await page.waitForFunction(() => document.querySelector('.media-job-run')?.disabled === false, { timeout: 20000 });
const detail = await page.$eval('.vc-source .canon-row-detail', (el) => el.textContent.trim());
check(
	'a drop loads: resolution, codec, duration and size',
	/^640 × 360 · vp8 · 00:00:0\d\.\d{3} · \d+\.\d+ MB$/.test(detail),
	`${detail} (${sourceBytes} B)`,
);
check('H.264 can encode here', !(await cells('.vc-codecs'))[0].includes('!'), (await cells('.vc-codecs')).join('|'));
check('the clip has audio: no overlay', !(await page.$('.vc-no-audio')));

const TARGET = 0.4;
await pick('.vc-presets', 'Custom');
await typeInto('.vc-custom', '0.3');
const plan = await tiles('.vc-plan');
check('Auto: the plan shows its size, a video bitrate and the audio', /^\d+ × \d+$/.test(plan[0]) && /kbps$/.test(plan[1]) && plan[2] === '128 kbps', plan.join(' | '));

// full-frame noise does not fit 0.3 MB at its own size: Auto steps the size down on its own
await page.evaluate(() => {
	window.__attempts = new Set();
	new MutationObserver(() => {
		const text = document.querySelector('.vc-attempt')?.textContent.trim();
		if (text) window.__attempts.add(text);
	}).observe(document.querySelector('.video-compressor'), { childList: true, subtree: true, characterData: true });
});
await page.click('.media-job-run');
await page.waitForSelector('.media-job-result', { timeout: 180000 });
// the result as the preview plays it: other object URLs (thumbnails) can land after it
const auto = await page.evaluate(async () => {
	const src = document.querySelector('.vc-preview video').src;
	const blob = await (await fetch(src)).blob();
	const video = document.createElement('video');
	video.muted = true;
	video.src = src;
	await new Promise((resolve) => (video.onloadedmetadata = video.onerror = resolve));
	return {
		size: blob.size,
		type: blob.type,
		height: video.videoHeight,
		attempts: [...window.__attempts],
		met: !!document.querySelector('.vc-met'),
		retry: !!document.querySelector('.vc-retry'),
	};
});
check(
	'Auto: the noisy clip ends under the target without a click, a playable MP4',
	auto.size <= 0.3e6 && auto.met && !auto.retry && auto.type.startsWith('video/mp4') && auto.height > 0,
	JSON.stringify(auto),
);
check(
	'Auto: a smaller size shows as the next attempt',
	auto.height < 360 && auto.attempts.length > 0 && auto.attempts.every((a) => /^Attempt [2-9]$/.test(a)),
	auto.attempts.join(', '),
);

await pick('.vc-plans', 'Manual');
check(
	'Manual: the resolution pick returns, caps at or above the source off',
	(await cells('.vc-caps')).join('|') === 'Original*|1080p!|720p!|480p!',
	(await cells('.vc-caps')).join('|'),
);
const field = () => page.$eval('.vc-bitrate input', (el) => el.value);
const planned = (await tiles('.vc-plan'))[1];
check('Manual: the bitrate starts at the planned one', `${await field()} kbps` === planned, `${await field()} vs ${planned}`);
await typeInto('.vc-bitrate', '300');
check('Manual: a typed bitrate changes the plan', (await tiles('.vc-plan'))[1] === '300 kbps', (await tiles('.vc-plan')).join(' | '));
// the custom field keeps one decimal: 0.4 is a real change
await typeInto('.vc-custom', '0.4');
const replanned = (await tiles('.vc-plan'))[1];
check(
	'Manual: a new target plans the bitrate again',
	replanned !== '300 kbps' && replanned !== planned && `${await field()} kbps` === replanned,
	`${replanned}, field ${await field()}`,
);
await typeInto('.vc-custom', '0.3');

await page.click('.media-job-run');
await page.waitForSelector('.media-job-result', { timeout: 60000 });
const first = await page.evaluate(() => window.__result.size);
check(
	'Manual: an overshoot says so and offers Retry',
	first > 0.3e6 && !!(await page.$('.vc-over')) && !!(await page.$('.vc-retry')) && !(await page.$('.vc-met')),
	`${first} B`,
);
await page.click('.vc-retry');
await page.waitForSelector('.media-job-progress', { timeout: 2000 });
await page.waitForSelector('.media-job-result', { timeout: 60000 });
const second = await page.evaluate(() => window.__result.size);
check(
	'Retry runs once more and is not offered again',
	!(await page.$('.vc-retry')) && !!(await page.$('.vc-over, .vc-met')),
	`${first} → ${second} B`,
);

await pick('.vc-plans', 'Auto');
const blocksBytes = await makeNoise({ share: 0.03, name: 'blocks.webm' });
await dropClip(page, '.video-compressor');
await page.waitForFunction(
	() =>
		document.querySelector('.vc-source .canon-row-title')?.textContent.trim() === 'blocks.webm' &&
		document.querySelector('.media-job-run')?.disabled === false,
	{ timeout: 20000 },
);
check('a new drop drops the result', !(await page.$('.media-job-result')));
await typeInto('.vc-custom', String(TARGET));

await page.evaluate(() => {
	window.__long = [];
	new PerformanceObserver((list) => window.__long.push(...list.getEntries().map((e) => e.duration))).observe({
		type: 'longtask',
	});
});
const t0 = Date.now();
await page.click('.media-job-run');
await page.waitForSelector('.media-job-progress', { timeout: 2000 });
const shown = Date.now() - t0;
await page.waitForSelector('.media-job-result', { timeout: 60000 });
const took = Date.now() - t0;
const longest = await page.evaluate(() => Math.max(0, ...window.__long));
console.log(`        timings: progress ${shown} ms, compress ${took} ms, longest main-thread task ${Math.round(longest)} ms`);
check('progress shows within 400 ms', shown < 400, `${shown} ms`);
check('no main-thread task over 400 ms while encoding', longest < 400, `${Math.round(longest)} ms`);

const out = await page.evaluate(async () => {
	const blob = window.__result;
	const head = new Uint8Array(await blob.slice(4, 8).arrayBuffer());
	const video = document.createElement('video');
	video.muted = true;
	video.src = URL.createObjectURL(blob);
	const playable = await new Promise((resolve) => {
		video.oncanplay = () => resolve(true);
		video.onerror = () => resolve(false);
		setTimeout(() => resolve(false), 10000);
	});
	return {
		size: blob.size,
		type: blob.type,
		box: String.fromCharCode(...head),
		playable,
		width: video.videoWidth,
		duration: video.duration,
	};
});
check(
	'the output is a playable MP4 under the target',
	out.box === 'ftyp' && out.type.startsWith('video/mp4') && out.playable && out.width === 640 && out.duration > 2 && out.size < TARGET * 1e6 && blocksBytes > TARGET * 1e6,
	`${blocksBytes} B → ${JSON.stringify(out)}`,
);
const result = await page.evaluate(() => ({
	name: document.querySelector('.media-job-result .canon-row-title')?.textContent.trim(),
	met: !!document.querySelector('.vc-met'),
	over: !!document.querySelector('.vc-over'),
}));
check('the result is named and meets the target', result.name === 'blocks-compressed.mp4' && result.met && !result.over, JSON.stringify(result));
const compare = await tiles('.vc-compare');
check('original, compressed and saved', compare.length === 3 && /%$/.test(compare[2]), compare.join(' | '));
check('wide: the transport covers no block, with a result showing', (await covered()) === '', await covered());
check(
	'the preview plays the result',
	await page.evaluate(() => {
		const video = document.querySelector('.vc-preview video');
		return video.src.startsWith('blob:') && !video.controls;
	}),
);
await page.click('.media-play');
await sleep(400);
check('Play runs the transport', await page.evaluate(() => document.querySelector('.media-play').textContent.trim() === 'Pause'));
await page.click('.media-stop');

// a target far above the source: the plan caps at the source rate, the download is never bigger
await pick('.vc-presets', 'Nitro 1 GB');
await sleep(200);
const capped = await page.$$eval('.vc-plan .canon-tiles-label', (ls) => ls.map((l) => l.textContent.trim()));
check('a target above the source caps the plan', capped.includes('Video (capped)'), capped.join(' | '));
await page.evaluate(() => (window.__result = null));
await page.click('.media-job-run');
await page.waitForSelector('.media-job-result', { timeout: 60000 });
const roomy = await page.evaluate(() => ({
	size: window.__result?.size ?? null,
	kept: !!document.querySelector('.vc-kept'),
	name: document.querySelector('.media-job-result .canon-row-title')?.textContent.trim(),
}));
check(
	'output is no bigger than the source, or the original is kept',
	roomy.kept ? roomy.name === 'blocks.webm' && roomy.size === null : roomy.size !== null && roomy.size <= blocksBytes,
	`${blocksBytes} B source → ${JSON.stringify(roomy)}`,
);

await pick('.vc-mode', 'Quality');
check('a new setting drops the result', !(await page.$('.media-job-result')));
await pick('.vc-quality', 'High');
await page.click('.media-job-run');
await page.waitForSelector('.media-job-cancel', { timeout: 2000 });
await page.waitForFunction(() => /\d+%/.test(document.querySelector('.media-job-percent')?.textContent ?? ''), { timeout: 10000 });
await page.click('.media-job-cancel');
await sleep(1500);
check(
	'Cancel stops the job: no result, no failure, Compress back on',
	(await runEnabled()) &&
		!(await page.$('.media-job-result')) &&
		!(await page.$('.media-job-progress')) &&
		!(await page.$('.video-compressor .canon-status[data-tone="warn"]')),
);

await pick('.vc-audio', 'Drop');
check('Drop turns the audio bitrate off', (await cells('.vc-audio-rate')).every((c) => c.includes('!')) || (await page.$eval('.vc-audio-rate', (el) => !!el.querySelector('[disabled]'))));

await page.evaluate(() => {
	const data = new DataTransfer();
	data.items.add(new File([window.__clip], 'pasted.webm', { type: 'video/webm' }));
	document
		.querySelector('.video-compressor .canon-split-sidebar')
		.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
});
await page.waitForFunction(() => document.querySelector('.vc-source .canon-row-title')?.textContent.trim() === 'pasted.webm', {
	timeout: 10000,
});
check('a paste anywhere loads the video', true);

await makeNoise({ ms: 1000, name: 'silent.webm', audio: false });
await dropClip(page, '.video-compressor');
await page.waitForFunction(
	() =>
		document.querySelector('.vc-source .canon-row-title')?.textContent.trim() === 'silent.webm' &&
		document.querySelector('.media-job-run')?.disabled === false,
	{ timeout: 20000 },
);
const silent = await page.evaluate(() => {
	const box = document.querySelector('.vc-audio-box');
	const note = box.querySelector('.vc-no-audio');
	const b = box.getBoundingClientRect();
	const range = document.createRange();
	if (note) range.selectNodeContents(note);
	const n = note && range.getBoundingClientRect();
	return {
		text: note?.textContent.trim(),
		centred: !!n && Math.abs(n.left + n.width / 2 - (b.left + b.width / 2)) < 2 && Math.abs(n.top + n.height / 2 - (b.top + b.height / 2)) < 2,
		disabled: [...box.querySelectorAll('[role="radio"]')].every((c) => c.disabled),
		faded: [...box.querySelectorAll('.canon-segmented')].every((s) => Number(getComputedStyle(s).opacity) < 0.5),
		plan: [...document.querySelectorAll('.vc-plan .canon-tiles-value')].map((v) => v.textContent.trim())[2],
	};
});
check(
	'no audio: the audio buttons are faded and off, the note centred over them, the plan has none',
	silent.text === 'No audio detected' && silent.centred && silent.disabled && silent.faded && silent.plan === 'None',
	JSON.stringify(silent),
);

await page.evaluate(() =>
	[...document.querySelectorAll('.vc-source button')].find((b) => b.textContent.trim() === 'Clear').click(),
);
await sleep(200);
check(
	'Clear returns to the slot',
	await page.evaluate(() => !!document.querySelector('.vc-slot') && document.querySelector('.media-job-run').disabled),
);

await page.setViewport({ width: 390, height: 844 });
await visit(page, '/tools/video-compressor');
check(
	'phone: nothing scrolls sideways',
	await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
);
await page.evaluate(() => {
	const body = document.querySelector('.video-compressor .canon-split-body');
	body.scrollTop = body.scrollHeight;
});
await sleep(300);
check('phone: scrolled to the end, the transport covers no block', (await covered()) === '', await covered());

await finish(browser);
