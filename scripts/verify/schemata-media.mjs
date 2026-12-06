// BASE_URL=http://localhost:<port> node scripts/verify/schemata-media.mjs

// needs ffmpeg and gif2webp on PATH: they write the fixtures

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE, check, finish, launch } from './harness.mjs';

const two = join(mkdtempSync(join(tmpdir(), 'sch-media-')), 'two.mkv');
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=1:s=160x90', '-f', 'lavfi', '-i', 'sine=d=1', '-f', 'lavfi', '-i', 'sine=d=1:f=880', '-map', '0', '-map', '1', '-map', '2', '-c:v', 'libx264', '-c:a', 'aac', two]);
const long = join(mkdtempSync(join(tmpdir(), 'sch-media-')), 'long.mp4');
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=40:s=1280x720:r=30', '-f', 'lavfi', '-i', 'sine=d=40', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '40', '-c:a', 'aac', '-shortest', long]);

const { browser, page } = await launch();
await page.goto(`${BASE}/schemata`, { waitUntil: 'domcontentloaded' });

const out = await page.evaluate(async (twoBase64) => {
	const { conversionsForFile, initialValues, detailsFor } = await import('/app/lib/schemata/convert.ts');
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const { routesFor, viaOf } = await import('/app/lib/schemata/routes.ts');

	const rate = 48000;
	const view = new DataView(new ArrayBuffer(44 + rate * 4));
	const tag = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
	tag(0, 'RIFF');
	view.setUint32(4, 36 + rate * 4, true);
	tag(8, 'WAVEfmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 2, true);
	view.setUint32(24, rate, true);
	view.setUint32(28, rate * 4, true);
	view.setUint16(32, 4, true);
	view.setUint16(34, 16, true);
	tag(36, 'data');
	view.setUint32(40, rate * 4, true);
	for (let i = 0; i < rate; i++) {
		const v = Math.sin((i / rate) * 2 * Math.PI * 440) * 12000;
		view.setInt16(44 + i * 4, v, true);
		view.setInt16(46 + i * 4, v, true);
	}
	const wav = new File([view], 'tone.wav');

	// -21 dBFS, tester's sample
	const quiet = new DataView(view.buffer.slice(0));
	for (let i = 0; i < rate; i++) {
		const v = Math.sin((i / rate) * 2 * Math.PI * 440) * 32767 * 10 ** (-21 / 20);
		quiet.setInt16(44 + i * 4, v, true);
		quiet.setInt16(46 + i * 4, v, true);
	}
	const soft = new File([quiet], 'soft.wav');

	// a two-second clip with an audio track
	const canvas = document.createElement('canvas');
	canvas.width = 320;
	canvas.height = 180;
	const ctx = canvas.getContext('2d');
	const audio = new AudioContext();
	const oscillator = audio.createOscillator();
	const sound = audio.createMediaStreamDestination();
	oscillator.connect(sound);
	oscillator.start();
	const stream = new MediaStream([...canvas.captureStream(30).getTracks(), ...sound.stream.getTracks()]);
	const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
	const parts = [];
	recorder.ondataavailable = (e) => parts.push(e.data);
	const stopped = new Promise((resolve) => (recorder.onstop = resolve));
	recorder.start();
	const until = performance.now() + 2000;
	while (performance.now() < until) {
		ctx.fillStyle = `hsl(${performance.now() % 360} 60% 50%)`;
		ctx.fillRect(0, 0, 320, 180);
		await new Promise((resolve) => setTimeout(resolve, 33));
	}
	recorder.stop();
	await stopped;
	const clip = new File(parts, 'clip.webm');

	const silentParts = [];
	const silentRecorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm;codecs=vp8' });
	silentRecorder.ondataavailable = (e) => silentParts.push(e.data);
	const silentStopped = new Promise((resolve) => (silentRecorder.onstop = resolve));
	silentRecorder.start();
	const silentUntil = performance.now() + 1000;
	while (performance.now() < silentUntil) {
		ctx.fillStyle = `hsl(${performance.now() % 360} 60% 50%)`;
		ctx.fillRect(0, 0, 320, 180);
		await new Promise((resolve) => setTimeout(resolve, 33));
	}
	silentRecorder.stop();
	await silentStopped;
	const silent = new File(silentParts, 'silent.webm');
	const cut = new File([clip.slice(0, 2048)], 'cut.webm');
	const two = new File([Uint8Array.from(atob(twoBase64), (c) => c.charCodeAt(0))], 'two.mkv');

	const offered = {};
	const timings = {};
	const exts = {};
	const details = {};
	for (const file of [wav, clip, silent, cut, two]) {
		const started = performance.now();
		const identity = await identify(file);
		const list = await conversionsForFile(file, identity);
		offered[file.name] = list.map((c) => c.id);
		timings[file.name] = performance.now() - started;
		exts[file.name] = list.map((c) => c.ext);
		details[file.name] = await detailsFor(file, identity);
	}

	const results = { offered, timings, exts, details };
	const go = async (file, id, values = {}) => {
		const key = `${file.name}>${id}${Object.keys(values).length ? JSON.stringify(values) : ''}`;
		try {
			const identity = await identify(file);
			const conversion = (await conversionsForFile(file, identity)).find((c) => c.id === id);
			if (!conversion) throw new Error(`not offered for ${identity.mime}`);
			let last = 0;
			const blob = await conversion.run(file, identity, { ...initialValues(conversion.settings), ...values }, (f) => (last = f), new AbortController().signal);
			((t) => { t.n++; if (conversion.output && blob.type.split(';')[0].toLowerCase() !== conversion.output.mime) t.wrong.push(`${conversion.id}: ${blob.type}`); })((window.__types ??= { n: 0, wrong: [] }));
			const bytes = new Uint8Array(await blob.arrayBuffer());
			const info = { type: blob.type, size: bytes.length, head: [...bytes.subarray(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join(''), last };
			if (blob.type.startsWith('image/')) {
				const bitmap = await createImageBitmap(blob);
				info.dims = `${bitmap.width}x${bitmap.height}`;
				const pixels = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
				pixels.drawImage(bitmap, 0, 0);
				const data = pixels.getImageData(0, 0, bitmap.width, bitmap.height).data;
				info.brightest = data.reduce((m, v, i) => (i % 4 === 0 && v > m ? v : m), 0);
			}
			// streaminfo bits per sample
			if (id === 'flac') info.bits = (((bytes[20] & 1) << 4) | (bytes[21] >> 4)) + 1;
			if (blob.type.startsWith('audio/')) {
				const decoded = await new AudioContext().decodeAudioData(bytes.buffer.slice(0));
				info.channels = decoded.numberOfChannels;
				info.seconds = decoded.duration;
			}
			if (id === 'gif') info.frames = bytes.reduce((n, b, i) => n + (b === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04 ? 1 : 0), 0);
			if (id === 'frames') info.entries = bytes.reduce((n, b, i) => n + (b === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 1 && bytes[i + 3] === 2 ? 1 : 0), 0);
			if (id === 'frames') {
				const view = new DataView(bytes.buffer);
				info.names = [];
				for (let at = 0; view.getUint32(at, true) === 0x04034b50; ) {
					const name = view.getUint16(at + 26, true);
					info.names.push(new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + name)));
					at += 30 + name + view.getUint16(at + 28, true) + view.getUint32(at + 18, true);
				}
			}
			if (id === 'm4a') {
				const m4a = new File([blob], 'tone.m4a');
				const identity = await identify(m4a);
				const routes = routesFor(identity, await conversionsForFile(m4a, identity));
				info.mime = identity.mime;
				info.routes = routes.map((r) => `${r.label} via ${viaOf(r).join()}`);
				info.ends = routes.map((r) => r.output.mime);
			}
			if (blob.type.startsWith('video/')) {
				const video = document.createElement('video');
				video.src = URL.createObjectURL(blob);
				await new Promise((resolve, reject) => {
					video.onloadedmetadata = resolve;
					video.onerror = () => reject(new Error('unplayable'));
				});
				info.dims = `${video.videoWidth}x${video.videoHeight}`;
			}
			results[key] = info;
		} catch (error) {
			results[key] = { error: String(error) };
		}
	};
	for (const id of ['mp3', 'm4a', 'ogg', 'flac', 'waveform', 'spectrogram']) await go(wav, id);
	await go(wav, 'mp3', { channels: 1 });
	for (const id of ['m4a', 'wav', 'mp4', 'mov', 'mkv', 'gif', 'frames', 'sheet']) await go(clip, id);
	await go(soft, 'spectrogram', { axes: false });
	// hevc 1, copy 2/4
	await go(clip, 'mp4', { codec: 1 });
	await go(clip, 'mov', { codec: 1 });
	await go(clip, 'mov', { codec: 2 });
	await go(clip, 'mp4', { codec: 2 });
	await go(clip, 'mkv', { codec: 4 });
	await go(clip, 'flac');
	await go(two, 'wav');
	await go(two, 'mp3');
	return results;
}, readFileSync(two).toString('base64'));

const ok = (key, test, detail) => {
	const r = out[key];
	check(key, !!r && !r.error && test(r), JSON.stringify(r) + (detail ?? ''));
};
const about = (seconds, want) => Math.abs(seconds - want) < 0.3;
ok('tone.wav>mp3', (r) => /^(494433|ff[ef])/.test(r.head) && r.channels === 2 && about(r.seconds, 1));
ok('tone.wav>mp3{"channels":1}', (r) => r.channels === 1);
ok('tone.wav>m4a', (r) => r.head.slice(8, 16) === '66747970' && about(r.seconds, 1));
ok('tone.wav>ogg', (r) => r.head.startsWith('4f676753') && about(r.seconds, 1));
ok('tone.wav>flac', (r) => r.head.startsWith('664c6143') && about(r.seconds, 1));
ok('tone.wav>waveform', (r) => r.dims === '1024x256');
ok('tone.wav>spectrogram', (r) => r.dims === '1024x512');
ok('clip.webm>m4a', (r) => r.head.slice(8, 16) === '66747970' && r.seconds > 1.5);
ok('clip.webm>wav', (r) => r.head.startsWith('52494646') && r.seconds > 1.5);
ok('clip.webm>mp4', (r) => r.dims === '320x180' && r.type.includes('mp4a'));
ok('clip.webm>mov', (r) => r.head.slice(8, 24) === '6674797071742020' && r.dims === '320x180');
ok('clip.webm>mkv', (r) => r.head.startsWith('1a45dfa3'));
ok('clip.webm>gif', (r) => r.head.startsWith('474946383961') && r.dims === '480x270' && r.frames >= 15 && r.frames <= 22 && r.last === 1);
ok('clip.webm>frames', (r) => r.head.startsWith('504b') && r.entries === 12);
ok('clip.webm>sheet', (r) => r.dims === '1280x540');
check('video frames are numbered to the width of the count', out['clip.webm>frames']?.names?.join() === Array.from({ length: 12 }, (_, i) => `frame-${String(i + 1).padStart(2, '0')}.png`).join(), out['clip.webm>frames']?.names?.join());
for (const container of ['mp4', 'mov'])
	ok(`clip.webm>${container}{"codec":1}`, (r) => /hvc1\./.test(r.type) && !/hev1/.test(r.type), ' (HEVC named by its hvc1 sample entry)');
check('copy into MOV refuses VP8 and Opus', out['clip.webm>mov{"codec":2}']?.error === 'Error: mov excludes vp8', JSON.stringify(out['clip.webm>mov{"codec":2}']));
check('copy into MP4 refuses VP8 and Opus', out['clip.webm>mp4{"codec":2}']?.error === 'Error: mp4 excludes vp8', JSON.stringify(out['clip.webm>mp4{"codec":2}']));
ok('clip.webm>mkv{"codec":4}', (r) => /vp8/.test(r.type) && /opus/.test(r.type), ' (copy re-encodes nothing)');
check('a written M4A identifies as audio', out['tone.wav>m4a']?.mime === 'audio/mp4', out['tone.wav>m4a']?.mime);
check('an M4A has no route back to its own format', ((r) => !!r && !r.ends.includes(r.mime))(out['tone.wav>m4a']), `${out['tone.wav>m4a']?.mime}: ${out['tone.wav>m4a']?.routes?.join('; ')}`);
check('no two conversions of a WAV write the same name', new Set(out.exts['tone.wav']).size === out.exts['tone.wav'].length && out.exts['tone.wav'].includes('spectrogram.png') && out.exts['tone.wav'].includes('waveform.png'), out.exts['tone.wav'].join(' '));
check('details: a WAV has its length, codec, rate and channels', out.details['tone.wav'].join() === '0:01,PCM,48 kHz,stereo', out.details['tone.wav'].join());
check('details: a WebM clip has its size and codecs', ['320 x 180', 'VP8', 'Opus'].every((d) => out.details['clip.webm'].includes(d)), out.details['clip.webm'].join());
check('details: a two-track MKV has its length', out.details['two.mkv'].includes('0:01'), out.details['two.mkv'].join());
ok('soft.wav>spectrogram{"axes":false}', (r) => r.brightest > 240, ' (a -21 dB tone is bright)');
ok('clip.webm>flac', (r) => r.bits === 16, ' (lossy source, 16-bit)');
ok('two.mkv>wav', (r) => r.channels >= 1 && about(r.seconds, 1));
ok('two.mkv>mp3', (r) => about(r.seconds, 1));
const AUDIO = ['mp3', 'm4a', 'ogg', 'flac', 'wav'];
const VIDEO = ['mp4', 'mov', 'webm', 'mkv', 'gif', 'frames', 'sheet'];
check('a clip without audio is not offered audio', !out.offered['silent.webm'].some((id) => AUDIO.includes(id)) && out.offered['silent.webm'].includes('mp4'), out.offered['silent.webm'].join(' '));
check('a truncated clip is offered no media target', !out.offered['cut.webm'].some((id) => [...AUDIO, ...VIDEO].includes(id)), out.offered['cut.webm'].join(' '));
check('a clip with audio is offered audio', AUDIO.filter((id) => id !== 'ogg').every((id) => out.offered['clip.webm'].includes(id)));
const slowest = Math.max(...Object.values(out.timings));
check('every media check finishes in 400 ms', slowest < 400, `${Math.round(slowest)} ms`);

const stops = await page.evaluate(async (longBase64) => {
	const { CONVERSIONS, initialValues } = await import('/app/lib/schemata/convert.ts');
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const video = await import('/app/lib/schemata/video.ts');
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const long = new File([Uint8Array.from(atob(longBase64), (c) => c.charCodeAt(0))], 'long.mp4');
	const longId = await identify(long);
	// late: progress after settle
	const abortAfter = async (start, delay) => {
		const controller = new AbortController();
		let settled = false;
		let late = 0;
		let last = 0;
		const work = start(controller.signal, (f) => {
			last = f;
			if (settled) late++;
		});
		if (delay === 'progress') while (!last) await sleep(1);
		else await sleep(delay);
		const at = performance.now();
		controller.abort();
		let name = 'resolved';
		try {
			await work;
		} catch (error) {
			name = error.name;
		}
		const ms = Math.round(performance.now() - at);
		settled = true;
		await sleep(1500);
		return { name, ms, late, last: Math.round(last * 100) / 100 };
	};
	const wrapped = (id, file, identity, values = {}) => (signal, progress) => {
		const c = CONVERSIONS.find((c) => c.id === id && c.accepts(identity));
		return c.run(file, identity, { ...initialValues(c.settings), ...values }, progress, signal);
	};
	const timed = async (start) => {
		const at = performance.now();
		const blob = await start(new AbortController().signal, () => {});
		return { size: blob.size, ms: Math.round(performance.now() - at) };
	};
	const out = {};
	out.mp4 = await abortAfter((signal, progress) => video.convertVideo(long, 'mp4', ['avc'], { quality: 0.6 }, progress, signal), 1500);
	out.mp4After = await timed((signal) => video.convertAudio(long, 'wav', 0.5, false, () => {}, signal));
	out.mp3 = await abortAfter((signal, progress) => video.convertAudio(long, 'mp3', 0.5, false, progress, signal), 50);
	out.webm = await abortAfter(wrapped('webm', long, longId), 300);
	out.generator = await abortAfter(wrapped('frames', long, longId, { count: 240 }), 500);
	out.gif = await abortAfter(wrapped('gif', long, longId, { fps: 3 }), 1000);
	out.sheet = await abortAfter(wrapped('sheet', long, longId, { count: 240 }), 150);
	const rate = 48000;
	const seconds = 60;
	const view = new DataView(new ArrayBuffer(44 + rate * seconds * 4));
	const tag = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
	tag(0, 'RIFF');
	view.setUint32(4, 36 + rate * seconds * 4, true);
	tag(8, 'WAVEfmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 2, true);
	view.setUint32(24, rate, true);
	view.setUint32(28, rate * 4, true);
	view.setUint16(32, 4, true);
	view.setUint16(34, 16, true);
	tag(36, 'data');
	view.setUint32(40, rate * seconds * 4, true);
	for (let i = 0; i < rate * seconds; i++) view.setInt16(44 + i * 4, Math.sin(i / 10) * 9000, true);
	const wav = new File([view], 'long.wav');
	const wavId = await identify(wav);
	const spectrum = wrapped('spectrogram', wav, wavId, { width: 4096, height: 2048 });
	out.spectrogram = await abortAfter(spectrum, 'progress');
	const small = wrapped('spectrogram', wav, wavId, { width: 256, height: 128 });
	out.spectrogramBefore = await timed(small);
	out.spectrogramAbortThen = await (async () => {
		const controller = new AbortController();
		let started = false;
		const work = spectrum(controller.signal, () => (started = true));
		while (!started) await sleep(1);
		controller.abort();
		await work.catch(() => {});
		// leftover loop shares thread
		return timed(small);
	})();
	out.last = await timed(wrapped('wav', long, longId));
	return out;
}, readFileSync(long).toString('base64'));
console.log(JSON.stringify(stops));
const stopped = (key, limit = 300) => {
	const r = stops[key];
	check(`cancel ${key}: AbortError within ${limit} ms`, r.name === 'AbortError' && r.ms < limit, JSON.stringify(r));
};
stopped('mp4');
check('cancel mp4: aborted mid-encode, no encoder progress after the settle', stops.mp4.last < 1 && stops.mp4.late === 0, JSON.stringify(stops.mp4));
check('cancel mp4: a conversion right after succeeds', stops.mp4After.size > 0, JSON.stringify(stops.mp4After));
stopped('mp3');
check('cancel mp3: no encoder progress after the settle', stops.mp3.late === 0, JSON.stringify(stops.mp3));
stopped('webm');
stopped('generator');
check('cancel frame generator: no frame after the settle', stops.generator.late === 0 && stops.generator.last < 1, JSON.stringify(stops.generator));
stopped('gif');
stopped('sheet');
check('cancel sheet: aborted between frames', stops.sheet.last < 1, JSON.stringify(stops.sheet));
stopped('spectrogram');
check('cancel spectrogram: the loop stops (next run not slowed)', stops.spectrogramAbortThen.ms < stops.spectrogramBefore.ms * 2 + 200, JSON.stringify([stops.spectrogramBefore, stops.spectrogramAbortThen]));
check('cancel: a conversion after the aborts succeeds', stops.last.size > 0, JSON.stringify(stops.last));

const MIB = 1 << 20;
const sizing = await page.evaluate(async (longBase64, MIB) => {
	const { CONVERSIONS, initialValues, isOff } = await import('/app/lib/schemata/convert.ts');
	const video = await import('/app/lib/schemata/video.ts');
	const long = new File([Uint8Array.from(atob(longBase64), (c) => c.charCodeAt(0))], 'long.mp4');
	const run = async (codecs, options) => {
		try {
			const blob = await video.convertVideo(long, 'mp4', codecs, options, () => {}, new AbortController().signal);
			const tracks = await video.tracksOf(blob);
			return { size: blob.size, dims: `${tracks.width}x${tracks.height}` };
		} catch (error) {
			return { error: error.message };
		}
	};
	const mp4 = CONVERSIONS.find((c) => c.id === 'mp4');
	const values = initialValues(mp4.settings);
	const limit = mp4.settings.find((s) => s.id === 'limit');
	const quality = mp4.settings.find((s) => s.id === 'quality');
	return {
		input: long.size,
		small: await run(['avc'], { quality: 0.6, shortSide: 480 }),
		taller: await run(['avc'], { quality: 0.6, shortSide: 1080 }),
		same: await run(['avc'], { quality: 0.6 }),
		fit: await run(['avc'], { quality: 0.6, bytes: 1.5 * MIB }),
		tiny: await run(['avc'], { quality: 0.6, bytes: MIB / 100 }),
		copy: await run('copy', { quality: 0.6, shortSide: 480 }),
		limitOff: isOff(limit, values),
		limitOn: isOff(limit, { ...values, fit: true }),
		qualityOn: isOff(quality, { ...values, fit: true }),
		resolutions: mp4.settings.find((s) => s.id === 'resolution').items,
		bound: (await mp4.bounds(long, null)).resolution.max,
	};
}, readFileSync(long).toString('base64'), MIB);
console.log(JSON.stringify(sizing));
check('resolution: the short side scales to 480, the long side follows', sizing.small.dims === '854x480', JSON.stringify(sizing.small));
check('resolution: a cap above the short side keeps the size', sizing.taller.dims === '1280x720', JSON.stringify(sizing.taller));
check('a same-codec re-encode is never larger than the input', sizing.same.size <= sizing.input, `${JSON.stringify(sizing.same)} in ${sizing.input}`);
check('fit: lands between 85 and 100 % of the limit', sizing.fit.size <= 1.5 * MIB && sizing.fit.size >= 1.5 * MIB * 0.85, JSON.stringify(sizing.fit));
check('fit: an unreachable limit fails', sizing.tiny.error === 'target too small', JSON.stringify(sizing.tiny));
check('copy refuses a resize', sizing.copy.error === 'copy keeps size', JSON.stringify(sizing.copy));
check('onWhen: the size limit is off until fit is on, quality off once it is', sizing.limitOff && !sizing.limitOn && sizing.qualityOn);
check('resolution: sizes at or above a 720-line source are past its bound', sizing.resolutions[sizing.bound] === '480p', `${sizing.bound} ${sizing.resolutions.join()}`);

const dir = mkdtempSync(join(tmpdir(), 'sch-media-'));
const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
const at = (name) => join(dir, name);
ff('-f', 'lavfi', '-i', 'color=red:s=64x48', '-frames:v', '1', at('cover.png'));
const tagged = (name, codec) => ff('-f', 'lavfi', '-i', 'sine=d=1', '-i', at('cover.png'), '-map', '0', '-map', '1', '-c:a', codec, '-c:v', 'png', '-disposition:v', 'attached_pic', at(name));
tagged('tagged.mp3', 'libmp3lame');
tagged('tagged.flac', 'flac');
tagged('tagged.m4a', 'aac');
ff('-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'aac', '-brand', 'isom', '-movflags', '+faststart', at('tone.mp4'));
// 10 frames, 0.2 s
const animated = (name, ...args) => ff('-f', 'lavfi', '-i', 'testsrc=d=2:s=96x64:r=5', ...args, at(name));
animated('anim.gif');
// ffmpeg often lacks libwebp
execFileSync('gif2webp', ['-quiet', at('anim.gif'), '-o', at('anim.webp')]);
animated('anim.apng', '-plays', '0', '-f', 'apng');
ff('-f', 'lavfi', '-i', 'testsrc=s=96x64', '-frames:v', '1', at('still.gif'));
ff('-f', 'lavfi', '-i', 'testsrc=d=20:s=320x240:r=25', at('long.gif'));
const fixtures = Object.fromEntries(['tagged.mp3', 'tagged.flac', 'tagged.m4a', 'tone.mp4', 'anim.gif', 'anim.webp', 'anim.apng', 'still.gif', 'long.gif'].map((name) => [name, readFileSync(at(name)).toString('base64')]));
fixtures['plain.mp3'] = readFileSync(join(process.env.HOME, 'Downloads/schemata-samples/audio.mp3')).toString('base64');
// id3v2.3 cover tagged svg
const apic = (mime, data) => {
	const frame = Buffer.concat([Buffer.from([0]), Buffer.from(`${mime}\0`, 'latin1'), Buffer.from([3, 0]), data]);
	const head = Buffer.alloc(10);
	head.write('APIC', 0, 'latin1');
	head.writeUInt32BE(frame.length, 4);
	const size = 10 + frame.length;
	return Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127]), head, frame]);
};
ff('-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'libmp3lame', '-id3v2_version', '0', '-write_xing', '0', at('bare.mp3'));
const bare = readFileSync(at('bare.mp3'));
fixtures['svgcover.mp3'] = Buffer.concat([apic('image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>')), bare]).toString('base64');
fixtures['liedcover.mp3'] = Buffer.concat([apic('image/svg+xml', readFileSync(at('cover.png'))), bare]).toString('base64');

const more = await page.evaluate(async (fixtures) => {
	const { conversionsForFile, initialValues } = await import('/app/lib/schemata/convert.ts');
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const files = Object.fromEntries(Object.entries(fixtures).map(([name, b64]) => [name, new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name)]));
	const offered = {};
	const timings = {};
	for (const file of Object.values(files)) {
		const started = performance.now();
		offered[file.name] = (await conversionsForFile(file, await identify(file))).map((c) => c.id);
		timings[file.name] = performance.now() - started;
	}
	const results = { offered, timings };
	const run = async (file, id, values = {}) => {
		const identity = await identify(file);
		const conversion = (await conversionsForFile(file, identity)).find((c) => c.id === id);
		if (!conversion) throw new Error(`${id} not offered for ${identity.mime}`);
		const started = performance.now();
		const blob = await conversion.run(file, identity, { ...initialValues(conversion.settings), ...values }, () => {}, new AbortController().signal);
		const ms = Math.round(performance.now() - started);
		window.__types.n++;
		if (conversion.output && blob.type.split(';')[0].toLowerCase() !== conversion.output.mime) window.__types.wrong.push(`${id}: ${blob.type}`);
		return { blob, ms };
	};
	const picture = async (blob) => {
		const bitmap = await createImageBitmap(blob);
		const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
		ctx.drawImage(bitmap, 0, 0);
		return { width: bitmap.width, height: bitmap.height, at: (x, y) => [...ctx.getImageData(x, y, 1, 1).data] };
	};
	const strongest = async (blob) => {
		const audio = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
		const { fftMagnitudes } = await import('/app/lib/audio.ts');
		const n = 16384;
		const data = audio.getChannelData(0);
		const from = Math.max(0, Math.floor(data.length / 2 - n / 2));
		const m = fftMagnitudes(Float32Array.from({ length: n }, (_, i) => (data[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))));
		let best = 1;
		for (let k = 1; k < n / 2; k++) if (m[k] > m[best]) best = k;
		return { hz: (best * audio.sampleRate) / n, seconds: audio.duration };
	};
	const attempt = async (key, work) => {
		try {
			results[key] = await work();
		} catch (error) {
			results[key] = { error: String(error) };
		}
	};
	for (const name of ['tagged.mp3', 'tagged.flac', 'tagged.m4a', 'liedcover.mp3'])
		await attempt(`${name}>cover`, async () => {
			const { blob, ms } = await run(files[name], 'cover');
			const { width, height, at } = await picture(blob);
			return { type: blob.type, name: blob.name, dims: `${width}x${height}`, centre: at(32, 24), ms };
		});
	await attempt('tagged.mp3>waveform-svg', async () => {
		const { blob, ms } = await run(files['tagged.mp3'], 'waveform-svg', { width: 512, height: 128 });
		// createImageBitmap rejects svg blobs
		const img = new Image();
		img.src = URL.createObjectURL(blob);
		await img.decode();
		const { width, height, at } = await picture(await createImageBitmap(img));
		return { type: blob.type, dims: `${width}x${height}`, middle: at(256, 64), corner: at(0, 0), ms };
	});
	for (const name of ['anim.gif', 'anim.webp', 'anim.apng'])
		for (const id of ['mp4', 'webm'])
			await attempt(`${name}>${id}`, async () => {
				const { blob, ms } = await run(files[name], id);
				const { Input, BlobSource, ALL_FORMATS, EncodedPacketSink } = await import(/from "([^"]*mediabunny[^"]*)"/.exec(await (await fetch('/app/lib/schemata/video.ts')).text())[1]);
				const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
				const track = await input.getPrimaryVideoTrack();
				const seconds = await input.computeDuration();
				let packets = 0;
				for await (const _ of new EncodedPacketSink(track).packets()) packets++;
				input.dispose();
				return { type: blob.type, seconds, packets, dims: `${track.displayWidth}x${track.displayHeight}`, ms };
			});
	await attempt('tone round trip', async () => {
		const rate = 48000;
		const samples = Float32Array.from({ length: rate * 2 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate) * 0.5);
		const { encodeWav } = await import('/app/lib/audio.ts');
		const tone = new File([encodeWav([samples], rate)], 'tone.wav', { type: 'audio/wav' });
		const image = (await run(tone, 'spectrogram', { axes: false })).blob;
		const png = new File([image], 'tone.png', { type: 'image/png' });
		const out = await Promise.all([run(png, 'sound', { seconds: 2 }), run(png, 'sound', { seconds: 2, scale: 0 })]);
		const linear = new File([(await run(tone, 'spectrogram', { axes: false, scale: 0 })).blob], 'linear.png', { type: 'image/png' });
		const back = await run(linear, 'sound', { seconds: 2, scale: 0 });
		return { log: { ...(await strongest(out[0].blob)), ms: out[0].ms }, linear: { ...(await strongest(back.blob)), ms: back.ms } };
	});
	const big = new Uint8Array(60e6);
	for (let i = 0; i < 30e6; i += 65536) crypto.getRandomValues(big.subarray(i, Math.min(30e6, i + 65536)));
	const blob60 = new File([big], 'big.bin');
	await attempt('big>entropy', async () => {
		const { blob, ms } = await run(blob60, 'entropy');
		const { width, height, at } = await picture(blob);
		return { dims: `${width}x${height}`, top: at(0, 0), bottom: at(0, height - 1), ms };
	});
	await attempt('big>histogram', async () => {
		const { blob, ms } = await run(blob60, 'histogram', { scale: 1 });
		const { width, height, at } = await picture(blob);
		// byte 0 tallest bar
		return { dims: `${width}x${height}`, zeroTop: at(0, 0), oneTop: at(2, 0), oneBase: at(2, height - 1), ms };
	});
	await attempt('big>greyscale', async () => {
		const { blob, ms } = await run(blob60, 'greyscale');
		const { width, height, at } = await picture(blob);
		return { dims: `${width}x${height}`, last: at(width - 1, height - 1), ms };
	});
	await attempt('small>greyscale', async () => {
		const { blob } = await run(new File([Uint8Array.from({ length: 600 }, (_, i) => i % 256)], 'ramp.bin'), 'greyscale', { width: 16 });
		const { width, height, at } = await picture(blob);
		return { dims: `${width}x${height}`, second: at(1, 0), next: at(0, 1) };
	});
	await attempt('small>entropy', async () => {
		const { blob } = await run(new File([crypto.getRandomValues(new Uint8Array(65536)), new Uint8Array(142 * 1024 - 65536)], 'small.bin'), 'entropy');
		const { width, height } = await picture(blob);
		return { dims: `${width}x${height}` };
	});
	await attempt('big>pcm', async () => {
		const { blob, ms } = await run(blob60, 'pcm', { rate: 3, bits: 1 });
		const audio = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
		return { type: blob.type, seconds: audio.duration, ms };
	});
	const cancel = async (file, id, values, delay) => {
		const identity = await identify(file);
		const conversion = (await conversionsForFile(file, identity)).find((c) => c.id === id);
		const controller = new AbortController();
		let late = 0;
		let settled = false;
		let last = 0;
		const work = conversion.run(file, identity, { ...initialValues(conversion.settings), ...values }, (f) => {
			last = f;
			if (settled) late++;
		}, controller.signal);
		await new Promise((resolve) => setTimeout(resolve, delay));
		const at = performance.now();
		controller.abort();
		let name = 'resolved';
		try {
			await work;
		} catch (error) {
			name = error.name;
		}
		const ms = Math.round(performance.now() - at);
		settled = true;
		await new Promise((resolve) => setTimeout(resolve, 500));
		return { name, ms, late, last: Math.round(last * 100) / 100 };
	};
	results.toneMime = (await identify(files['tone.mp4'])).mime;
	results['cancel long.gif>mp4'] = await cancel(files['long.gif'], 'mp4', {}, 300);
	results['cancel still.gif>sound'] = await cancel(files['still.gif'], 'sound', { seconds: 120 }, 200);
	results['cancel big>entropy'] = await cancel(blob60, 'entropy', {}, 100);
	{
		const { routesFor } = await import('/app/lib/schemata/routes.ts');
		const canvas = new OffscreenCanvas(8, 8);
		canvas.getContext('2d').fillRect(0, 0, 4, 4);
		const png = new File([await canvas.convertToBlob()], 'still.png');
		const identity = await identify(png);
		results.stillRoutes = routesFor(identity, await conversionsForFile(png, identity)).map((r) => r.id);
	}
	return results;
}, fixtures);
console.log(JSON.stringify(more));
const fine = (key, test) => {
	const r = more[key];
	check(key, !!r && !r.error && test(r), JSON.stringify(r));
};
const red = (rgba) => rgba[0] > 200 && rgba[1] < 60 && rgba[2] < 60;
for (const name of ['tagged.mp3', 'tagged.flac', 'tagged.m4a']) {
	check(`${name}: cover offered`, more.offered[name].includes('cover'), more.offered[name].join(' '));
	fine(`${name}>cover`, (r) => r.type === 'image/png' && r.dims === '64x48' && red(r.centre) && r.name.endsWith('.cover.png'));
}
check('an isom mp4 with only sound identifies as audio', more.toneMime === 'audio/mp4', more.toneMime);
check('an mp3 without a picture is not offered cover art', !more.offered['plain.mp3'].includes('cover'), more.offered['plain.mp3'].join(' '));
check('a cover whose bytes are svg is not offered', !more.offered['svgcover.mp3'].includes('cover'), more.offered['svgcover.mp3'].join(' '));
fine('liedcover.mp3>cover', (r) => r.type === 'image/png' && r.dims === '64x48' && r.name.endsWith('.cover.png'));
fine('tagged.mp3>waveform-svg', (r) => r.type === 'image/svg+xml' && r.dims === '512x128' && r.middle[0] < 50 && r.corner[0] > 200);
for (const name of ['anim.gif', 'anim.webp', 'anim.apng'])
	for (const id of ['mp4', 'webm']) {
		check(`${name}: ${id} offered`, more.offered[name].includes(id), more.offered[name].join(' '));
		fine(`${name}>${id}`, (r) => r.type.startsWith(`video/${id}`) && r.packets === 10 && Math.abs(r.seconds - 2) < 0.05 && r.dims === '96x64');
	}
check('a still gif is not offered video', !more.offered['still.gif'].some((id) => ['mp4', 'webm'].includes(id)), more.offered['still.gif'].join(' '));
fine('tone round trip', (r) => Math.abs(r.log.hz - 440) < 30 && Math.abs(r.linear.hz - 440) < 30 && Math.abs(r.log.seconds - 2) < 0.01);
fine('big>entropy', (r) => r.dims === '972x968' && r.top[0] > 200 && r.bottom[0] < 20);
fine('small>entropy', (r) => r.dims === '768x768');
fine('big>histogram', (r) => r.dims === '512x256' && r.zeroTop[0] < 50 && r.oneTop[0] > 200 && r.oneBase[0] < 50);
fine('big>greyscale', (r) => r.dims === '256x4096' && r.last[0] === 0);
fine('small>greyscale', (r) => r.dims === '16x38' && r.second[0] === 1 && r.next[0] === 16);
fine('big>pcm', (r) => r.type === 'audio/wav' && Math.abs(r.seconds - 30e6 / 48000) < 0.01);
for (const key of ['cancel long.gif>mp4', 'cancel still.gif>sound', 'cancel big>entropy']) {
	const r = more[key];
	check(`${key}: AbortError within 300 ms, stopped part way`, r.name === 'AbortError' && r.ms < 300 && r.late === 0 && r.last < 1, JSON.stringify(r));
}
check('a still png has no route through animation to video', !more.stillRoutes.some((id) => /\+(mp4|webm)\b/.test(id)), more.stillRoutes.join(' '));
const slowestMore = Math.max(...Object.values(more.timings));
check('every new media check finishes in 400 ms', slowestMore < 400, `${Math.round(slowestMore)} ms`);

// replaced after 64 MiB
const fresh = await page.evaluate(async () => {
	const { CONVERSIONS, initialValues } = await import('/app/lib/schemata/convert.ts');
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const Original = window.Worker;
	let made = 0;
	window.Worker = class extends Original {
		constructor(url, options) {
			super(url, options);
			if (String(url).includes('convert.worker')) made++;
		}
	};
	try {
		const run = async (file) => {
			const identity = await identify(file);
			const c = CONVERSIONS.find((c) => c.id === 'checksums');
			await c.run(file, identity, initialValues(c.settings), () => {}, new AbortController().signal);
		};
		const small = new File([new Uint8Array(1024)], 'small.bin');
		await run(small);
		const before = made;
		await run(small);
		const reused = made - before;
		await run(new File([new Uint8Array((64 << 20) + 1)], 'large.bin'));
		const after = made;
		await run(small);
		return { reused, fresh: made - after };
	} finally {
		window.Worker = Original;
	}
});
check('worker: a small job reuses the idle worker', fresh.reused === 0, JSON.stringify(fresh));
check('worker: the job after a 64 MiB input starts a fresh worker', fresh.fresh === 1, JSON.stringify(fresh));

const typed = await page.evaluate(() => window.__types ?? { n: 0, wrong: [] });
check(`declared outputs: every blob has its declared type (${typed.n} runs)`, typed.n > 0 && typed.wrong.length === 0, typed.wrong.join('; '));

// ENTRIES main, CONVERSIONS worker
const gaps = await page.evaluate(async (longBase64) => {
	const { ENTRIES, CONVERSIONS, initialValues } = await import('/app/lib/schemata/convert.ts');
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const longest = async (work) => {
		let last = performance.now();
		let most = 0;
		let on = true;
		const tick = () => {
			const now = performance.now();
			most = Math.max(most, now - last);
			last = now;
			if (on) requestAnimationFrame(tick);
		};
		await new Promise((r) => requestAnimationFrame(r));
		last = performance.now();
		requestAnimationFrame(tick);
		const started = performance.now();
		const blob = await Promise.race([work(), new Promise((_, reject) => setTimeout(() => reject(new Error('timed out after 120 s')), 120000))]).finally(() => (on = false));
		return { gap: Math.round(most), ms: Math.round(performance.now() - started), size: blob.size };
	};
	const rate = 48000;
	const samples = rate * 180;
	const wav = new DataView(new ArrayBuffer(44 + samples * 2));
	const tag = (at, s) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
	tag(0, 'RIFF');
	wav.setUint32(4, 36 + samples * 2, true);
	tag(8, 'WAVEfmt ');
	wav.setUint32(16, 16, true);
	wav.setUint16(20, 1, true);
	wav.setUint16(22, 1, true);
	wav.setUint32(24, rate, true);
	wav.setUint32(28, rate * 2, true);
	wav.setUint16(32, 2, true);
	wav.setUint16(34, 16, true);
	tag(36, 'data');
	wav.setUint32(40, samples * 2, true);
	for (let i = 0; i < samples; i++) wav.setInt16(44 + i * 2, 12000 * Math.sin((2 * Math.PI * (100 + i / 20) * i) / rate), true);
	const cases = [
		['spectrogram', new File([wav.buffer], 'sweep.wav')],
		['gif', new File([Uint8Array.from(atob(longBase64), (c) => c.charCodeAt(0))], 'long.mp4')],
	];
	const out = {};
	for (const [id, file] of cases) {
		const identity = await identify(file);
		const i = CONVERSIONS.findIndex((c) => c.id === id && c.accepts(identity));
		const values = initialValues(CONVERSIONS[i].settings);
		const run = (c) => () => c.run(file, identity, values, () => {}, new AbortController().signal);
		out[id] = { main: await longest(run(ENTRIES[i])), worker: await longest(run(CONVERSIONS[i])) };
	}
	const { routesFor } = await import('/app/lib/schemata/routes.ts');
	const sweep = cases[0][1];
	const sweepId = await identify(sweep);
	const direct = CONVERSIONS.filter((c) => c.accepts(sweepId));
	const { identityOf } = await import('/app/lib/schemata/identify.ts');
	const route = routesFor(sweepId, direct).find((r) => r.steps[0].id === 'spectrogram' && r.steps.every((s, i) => !s.main?.(i ? identityOf(r.steps[i - 1].output.mime) : sweepId)));
	const seen = [];
	const within = (work) => Promise.race([work, new Promise((_, reject) => setTimeout(() => reject(new Error('timed out after 120 s')), 120000))]);
	await within(route.run(sweep, sweepId, initialValues(route.settings), (f) => seen.push(f), new AbortController().signal));
	const controller = new AbortController();
	let last = 0;
	const work = route.run(sweep, sweepId, initialValues(route.settings), (f) => (last = f), controller.signal).then(() => 'resolved', (e) => e.name);
	while (!last) await new Promise((r) => setTimeout(r, 1));
	const at = performance.now();
	controller.abort();
	const name = await within(work);
	const settle = performance.now() - at;
	let failed = {};
	try {
		await within(route.run(new File([new Uint8Array(4096)], 'noise.wav'), sweepId, initialValues(route.settings), () => {}, new AbortController().signal));
	} catch (e) {
		failed = { step: e.step, label: e.stepLabel, message: e.message };
	}
	out.route = { id: route.id, steps: seen.some((f) => f > 0 && f < 0.5) && seen.some((f) => f > 0.5), name, settle: Math.round(settle), last, failed };
	return out;
}, readFileSync(long).toString('base64'));
console.log(JSON.stringify(gaps));
const { route } = gaps;
delete gaps.route;
check('route in the worker: progress runs through both steps', route.steps, JSON.stringify(route));
check('route in the worker: abort mid-step settles within 50 ms', route.name === 'AbortError' && route.settle < 50 && route.last > 0 && route.last < 1, JSON.stringify(route));
check('route in the worker: a failure names its step', route.failed.step === 1 && route.failed.label === 'Spectrogram', JSON.stringify(route.failed));
for (const [id, { main, worker }] of Object.entries(gaps))
	check(`responsive: ${id} in the worker keeps frames under 50 ms`, worker.gap < 50 && worker.size === main.size, `main ${main.gap} ms, worker ${worker.gap} ms`);

await browser.close();
finish();
