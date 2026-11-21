// BASE_URL=http://localhost:<port> node scripts/verify/schemata-images.mjs
// needs magick, sips and cjxl on PATH: they write the fixtures the browser cannot make

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE, check, finish, launch } from './harness.mjs';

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

const NAMES = ['src.png', 'src.jpg', 'src.tga', 'src.psd', 'src.tiff', 'src.bmp', 'src.heic', 'src.jxl', 'anim.gif', 'anim.png'];
const fixtures = Object.fromEntries(NAMES.map((n) => [n, readFileSync(at(n)).toString('base64')]));

const { browser, page } = await launch();
await page.goto(`${BASE}/schemata`, { waitUntil: 'domcontentloaded' });

const out = await page.evaluate(async (fixtures) => {
	const images = await import('/app/lib/schemata/images.ts');
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const { initialValues } = await import('/app/lib/schemata/convert.ts');
	const fileOf = (name) =>
		new File([Uint8Array.from(atob(fixtures[name]), (c) => c.charCodeAt(0))], name);
	const head = async (blob, n = 16) => Array.from(new Uint8Array(await blob.slice(0, n).arrayBuffer()));
	const result = { identities: {}, runs: [] };
	const ident = {};
	for (const name of Object.keys(fixtures)) {
		const file = fileOf(name);
		const identity = await identify(file);
		ident[name] = identity;
		result.identities[name] = {
			mime: identity.mime,
			description: identity.description,
			kind: identity.kind,
			offered: images.IMAGE_CONVERSIONS.filter((c) => c.accepts(identity)).map((c) => c.id),
		};
	}
	async function go(name, id, values = {}) {
		const c = images.IMAGE_CONVERSIONS.find((c) => c.id === id);
		const entry = { name, id };
		try {
			const blob = await c.run(fileOf(name), ident[name], { ...initialValues(c.settings), ...values }, () => {});
			entry.type = blob.type;
			entry.size = blob.size;
			entry.head = await head(blob);
			entry.text = blob.size < 4096 ? await blob.text() : '';
			try {
				const bitmap = await createImageBitmap(blob);
				entry.width = bitmap.width;
				entry.height = bitmap.height;
			} catch {
				// not every target decodes in the browser
			}
		} catch (e) {
			entry.error = String(e.message ?? e);
		}
		result.runs.push(entry);
	}
	for (const id of ['jpg', 'webp', 'avif', 'jxl', 'tiff', 'pdf', 'ico', 'metadata', 'text-chunks', 'frames'])
		await go('src.png', id);
	await go('src.png', 'webp', { scale: 50 });
	await go('src.png', 'pdf', { lossless: true });
	await go('src.jpg', 'metadata');
	for (const name of ['src.tga', 'src.psd', 'src.tiff', 'src.bmp', 'src.heic', 'src.jxl']) await go(name, 'png');
	await go('anim.gif', 'frames');
	await go('anim.png', 'frames');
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
check('a still PNG has one frame only', runOf('src.png', 'frames').error === 'one frame only', runOf('src.png', 'frames').error);
for (const name of ['src.tga', 'src.psd', 'src.tiff', 'src.bmp', 'src.heic', 'src.jxl'])
	magic(`${name} to PNG`, runOf(name, 'png'), (r) => r.head[0] === 0x89 && r.width === 40 && r.height === 24);
magic('GIF frames as ZIP', runOf('anim.gif', 'frames'), (r) => text(r.head.slice(0, 2)) === 'PK');
magic('APNG frames as ZIP', runOf('anim.png', 'frames'), (r) => text(r.head.slice(0, 2)) === 'PK');

await browser.close();
finish();
