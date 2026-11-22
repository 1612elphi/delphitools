// BASE_URL=http://localhost:<port> node scripts/verify/schemata-images.mjs
// needs magick, sips and cjxl on PATH: they write the fixtures the browser cannot make

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { BASE, check, finish, launch, sleep } from './harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'sch-images-'));
const at = (name) => join(dir, name);
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'pipe' });

run('magick', '-size', '40x24', 'gradient:red-blue', '-set', 'comment', 'hello chunk', at('src.png'));
run('magick', at('src.png'), '-set', 'exif:Artist', 'x', at('src.jpg'));
run('magick', at('src.png'), at('src.tga'));
run('magick', at('src.png'), at('src.psd'));
run('magick', at('src.png'), at('src.tiff'));
run('magick', at('src.png'), at('src.bmp'));
run('sips', '-s', 'format', 'heic', at('src.png'), '--out', at('src.heic'));
run('cjxl', at('src.png'), at('src.jxl'));
run('magick', '-size', '20x10', 'xc:red', 'xc:lime', 'xc:blue', '-delay', '10', at('anim.gif'));
run('magick', '-size', '20x10', 'xc:red', 'xc:lime', 'APNG:' + at('anim.png'));
run('magick', at('src.png'), at('still.webp'));
run('magick', '-size', '20x10', 'xc:red', 'xc:lime', 'xc:blue', '-delay', '10', '-loop', '0', at('anim.webp'));
run('magick', '-size', '480x360', 'plasma:', '-duplicate', '119', '-delay', '4', at('long.gif'));
run('magick', '-size', '3000x2000', 'plasma:', at('large.png'));
const P3 = '/System/Library/ColorSync/Profiles/Display P3.icc';
for (const ext of ['jpg', 'png', 'webp', 'tiff']) {
	run('magick', at('src.png'), '-profile', P3, at(`icc.${ext}`));
	run('exiftool', '-q', '-overwrite_original', '-XMP-dc:Title=hello-xmp', at(`icc.${ext}`));
}
// profile spans two APP2
{
	const jpg = readFileSync(at('icc.jpg'));
	const tag = Buffer.from('ICC_PROFILE\0');
	const start = jpg.indexOf(tag) - 4;
	const length = jpg.readUInt16BE(start + 2);
	const profile = jpg.subarray(start + 4 + tag.length + 2, start + 2 + length);
	const half = profile.length >> 1;
	const segment = (seq, body) => {
		const head = Buffer.from([0xff, 0xe2, 0, 0]);
		head.writeUInt16BE(2 + tag.length + 2 + body.length, 2);
		return Buffer.concat([head, tag, Buffer.from([seq, 2]), body]);
	};
	writeFileSync(at('icc2.jpg'), Buffer.concat([jpg.subarray(0, start), segment(1, profile.subarray(0, half)), segment(2, profile.subarray(half)), jpg.subarray(start + 2 + length)]));
}
run('magick', '-size', '400x300', 'plasma:', '-quality', '90', at('plasma.jpg'));
run('magick', '-delay', '10', ...Array.from({ length: 12 }, (_, i) => `xc:${i % 2 ? 'red' : 'blue'}`).flatMap((c) => ['-size', '8x8', c]), at('twelve.gif'));
writeFileSync(at('src.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 24"><rect width="40" height="24" fill="navy"/></svg>');

const NAMES = ['src.png', 'src.jpg', 'src.tga', 'src.psd', 'src.tiff', 'src.bmp', 'src.heic', 'src.jxl', 'anim.gif', 'anim.png', 'still.webp', 'anim.webp', 'src.svg', 'icc.jpg', 'icc.png', 'icc.webp', 'icc.tiff', 'icc2.jpg'];
const fixtures = Object.fromEntries(NAMES.map((n) => [n, readFileSync(at(n)).toString('base64')]));
fixtures['cut.png'] = readFileSync(at('src.png')).subarray(0, 300).toString('base64');
fixtures['twelve.gif'] = readFileSync(at('twelve.gif')).toString('base64');
fixtures['hostile.svg'] = Buffer.from(
	'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><script>alert(1)</script><rect width="100" height="100" fill="red" onload="alert(2)"/><foreignObject><img xmlns="http://www.w3.org/1999/xhtml" src="x" onerror="alert(3)"/></foreignObject></svg>',
).toString('base64');
// past canvas area limit
{
	const side = 20000;
	const chunk = (type, body) => {
		const head = Buffer.alloc(8);
		head.writeUInt32BE(body.length);
		head.write(type, 4);
		const crc = Buffer.alloc(4);
		crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])));
		return Buffer.concat([head, body, crc]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(side, 0);
	ihdr.writeUInt32BE(side, 4);
	ihdr[8] = 1;
	fixtures['huge.png'] = Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', ihdr),
		chunk('IDAT', deflateSync(Buffer.alloc((1 + side / 8) * side))),
		chunk('IEND', Buffer.alloc(0)),
	]).toString('base64');
}
const plasma = readFileSync(at('plasma.jpg'));
fixtures['cut.jpg'] = plasma.subarray(0, Math.round(plasma.length * 0.6)).toString('base64');
fixtures['padded.jpg'] = Buffer.concat([plasma, Buffer.alloc(1000)]).toString('base64');
const PROFILE_SIZE = readFileSync(P3).length;

const { browser, page } = await launch();
await page.goto(`${BASE}/schemata`, { waitUntil: 'domcontentloaded' });

const out = await page.evaluate(async (fixtures) => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const { initialValues, conversionsForFile } = await import('/app/lib/schemata/convert.ts');
	const fileOf = (name) =>
		new File([Uint8Array.from(atob(fixtures[name]), (c) => c.charCodeAt(0))], name);
	const head = async (blob, n = 16) => Array.from(new Uint8Array(await blob.slice(0, n).arrayBuffer()));
	const result = { identities: {}, runs: [] };
	const ident = {};
	const lists = {};
	for (const name of Object.keys(fixtures)) {
		const file = fileOf(name);
		const identity = await identify(file);
		ident[name] = identity;
		const started = performance.now();
		lists[name] = await conversionsForFile(file, identity);
		result.identities[name] = {
			mime: identity.mime,
			description: identity.description,
			kind: identity.kind,
			ms: performance.now() - started,
			offered: lists[name].map((c) => c.id),
			settings: Object.fromEntries(lists[name].map((c) => [c.id, c.settings.map((s) => s.id + (s.offWhen ? `/${s.offWhen}` : ''))])),
		};
	}
	const frameCount = async (blob) => {
		try {
			const decoder = new ImageDecoder({ data: blob.stream(), type: blob.type });
			await Promise.all([decoder.tracks.ready, decoder.completed]);
			return decoder.tracks.selectedTrack.frameCount;
		} catch {
			return 0;
		}
	};
	async function go(name, id, values = {}) {
		const c = lists[name].find((c) => c.id === id || c.id === `${id}-animated`);
		const entry = { name, id };
		try {
			if (!c) throw new Error('not offered');
			const blob = await c.run(fileOf(name), ident[name], { ...initialValues(c.settings), ...values }, () => {}, new AbortController().signal);
			((t) => { t.n++; if (c.output && blob.type.split(';')[0].toLowerCase() !== c.output.mime) t.wrong.push(`${c.id}: ${blob.type}`); })((window.__types ??= { n: 0, wrong: [] }));
			entry.frames = await frameCount(blob);
			entry.type = blob.type;
			entry.size = blob.size;
			entry.head = await head(blob);
			entry.text = blob.size < 4096 ? await blob.text() : '';
			if (blob.type === 'application/zip') {
				const bytes = new Uint8Array(await blob.arrayBuffer());
				const view = new DataView(bytes.buffer);
				entry.names = [];
				for (let at = 0; view.getUint32(at, true) === 0x04034b50; ) {
					const name = view.getUint16(at + 26, true);
					entry.names.push(new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + name)));
					at += 30 + name + view.getUint16(at + 28, true) + view.getUint32(at + 18, true);
				}
			}
			try {
				const bitmap = await createImageBitmap(blob);
				entry.width = bitmap.width;
				entry.height = bitmap.height;
				const ctx = new OffscreenCanvas(1, 1).getContext('2d');
				ctx.drawImage(bitmap, 0, 0, 1, 1, 0, 0, 1, 1);
				entry.pixel = Array.from(ctx.getImageData(0, 0, 1, 1).data);
			} catch {
				// not every target decodes in the browser
			}
		} catch (e) {
			entry.error = String(e.message ?? e);
		}
		result.runs.push(entry);
	}
	for (const id of ['jpg', 'webp', 'avif', 'jxl', 'tiff', 'pdf', 'ico', 'metadata', 'text-chunks', 'gif'])
		await go('src.png', id);
	await go('src.png', 'webp', { scale: 50 });
	await go('src.png', 'pdf', { lossless: true });
	await go('src.jpg', 'metadata');
	for (const name of ['src.tga', 'src.psd', 'src.tiff', 'src.bmp', 'src.heic', 'src.jxl']) await go(name, 'png');
	await go('anim.gif', 'frames');
	await go('anim.png', 'frames');
	for (const id of ['webp', 'avif', 'png']) await go('anim.gif', id);
	await go('anim.gif', 'png', { frame: 2 });
	const animated = lists['anim.gif'].find((c) => c.id === 'png-animated');
	result.bounds = await animated.bounds(fileOf('anim.gif'), ident['anim.gif']);
	await go('anim.png', 'gif');
	await go('anim.webp', 'gif');
	await go('cut.png', 'jpg');
	await go('hostile.svg', 'png');
	await go('huge.png', 'jpg');
	await go('twelve.gif', 'frames');
	for (const name of ['icc.jpg', 'icc.png', 'icc.webp', 'icc.tiff']) {
		await go(name, 'xmp');
		await go(name, 'icc');
	}
	await go('icc2.jpg', 'icc');
	for (const id of ['png', 'webp', 'avif', 'ico', 'pdf']) await go('cut.jpg', id);
	await go('padded.jpg', 'png');
	return result;
}, fixtures);

for (const [name, i] of Object.entries(out.identities))
	console.log(`       ${name}: ${i.mime} | ${i.description} | ${i.kind} | ${i.offered.join(' ')}`);

const text = (bytes) => String.fromCharCode(...bytes);
const runOf = (name, id, n = 0) => out.runs.filter((r) => r.name === name && r.id === id)[n] ?? {};
const magic = (label, r, test) => check(label, !r.error && test(r), r.error ?? `${r.type} ${r.size} B ${r.head?.slice(0, 12)}`);

check('every fixture is an image', Object.values(out.identities).every((i) => i.kind === 'image'));
check('a PNG is not offered PNG', !out.identities['src.png'].offered.includes('png'));
check('wasmagic identifies an animated PNG as APNG', out.identities['anim.png'].mime === 'image/apng');
check('a still PNG is not offered frames', !out.identities['src.png'].offered.includes('frames'));

magic('PNG to JPEG', runOf('src.png', 'jpg'), (r) => r.head[0] === 0xff && r.head[1] === 0xd8 && r.width === 40);
magic('PNG to WebP', runOf('src.png', 'webp'), (r) => text(r.head.slice(8, 12)) === 'WEBP' && r.width === 40);
magic('PNG to WebP at 50 %', runOf('src.png', 'webp', 1), (r) => r.width === 20 && r.height === 12);
magic('PNG to AVIF', runOf('src.png', 'avif'), (r) => text(r.head.slice(4, 12)) === 'ftypavif' && r.width === 40);
magic('PNG to JPEG XL', runOf('src.png', 'jxl'), (r) => r.type === 'image/jxl' && (r.head[0] === 0xff || r.head[4] === 0x4a));
magic('PNG to TIFF', runOf('src.png', 'tiff'), (r) => text(r.head.slice(0, 2)) === 'II' && r.head[2] === 42);
magic('PNG to PDF', runOf('src.png', 'pdf'), (r) => text(r.head.slice(0, 5)) === '%PDF-');
magic('PNG to lossless PDF', runOf('src.png', 'pdf', 1), (r) => text(r.head.slice(0, 5)) === '%PDF-');
magic('PNG to ICO with four frames', runOf('src.png', 'ico'), (r) => r.head[2] === 1 && r.head[4] === 4);
magic('PNG text chunks', runOf('src.png', 'text-chunks'), (r) => r.text.includes('hello chunk'));
magic('JPEG metadata as JSON', runOf('src.jpg', 'metadata'), (r) => typeof JSON.parse(r.text) === 'object');
const offered = (name) => out.identities[name].offered;
const settings = (name, id) => out.identities[name].settings[id] ?? [];
check('a static WebP is not offered frames', !offered('still.webp').includes('frames'), offered('still.webp').join(' '));
check('an animated WebP is offered frames and GIF', offered('anim.webp').includes('frames') && offered('anim.webp').includes('gif-animated'));
check('an SVG is not offered metadata', !offered('src.svg').includes('metadata'));
check('a HEIC without EXIF is not offered metadata', !offered('src.heic').includes('metadata'));
check('a JPEG is offered metadata', offered('src.jpg').includes('metadata'));
check('a PNG without text is not offered text chunks', !offered('anim.png').includes('text-chunks'));
for (const name of ['icc.jpg', 'icc.png', 'icc.webp', 'icc.tiff']) {
	check(`${name} is offered XMP and ICC profile`, offered(name).includes('xmp') && offered(name).includes('icc'), offered(name).join(' '));
	magic(`${name} XMP packet`, runOf(name, 'xmp'), (r) => r.type === 'application/rdf+xml' && r.text.includes('hello-xmp') && r.text.includes('x:xmpmeta'));
	magic(`${name} ICC profile`, runOf(name, 'icc'), (r) => r.type === 'application/vnd.iccprofile' && r.size === PROFILE_SIZE && text(r.head.slice(0, 4)) === '\0\0\x02\x18');
}
magic('a profile over two APP2 segments is joined', runOf('icc2.jpg', 'icc'), (r) => r.size === PROFILE_SIZE);
check('a PNG without XMP or a profile is not offered them', !offered('src.png').includes('xmp') && !offered('src.png').includes('icc'), offered('src.png').join(' '));
for (const id of ['png', 'webp', 'avif', 'ico', 'pdf'])
	check(`a truncated JPEG to ${id} fails in short words`, runOf('cut.jpg', id).error === 'truncated image', runOf('cut.jpg', id).error ?? `${runOf('cut.jpg', id).size} B`);
magic('a JPEG with trailing padding converts', runOf('padded.jpg', 'png'), (r) => r.width === 400);
const slowest = Math.max(...Object.values(out.identities).map((i) => i.ms));
check('every image check finishes in 400 ms', slowest < 400, `${Math.round(slowest)} ms`);
check('PDF quality is off when lossless', settings('src.png', 'pdf').includes('quality/lossless'), settings('src.png', 'pdf').join(' '));
check('a still to still target has no frame setting', !settings('src.png', 'png').includes('frame') && !settings('src.jpg', 'png').includes('frame'));
check('an animated GIF to PNG has a frame setting', settings('anim.gif', 'png-animated')[0] === 'frame', settings('anim.gif', 'png-animated').join(' '));
check('an animated GIF to WebP has no frame setting', !settings('anim.gif', 'webp').includes('frame'));
magic('animated GIF to WebP keeps 3 frames', runOf('anim.gif', 'webp'), (r) => text(r.head.slice(8, 12)) === 'WEBP' && r.frames === 3);
magic('animated GIF to AVIF keeps 3 frames', runOf('anim.gif', 'avif'), (r) => r.frames === 3);
magic('animated GIF to PNG is the first frame', runOf('anim.gif', 'png'), (r) => r.frames === 1 && r.pixel[0] > 200 && r.pixel[1] < 50);
magic('animated GIF to PNG at frame 2', runOf('anim.gif', 'png', 1), (r) => r.pixel[1] > 200 && r.pixel[0] < 50);
magic('APNG to GIF keeps 2 frames', runOf('anim.png', 'gif'), (r) => text(r.head.slice(0, 6)) === 'GIF89a' && r.frames === 2);
magic('animated WebP to GIF keeps 3 frames', runOf('anim.webp', 'gif'), (r) => text(r.head.slice(0, 6)) === 'GIF89a' && r.frames === 3);
magic('PNG to GIF', runOf('src.png', 'gif'), (r) => text(r.head.slice(0, 6)) === 'GIF89a' && r.width === 40);
check('a truncated PNG fails like a truncated JPEG', runOf('cut.png', 'jpg').error === 'truncated image', runOf('cut.png', 'jpg').error);
magic('an SVG with scripts and handlers converts to PNG', runOf('hostile.svg', 'png'), (r) => r.head[0] === 0x89 && r.width > 0 && r.pixel[0] > 200);
check('a 20000 x 20000 PNG fails early: image too large', runOf('huge.png', 'jpg').error === 'image too large', runOf('huge.png', 'jpg').error ?? `${runOf('huge.png', 'jpg').size} B`);
check('image frames are numbered to the width of the count', runOf('twelve.gif', 'frames').names?.join() === Array.from({ length: 12 }, (_, i) => `frame-${String(i + 1).padStart(2, '0')}.png`).join(), runOf('twelve.gif', 'frames').names?.join());
for (const name of ['src.tga', 'src.psd', 'src.tiff', 'src.bmp', 'src.heic', 'src.jxl'])
	magic(`${name} to PNG`, runOf(name, 'png'), (r) => r.head[0] === 0x89 && r.width === 40 && r.height === 24);
magic('GIF frames as ZIP', runOf('anim.gif', 'frames'), (r) => text(r.head.slice(0, 2)) === 'PK');
magic('APNG frames as ZIP', runOf('anim.png', 'frames'), (r) => text(r.head.slice(0, 2)) === 'PK');

check('an animated GIF bounds the frame by its frame count', out.bounds?.frame?.max === 3, JSON.stringify(out.bounds));

await page.evaluate((b64) => {
	const data = new DataTransfer();
	data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'anim.gif'));
	document.querySelector('.sch-shell').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
}, fixtures['anim.gif']);
await page.waitForFunction(() => {
	const button = [...document.querySelectorAll('.sch-targets button')].find((b) => b.textContent.trim() === 'PNG');
	button?.click();
	return !!document.querySelector('.sch-setting[data-setting="frame"]');
}, { timeout: 15000 });
await sleep(500);
const frameField = '.sch-setting[data-setting="frame"] [role="spinbutton"]';
check('ui: the frame range is the frame count', (await page.$eval('.sch-setting[data-setting="frame"] .canon-row-detail', (d) => d.textContent)) === '1–3');
await page.$eval(frameField, (f) => (f.focus(), f.select()));
await page.keyboard.type('50');
await page.keyboard.press('Tab');
await sleep(150);
check('ui: a frame past the last clamps to it', (await page.$eval(frameField, (f) => f.value)) === '3', await page.$eval(frameField, (f) => f.value));

const stops = await page.evaluate(async (gif, png) => {
	const { IMAGE_CONVERSIONS } = await import('/app/lib/schemata/images.ts');
	const { CONVERSIONS, initialValues } = await import('/app/lib/schemata/convert.ts');
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const fileOf = (b64, name) => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name);
	const abortAfter = async (list, id, file, mime, delay) => {
		const c = list.find((c) => c.id === id);
		const controller = new AbortController();
		let last = 0;
		const work = c.run(file, { mime, kind: 'image' }, initialValues(c.settings), (f) => (last = f), controller.signal);
		await sleep(delay);
		const at = performance.now();
		controller.abort();
		let name = 'resolved';
		try {
			await work;
		} catch (error) {
			name = error.name;
		}
		return { name, ms: Math.round(performance.now() - at), last: Math.round(last * 100) / 100 };
	};
	const long = fileOf(gif, 'long.gif');
	const large = fileOf(png, 'large.png');
	const out = {};
	out.webp = await abortAfter(IMAGE_CONVERSIONS, 'webp-animated', long, 'image/gif', 100);
	out.frames = await abortAfter(IMAGE_CONVERSIONS, 'frames', long, 'image/gif', 300);
	out.avifRaw = await abortAfter(IMAGE_CONVERSIONS, 'avif', large, 'image/png', 300);
	out.avif = await abortAfter(CONVERSIONS, 'avif', large, 'image/png', 300);
	const avif = IMAGE_CONVERSIONS.find((c) => c.id === 'avif');
	const canvas = new OffscreenCanvas(8, 8);
	canvas.getContext('2d').fillRect(0, 0, 8, 8);
	const small = await canvas.convertToBlob();
	out.avifAfter = { size: (await avif.run(new File([small], 's.png'), { mime: 'image/png', kind: 'image' }, initialValues(avif.settings), () => {}, new AbortController().signal)).size };
	const c = IMAGE_CONVERSIONS.find((c) => c.id === 'png-animated');
	const blob = await c.run(long, { mime: 'image/gif', kind: 'image' }, initialValues(c.settings), () => {}, new AbortController().signal);
	out.after = { size: blob.size };
	return out;
}, readFileSync(at('long.gif')).toString('base64'), readFileSync(at('large.png')).toString('base64'));
console.log(JSON.stringify(stops));
for (const key of ['webp', 'frames', 'avif', 'avifRaw'])
	check(`cancel ${key}: AbortError within 300 ms`, stops[key].name === 'AbortError' && stops[key].ms < 300, JSON.stringify(stops[key]));
check('cancel animated webp: aborted between frames', stops.webp.last < 0.9, JSON.stringify(stops.webp));
check('cancel frames: aborted between frames', stops.frames.last < 1, JSON.stringify(stops.frames));
check('cancel: an AVIF encode after the worker ended succeeds', stops.avifAfter.size > 0, JSON.stringify(stops.avifAfter));
check('cancel: an image conversion right after succeeds', stops.after.size > 0, JSON.stringify(stops.after));

// ENTRIES main, CONVERSIONS worker
const gaps = await page.evaluate(async (gif) => {
	const { ENTRIES, CONVERSIONS, initialValues } = await import('/app/lib/schemata/convert.ts');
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
	const random = new Uint8Array(60e6);
	for (let at = 0; at < random.length; at += 65536) crypto.getRandomValues(random.subarray(at, at + 65536));
	const cases = [
		['webp-animated', new File([Uint8Array.from(atob(gif), (c) => c.charCodeAt(0))], 'long.gif'), { mime: 'image/gif', kind: 'image', description: '' }],
		['hex', new File([random], 'big.bin'), { mime: 'application/octet-stream', kind: 'binary', description: '' }],
		['entropy', new File([random], 'big.bin'), { mime: 'application/octet-stream', kind: 'binary', description: '' }],
	];
	const out = {};
	for (const [id, file, identity] of cases) {
		const i = CONVERSIONS.findIndex((c) => c.id === id && c.accepts(identity));
		const values = initialValues(CONVERSIONS[i].settings);
		const run = (c) => () => c.run(file, identity, values, () => {}, new AbortController().signal);
		// main hex dump: 2.6GB
		out[id] = { main: id === 'hex' ? null : await longest(run(ENTRIES[i])), worker: await longest(run(CONVERSIONS[i])) };
	}
	return out;
}, readFileSync(at('long.gif')).toString('base64'));
console.log(JSON.stringify(gaps));
for (const [id, { main, worker }] of Object.entries(gaps))
	check(`responsive: ${id} in the worker keeps frames under 50 ms`, worker.gap < 50 && worker.size === (main?.size ?? 292.5e6), `main ${main?.gap ?? '-'} ms, worker ${worker.gap} ms, ${worker.size} bytes`);

const padded = await page.evaluate(async (fixtures) => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const { conversionsFor } = await import('/app/lib/schemata/convert.ts');
	const out = {};
	for (const name of ['src.png', 'plasma.jpg']) {
		const bytes = Uint8Array.from(atob(fixtures[name]), (c) => c.charCodeAt(0));
		const file = new File([bytes, new Uint8Array(60e6 - bytes.length)], name);
		const checks = conversionsFor(await identify(file)).filter((c) => c.check);
		const started = performance.now();
		await Promise.all(checks.map((c) => c.check(file, { mime: name.endsWith('png') ? 'image/png' : 'image/jpeg', kind: 'image', description: '' }).catch(() => false)));
		out[name] = { ms: Math.round(performance.now() - started), n: checks.length };
	}
	return out;
}, { 'src.png': fixtures['src.png'], 'plasma.jpg': plasma.toString('base64') });
for (const [name, r] of Object.entries(padded)) check(`a ${name.split('.')[1].toUpperCase()} with 60 MB appended: every check in under 100 ms`, r.n > 0 && r.ms < 100, JSON.stringify(r));

// profile first, XMP last
run('magick', '-size', '4500x4500', 'xc:', '+noise', 'Random', '-profile', P3, '-define', 'webp:lossless=true', '-define', 'webp:method=0', at('big.webp'));
run('magick', '-size', '4500x4500', 'xc:', '+noise', 'Random', '-depth', '8', '-profile', P3, at('big.tiff'));
for (const name of ['big.webp', 'big.tiff']) run('exiftool', '-q', '-overwrite_original', '-XMP-dc:Title=hello-xmp', at(name));
await page.evaluate(() => document.body.append(Object.assign(document.createElement('input'), { type: 'file', multiple: true, id: 'big-images' })));
await (await page.$('#big-images')).uploadFile(at('big.webp'), at('big.tiff'));
const cdp = await page.createCDPSession();
const heap = async () => {
	await cdp.send('HeapProfiler.collectGarbage');
	const { usedSize, backingStorageSize = 0 } = await cdp.send('Runtime.getHeapUsage');
	return usedSize + backingStorageSize;
};
const bigs = {};
for (const index of [0, 1]) {
	const before = await heap();
	const r = await page.evaluate(async (index) => {
		const { identify } = await import('/app/lib/schemata/identify.ts');
		const { IMAGE_CONVERSIONS } = await import('/app/lib/schemata/images.ts');
		const file = document.querySelector('#big-images').files[index];
		const identity = await identify(file);
		const started = performance.now();
		const offered = [];
		await Promise.all(
			IMAGE_CONVERSIONS.filter((c) => c.accepts(identity)).map(async (c) => {
				if (await Promise.resolve(c.check?.(file, identity) ?? true).catch(() => false)) offered.push(c.id);
			}),
		);
		const ms = Math.round(performance.now() - started);
		const sizes = {};
		for (const id of ['xmp', 'icc']) {
			const c = IMAGE_CONVERSIONS.find((c) => c.id === id);
			sizes[id] = offered.includes(id) ? (await c.run(file, identity, {}, () => {}, new AbortController().signal)).size : 0;
		}
		return { name: file.name, size: file.size, mime: identity.mime, ms, sizes };
	}, index);
	r.grew = Math.round(((await heap()) - before) / 1024);
	bigs[r.name] = r;
}
console.log(JSON.stringify(bigs));
for (const [name, r] of Object.entries(bigs)) {
	check(`a ${(r.size / 1e6).toFixed(0)} MB ${name}: every image check in under 100 ms`, r.ms < 100, `${r.ms} ms`);
	check(`a 60 MB ${name}: the heap grows by under 4 MiB`, r.grew < 4096, `${r.grew} KiB`);
	check(`a 60 MB ${name}: XMP and ICC profile found`, r.sizes.xmp > 0 && r.sizes.icc === PROFILE_SIZE, JSON.stringify(r.sizes));
}

const typed = await page.evaluate(() => window.__types ?? { n: 0, wrong: [] });
check(`declared outputs: every blob has its declared type (${typed.n} runs)`, typed.n > 0 && typed.wrong.length === 0, typed.wrong.join('; '));

await browser.close();
finish();
