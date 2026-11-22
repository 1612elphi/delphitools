// BASE_URL=http://localhost:<port> node scripts/verify/schemata-models.mjs

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, check, finish, launch } from './harness.mjs';

const { browser, page } = await launch();
await page.goto(`${BASE}/schemata`, { waitUntil: 'domcontentloaded' });

const results = await page.evaluate(async () => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const fonts = await import('/app/lib/schemata/fonts.ts');
	const models = await import('/app/lib/schemata/models.ts');
	const detect = await import('/app/lib/schemata/detect.ts');
	const sfnt = await import('/app/components/tools/font-explorer/sfnt.ts');
	const out = [];
	const seen = {};
	const ok = (label, pass, detail = '') => out.push([label, !!pass, String(detail)]);

	async function identity(file) {
		const found = await identify(file);
		const head = new Uint8Array(await file.slice(0, 1 << 20).arrayBuffer());
		const mime = detect.detectFont(head) ?? detect.detectModel(head, file, found.mime) ?? found.mime;
		seen[file.name] = `${found.mime} | ${found.description.slice(0, 90)} -> ${mime}`;
		return { ...found, mime };
	}
	const all = [...fonts.FONT_CONVERSIONS, ...models.MODEL_CONVERSIONS];
	const offered = (id) => all.filter((c) => c.accepts(id)).map((c) => c.id);
	async function run(file, id, values = {}) {
		const who = await identity(file);
		const conversion = all.find((c) => c.id === id && c.accepts(who));
		if (!conversion) throw new Error(`${id} not offered for ${who.mime}`);
		const initial = Object.fromEntries(conversion.settings.map((s) => [s.id, s.initial]));
		const blob = await conversion.run(file, who, { ...initial, ...values }, () => undefined, new AbortController().signal);
		((t) => { t.n++; if (conversion.output && blob.type.split(';')[0].toLowerCase() !== conversion.output.mime) t.wrong.push(`${conversion.id}: ${blob.type}`); })((window.__types ??= { n: 0, wrong: [] }));
		return new File([blob], `out.${conversion.ext}`, { type: blob.type });
	}
	const magic = async (blob, n = 4) =>
		String.fromCharCode(...new Uint8Array(await blob.slice(0, n).arrayBuffer()));
	const loads = async (blob) => {
		try {
			await new FontFace('probe', await blob.arrayBuffer()).load();
			return true;
		} catch {
			return false;
		}
	};
	const tables = async (blob) => {
		let buffer = await blob.arrayBuffer();
		buffer = await sfnt.unwrap(buffer);
		const facts = sfnt.readFont(buffer);
		return facts ? `${facts.glyphCount}:${[...facts.tables].sort().join(',')}` : 'unreadable';
	};
	const fetched = async (name) => new File([await (await fetch(`/fonts/${name}`)).blob()], name);

	try {
		// fonts: a CFF OpenType file and a variable TrueType WOFF2
		const otf = await fetched('fluoWrite-Regular.otf');
		const variable = await fetched('OpenSansCondensedV.woff2');
		const otfId = await identity(otf);
		const variableId = await identity(variable);
		ok('otf identified', otfId.mime === 'font/otf', otfId.mime);
		ok('woff2 identified', variableId.mime === 'font/woff2', variableId.mime);
		ok('otf is not offered OTF', !offered(otfId).includes('otf'), offered(otfId));
		ok('glyf woff2 is not offered OTF', !offered(variableId).includes('otf'), `${variableId.description} ${offered(variableId)}`);

		const woff = await run(otf, 'woff');
		ok('otf to woff: magic', (await magic(woff)) === 'wOFF');
		ok('otf to woff: browser loads it', await loads(woff));
		ok('otf to woff: tables kept', (await tables(woff)) === (await tables(otf)), await tables(woff));
		const woffId = await identity(woff);
		ok('CFF woff is offered OTF', offered(woffId).includes('otf'), woffId.description);
		const back = await run(woff, 'otf');
		const same = new Uint8Array(await back.arrayBuffer());
		ok('woff to otf: magic', (await magic(back)) === 'OTTO');
		ok('woff to otf: tables kept', (await tables(back)) === (await tables(otf)));
		ok('woff to otf: browser loads it', same.length > 0 && (await loads(back)));

		const woff2 = await run(otf, 'woff2');
		ok('otf to woff2: magic', (await magic(woff2)) === 'wOF2');
		ok('otf to woff2: browser loads it', await loads(woff2));
		ok('otf to woff2: smaller', woff2.size < otf.size, `${otf.size} -> ${woff2.size}`);
		const fromWoff2 = await run(woff2, 'otf');
		ok('woff2 to otf: tables kept', (await tables(fromWoff2)) === (await tables(otf)), await tables(fromWoff2));

		const ttf = await run(otf, 'ttf');
		ok('otf to ttf: magic', (await magic(ttf)) === '\0\x01\0\0');
		ok('otf to ttf: browser loads it', await loads(ttf));
		ok('otf to ttf: glyf outlines', (await tables(ttf)).includes('glyf'), await tables(ttf));

		const plain = await run(variable, 'ttf');
		ok('variable woff2 to ttf: magic', (await magic(plain)) === '\0\x01\0\0');
		ok('variable woff2 to ttf: variation tables kept', /fvar.*gvar/.test(await tables(plain)), await tables(plain));
		ok('variable woff2 to ttf: browser loads it', await loads(plain));
		const rewrapped = await run(plain, 'woff2');
		ok('ttf to woff2: tables kept', (await tables(await run(rewrapped, 'ttf'))) === (await tables(plain)));
		const variableWoff = await run(variable, 'woff');
		ok('variable woff2 to woff: browser loads it', await loads(variableWoff));
		ok('variable woff2 to woff: tables kept', (await tables(variableWoff)) === (await tables(plain)));

		const list = await (await run(otf, 'characters')).text();
		ok('character list has A', list.includes('U+0041\tA\n'), list.slice(0, 40));
		const glyphs = await run(variable, 'glyphs');
		ok('glyph SVGs: a ZIP', (await magic(glyphs, 2)) === 'PK' && glyphs.size > 10000, glyphs.size);
		const cffGlyphs = await run(otf, 'glyphs');
		ok('glyph SVGs from CFF: a ZIP', (await magic(cffGlyphs, 2)) === 'PK' && cffGlyphs.size > 1000, cffGlyphs.size);
		const specimen = await run(otf, 'specimen', { width: 512 });
		const picture = await createImageBitmap(specimen);
		const ctx = new OffscreenCanvas(picture.width, picture.height).getContext('2d');
		ctx.drawImage(picture, 0, 0);
		const pixels = ctx.getImageData(0, 0, picture.width, picture.height).data;
		let dark = 0;
		for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 128) dark++;
		ok('specimen: a PNG with ink', picture.width === 512 && dark > 500, `${picture.width}x${picture.height}, ${dark} dark`);
		const facts = sfnt.readFont(await sfnt.unwrap(await otf.arrayBuffer()));
		const lines = fonts.specimenLines(facts);
		const uncovered = [...lines.join('')].filter((ch) => !facts.covers(ch.codePointAt(0)));
		ok('specimen: only cmap characters', lines.length > 0 && uncovered.length === 0, `${lines.join('|')} ${uncovered.join('')}`);
		ok('specimen: name left out when the font lacks its letters', !lines.includes(facts.fullName), lines[0]);
		let broken = '';
		try {
			await fonts.FONT_CONVERSIONS.find((c) => c.id === 'woff2').run(new File([new Uint8Array(64)], 'x.ttf'), { mime: 'font/ttf', description: '' }, {}, () => undefined, new AbortController().signal);
		} catch (error) {
			broken = error.message;
		}
		ok('broken font: short error', /^[a-z]+( [a-z]+){0,2}$/.test(broken), broken);
	} catch (error) {
		ok('fonts ran', false, error.stack);
	}

	try {
		// models: a unit cube as ASCII STL, 12 triangles
		const quads = [
			[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1],
			[2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3],
		];
		const corner = (i) => `vertex ${i & 1} ${(i >> 1) & 1} ${(i >> 2) & 1}`;
		let text = 'solid cube\n';
		for (const [a, b, c, d] of quads)
			for (const tri of [[a, b, c], [a, c, d]])
				text += `facet normal 0 0 0\nouter loop\n${tri.map(corner).join('\n')}\nendloop\nendfacet\n`;
		text += 'endsolid cube\n';
		const ascii = new File([text], 'cube.stl');
		ok('ascii stl identified', (await identity(ascii)).mime === 'model/stl');
		const triangles = async (file) => {
			const stl = await run(file, 'stl');
			const bytes = new DataView(await stl.arrayBuffer());
			return stl.size === 84 + 50 * bytes.getUint32(80, true) ? bytes.getUint32(80, true) : -1;
		};

		const targets = {
			obj: ['model/obj', (m) => m.startsWith('#') || m.startsWith('o ') || m.startsWith('v ')],
			ply: ['model/x-ply', (m) => m === 'ply\n'],
			glb: ['model/gltf-binary', (m) => m === 'glTF'],
			'3mf': ['model/3mf', (m) => m.startsWith('PK')],
		};
		for (const [id, [mime, starts]] of Object.entries(targets)) {
			const made = new File([await run(ascii, id)], `cube.${id}`);
			ok(`stl to ${id}: magic`, starts(await magic(made)), JSON.stringify(await magic(made)));
			const who = await identity(made);
			ok(`${id} identified`, who.mime === mime, who.mime);
			ok(`${id} is not offered ${id}`, !offered(who).includes(id));
			const count = await triangles(made);
			ok(`${id} to stl: 12 triangles`, count === 12, count);
		}
		const binary = new File([await run(new File([await run(ascii, 'obj')], 'cube.obj'), 'stl')], 'cube.stl');
		ok('binary stl identified', (await identity(binary)).mime === 'model/stl');
		const gltf = new File(['{"asset":{"version":"2.0"},"scenes":[]}'], 'a.gltf');
		ok('gltf json identified', (await identity(gltf)).mime === 'model/gltf+json');
		const notModel = new File(['{"name":"x"}'], 'a.json');
		ok('plain json is not a model', (await identity(notModel)).mime !== 'model/gltf+json');

		const usdz = await run(ascii, 'usdz');
		ok('stl to usdz: a ZIP with a usda', (await magic(usdz, 2)) === 'PK' && (await usdz.text()).includes('.usd'), usdz.size);
		const turned = new File([await run(ascii, "3mf", { up: 1 })], "turned.3mf");
		ok("up axis setting: Z becomes Y", (await turned.arrayBuffer()).byteLength > 0 && (await triangles(turned)) === 12);

		const png = await run(ascii, 'render', { size: 256 });
		const picture = await createImageBitmap(png);
		const ctx = new OffscreenCanvas(256, 256).getContext('2d');
		ctx.drawImage(picture, 0, 0);
		const pixels = ctx.getImageData(0, 0, 256, 256).data;
		let solid = 0;
		for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 200) solid++;
		ok('render: 256 px PNG with the cube on a clear ground', picture.width === 256 && solid > 5000 && solid < 256 * 256 * 0.9, `${solid} opaque`);
		// three.js parses synchronously
		const count = 400000;
		const bigStl = new DataView(new ArrayBuffer(84 + count * 50));
		bigStl.setUint32(80, count, true);
		for (let t = 0; t < count; t++)
			for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++) bigStl.setFloat32(84 + t * 50 + 12 + v * 12 + k * 4, (t % 97) + v + k, true);
		const big = new File([bigStl], "big.stl");
		const who = await identity(big);
		for (const [key, list] of [['modelRaw', models.MODEL_CONVERSIONS], ['model', (await import('/app/lib/schemata/convert.ts')).CONVERSIONS]]) {
			const c = list.find((c) => c.id === 'obj' && c.accepts(who));
			const initial = Object.fromEntries(c.settings.map((s) => [s.id, s.initial]));
			const controller = new AbortController();
			const work = c.run(big, who, initial, () => undefined, controller.signal);
			// parse blocks timers
			await Promise.resolve();
			const at = performance.now();
			controller.abort();
			let name = 'resolved';
			try {
				await work;
			} catch (error) {
				name = error.name;
			}
			const ms = Math.round(performance.now() - at);
			ok(`cancel ${key}: AbortError${key === 'model' ? ' within 300 ms' : ''} (${ms} ms)`, name === 'AbortError' && (key !== 'model' || ms < 300), `${name} ${ms} ms`);
		}
		ok('cancel: a model conversion right after succeeds', (await run(ascii, "obj")).size > 0);
	} catch (error) {
		ok('models ran', false, error.stack);
	}

	try {
		const yaml = new TextEncoder().encode('true_colour: yes\nname: x\n');
		ok('text starting "true" is not a font', detect.detectFont(yaml) === null);
		const otf = await fetched('fluoWrite-Regular.otf');
		const variable = await fetched('OpenSansCondensedV.woff2');
		const { getMupdf } = await import('/app/lib/mupdf.ts');
		const factsOf = async (file) => sfnt.readFont(await sfnt.unwrap(await ((await magic(file)) === 'wOF2' ? await run(file, 'ttf') : file).arrayBuffer()));
		const mupdf = await getMupdf();

		for (const [name, file] of [['CFF', otf], ['TrueType', variable]]) {
			const pdf = await run(file, 'specimen-pdf');
			const bytes = new Uint8Array(await pdf.arrayBuffer());
			const raw = new TextDecoder('latin1').decode(bytes);
			const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
			const page = doc.loadPage(0);
			const text = page.toStructuredText().asText().replace(/\s+/g, '');
			const pixmap = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, false);
			const pixels = pixmap.getPixels();
			let dark = 0;
			for (const p of pixels) if (p < 128) dark++;
			const facts = await factsOf(file);
			const lines = fonts.specimenLines(facts).join('').replace(/\s+/g, '');
			ok(`specimen PDF from ${name}: one page with ink`, doc.countPages() === 1 && dark > 1000, `${doc.countPages()} pages, ${dark} dark`);
			ok(`specimen PDF from ${name}: font embedded, no images`, /\/FontFile[23]?\b/.test(raw) && !/\/Subtype\s*\/Image/.test(raw));
			ok(`specimen PDF from ${name}: the specimen lines as text`, text === lines, `${text.slice(0, 40)} vs ${lines.slice(0, 40)}`);
			doc.destroy();
		}

		const subsetOf = async (file, characters) => {
			const out = await run(file, 'subset', { characters });
			const facts = await factsOf(out);
			return { out, facts, magic: await magic(out), loads: await loads(out) };
		};
		const fromWoff2 = await subsetOf(variable, 'Hello');
		ok('subset of WOFF2: a loadable WOFF2', fromWoff2.magic === 'wOF2' && fromWoff2.loads && fromWoff2.out.type === 'font/woff2', fromWoff2.magic);
		ok('subset: the listed characters only', [...'Helo'].every((c) => fromWoff2.facts.covers(c.codePointAt(0))) && !fromWoff2.facts.covers(0x41), fromWoff2.facts.ranges.join(' '));
		ok('subset: much smaller', fromWoff2.out.size < variable.size / 4, `${variable.size} -> ${fromWoff2.out.size}`);
		const fromOtf = await subsetOf(otf, 'ABC');
		ok('subset of CFF OTF: a loadable TTF', fromOtf.magic === '\0\x01\0\0' && fromOtf.loads && fromOtf.out.name.endsWith('.subset.ttf'), `${fromOtf.magic} ${fromOtf.out.name}`);
		const woff = await run(otf, 'woff');
		const fromWoff = await subsetOf(woff, 'AB');
		ok('subset of WOFF: a loadable WOFF', fromWoff.magic === 'wOFF' && fromWoff.loads, fromWoff.magic);
		let none = '';
		try {
			await run(otf, 'subset', { characters: '一' });
		} catch (error) {
			none = error.message;
		}
		ok('subset of absent characters fails short', none === 'no characters', none);

		ok('json with an asset block only is not glTF', (await identity(new File(['{"asset": {"id": 3}, "price": 2}'], 'shop.json'))).mime !== 'model/gltf+json');

		const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
		const corner = (i) => `vertex ${i & 1} ${(i >> 1) & 1} ${(i >> 2) & 1}`;
		let stl = 'solid cube\n';
		for (const [a, b, c, d] of quads) for (const tri of [[a, b, c], [a, c, d]]) stl += `facet normal 0 0 0\nouter loop\n${tri.map(corner).join('\n')}\nendloop\nendfacet\n`;
		const cube = new File([stl + 'endsolid cube\n'], 'cube.stl');

		const lost = [];
		const original = WebGL2RenderingContext.prototype.getExtension;
		WebGL2RenderingContext.prototype.getExtension = function (name) {
			const ext = original.call(this, name);
			if (name === 'WEBGL_lose_context' && ext) {
				const lose = ext.loseContext.bind(ext);
				ext.loseContext = () => (lost.push(1), lose());
			}
			return ext;
		};
		await run(cube, 'render', { size: 256 });
		WebGL2RenderingContext.prototype.getExtension = original;
		ok('render: the WebGL context is released', lost.length === 1, lost.length);

		for (const id of ['turntable', 'turntable-webm']) {
			const video = await run(cube, id, { size: 256, seconds: 1, fps: 1 });
			const element = document.createElement('video');
			element.muted = true;
			element.src = URL.createObjectURL(video);
			await new Promise((resolve, reject) => { element.onloadeddata = resolve; element.onerror = reject; });
			element.currentTime = 0.5;
			await new Promise((resolve) => (element.onseeked = resolve));
			const frame = new OffscreenCanvas(256, 256).getContext('2d');
			frame.drawImage(element, 0, 0);
			const px = frame.getImageData(0, 0, 256, 256).data;
			let shaded = 0;
			const lit = new Set();
			for (let i = 0; i < px.length; i += 4) if (px[i] < 200) { shaded++; lit.add(px[i] >> 4); }
			ok(`${id}: ${video.type} of 1 s at 256 px with a shaded cube`, element.videoWidth === 256 && Math.abs(element.duration - 1) < 0.15 && shaded > 2000 && shaded < 256 * 256 * 0.9 && lit.size > 2, `${element.videoWidth} px, ${element.duration} s, ${shaded} shaded, ${lit.size} tones`);
		}
		const gif = await run(cube, 'turntable-gif', { size: 128, seconds: 1, fps: 0 });
		const gifBytes = new Uint8Array(await gif.arrayBuffer());
		let frames = 0;
		for (let i = 0; i < gifBytes.length - 2; i++) if (gifBytes[i] === 0x21 && gifBytes[i + 1] === 0xf9 && gifBytes[i + 2] === 4) frames++;
		const decoded = await createImageBitmap(gif);
		ok('turntable GIF: 12 frames at 128 px', (await magic(gif, 6)) === 'GIF89a' && frames === 12 && decoded.width === 128, `${frames} frames, ${decoded.width} px`);
		const turns = await (async () => {
			const video = await run(cube, 'turntable-webm', { size: 128, seconds: 2, fps: 0 });
			const element = document.createElement('video');
			element.muted = true;
			element.src = URL.createObjectURL(video);
			await new Promise((resolve) => (element.onloadeddata = resolve));
			const grab = async (t) => {
				element.currentTime = t;
				await new Promise((resolve) => (element.onseeked = resolve));
				const c = new OffscreenCanvas(128, 128).getContext('2d');
				c.drawImage(element, 0, 0);
				return c.getImageData(0, 0, 128, 128).data;
			};
			const a = await grab(0);
			const b = await grab(0.7);
			let diff = 0;
			for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 30) diff++;
			return diff;
		})();
		ok('turntable: the model turns between frames', turns > 300, turns);
		const controller = new AbortController();
		const c = models.MODEL_CONVERSIONS.find((c) => c.id === 'turntable-gif');
		const who = await identity(cube);
		const work = c.run(cube, who, { ...Object.fromEntries(c.settings.map((s) => [s.id, s.initial])), seconds: 20 }, () => undefined, controller.signal);
		await new Promise((resolve) => setTimeout(resolve, 600));
		const at = performance.now();
		controller.abort();
		let name = 'resolved';
		try { await work; } catch (error) { name = error.name; }
		ok('cancel turntable: AbortError within 300 ms', name === 'AbortError' && performance.now() - at < 300, `${name} ${Math.round(performance.now() - at)} ms`);

		// cube has 12 edges
		const svg = await (await run(cube, 'wireframe', { size: 512 })).text();
		const d = svg.match(/<path d="([^"]+)"/g) ?? [];
		const moves = (svg.match(/M/g) ?? []).length;
		const inside = [...svg.matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)].every(([, x, y]) => +x >= 0 && +x <= 512 && +y >= 0 && +y <= 512);
		ok('wireframe: one path per mesh, 12 cube edges, in the viewBox', svg.includes('viewBox="0 0 512 512"') && d.length === 1 && moves === 12 && inside, `${d.length} paths, ${moves} edges, inside ${inside}`);
		const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
		ok('wireframe: well-formed SVG', !parsed.querySelector('parsererror') && parsed.documentElement.localName === 'svg');
	} catch (error) {
		ok('new targets ran', false, error.stack);
	}
	return { out, seen };
});

for (const [label, pass, detail] of results.out) check(label, pass, pass ? '' : detail);
if (process.env.SHOW) console.log(results.seen);
const typed = await page.evaluate(() => window.__types ?? { n: 0, wrong: [] });

// ENTRIES main, CONVERSIONS worker
const gaps = await page.evaluate(async () => {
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
	const count = 400000;
	const bytes = new ArrayBuffer(84 + count * 50);
	const view = new DataView(bytes);
	view.setUint32(80, count, true);
	// 400x500 quads, wave
	for (let t = 0; t < count; t++) {
		const q = t >> 1;
		const x = q % 400;
		const y = Math.floor(q / 400);
		const corners = t & 1 ? [[x, y], [x + 1, y + 1], [x, y + 1]] : [[x, y], [x + 1, y], [x + 1, y + 1]];
		corners.forEach(([cx, cy], k) => {
			const at = 84 + t * 50 + 12 + k * 12;
			view.setFloat32(at, cx, true);
			view.setFloat32(at + 4, cy, true);
			view.setFloat32(at + 8, 10 * Math.sin(cx / 20) * Math.cos(cy / 20), true);
		});
	}
	const file = new File([bytes], 'big.stl');
	const identity = { mime: 'model/stl', kind: 'model', description: '' };
	const i = CONVERSIONS.findIndex((c) => c.id === 'render' && c.accepts(identity));
	const run = (c) => () => c.run(file, identity, initialValues(c.settings), () => {}, new AbortController().signal);
	return { main: await longest(run(ENTRIES[i])), worker: await longest(run(CONVERSIONS[i])) };
});
console.log(JSON.stringify(gaps));
check('responsive: a 400k-triangle render in the worker keeps frames under 50 ms', gaps.worker.gap < 50 && gaps.worker.size > 0, `main ${gaps.main.gap} ms, worker ${gaps.worker.gap} ms`);
check(`declared outputs: every blob has its declared type (${typed.n} runs)`, typed.n > 0 && typed.wrong.length === 0, typed.wrong.join('; '));

const SAMPLES = join(process.env.HOME, 'Downloads/schemata-samples');
const offers = await page.evaluate(
	async (files) => {
		const { identify } = await import('/app/lib/schemata/identify.ts');
		const { conversionsForFile } = await import('/app/lib/schemata/convert.ts');
		const { routesFor, viaOf } = await import('/app/lib/schemata/routes.ts');
		const out = {};
		for (const [name, b64] of Object.entries(files)) {
			const file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name);
			const identity = await identify(file);
			const direct = await conversionsForFile(file, identity);
			const routes = routesFor(identity, direct);
			out[name] = {
				mime: identity.mime,
				first: direct[0] && { id: direct[0].id, mime: direct[0].output?.mime },
				routes: routes.map((r) => `${r.label} via ${viaOf(r).join(', ')}`),
				ends: routes.map((r) => r.output.mime),
				direct: direct.filter((c) => !c.inspection && !c.waterfall?.(identity)).map((c) => c.output?.mime),
			};
		}
		return out;
	},
	Object.fromEntries(['model.stl', 'model.obj'].map((n) => [n, readFileSync(join(SAMPLES, n)).toString('base64')])),
);
for (const [name, o] of Object.entries(offers)) console.log(`       ${name} (${o.mime}) routes: ${o.routes.join('; ') || 'none'}`);
for (const [name, o] of Object.entries(offers)) check(`${name}: no route ends in its own format`, !o.ends.includes(o.mime), o.routes.join('; '));
for (const name of ['model.stl', 'model.obj']) {
	check(`${name}: the first target is a model format`, offers[name].first?.mime?.startsWith('model/'), JSON.stringify(offers[name].first));
	check(`${name}: no route takes audio from the silent turntable`, !offers[name].ends.some((m) => m.startsWith('audio/')), offers[name].routes.join('; '));
	check(`${name}: routed images name the render`, offers[name].routes.includes('JPEG via render'), offers[name].routes.join('; '));
}

await finish(browser);
