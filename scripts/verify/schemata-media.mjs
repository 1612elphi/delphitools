// BASE_URL=http://localhost:<port> node scripts/verify/schemata-media.mjs

import { BASE, check, finish, launch } from './harness.mjs';

const { browser, page } = await launch();
await page.goto(`${BASE}/schemata`, { waitUntil: 'domcontentloaded' });

const out = await page.evaluate(async () => {
	const { CONVERSIONS, initialValues } = await import('/app/lib/schemata/convert.ts');
	const { identify } = await import('/app/lib/schemata/identify.ts');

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

	const results = {};
	const go = async (file, id, values = {}) => {
		const key = `${file.name}>${id}${Object.keys(values).length ? JSON.stringify(values) : ''}`;
		try {
			const identity = await identify(file);
			const conversion = CONVERSIONS.find((c) => c.id === id && c.accepts(identity));
			if (!conversion) throw new Error(`not offered for ${identity.mime}`);
			let last = 0;
			const blob = await conversion.run(file, identity, { ...initialValues(conversion.settings), ...values }, (f) => (last = f));
			const bytes = new Uint8Array(await blob.arrayBuffer());
			const info = { type: blob.type, size: bytes.length, head: [...bytes.subarray(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join(''), last };
			if (blob.type.startsWith('image/')) {
				const bitmap = await createImageBitmap(blob);
				info.dims = `${bitmap.width}x${bitmap.height}`;
			}
			if (blob.type.startsWith('audio/')) {
				const decoded = await new AudioContext().decodeAudioData(bytes.buffer.slice(0));
				info.channels = decoded.numberOfChannels;
				info.seconds = decoded.duration;
			}
			if (id === 'gif') info.frames = bytes.reduce((n, b, i) => n + (b === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04 ? 1 : 0), 0);
			if (id === 'frames') info.entries = bytes.reduce((n, b, i) => n + (b === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 1 && bytes[i + 3] === 2 ? 1 : 0), 0);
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
	return results;
});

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

await browser.close();
finish();
