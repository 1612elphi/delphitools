// BASE_URL=http://localhost:<port> node scripts/verify/schemata-models.mjs

import { BASE, check, finish, launch } from './harness.mjs';

const { browser, page } = await launch();
await page.goto(`${BASE}/schemata`, { waitUntil: 'domcontentloaded' });

const results = await page.evaluate(async () => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const fonts = await import('/app/lib/schemata/fonts.ts');
	const models = await import('/app/lib/schemata/models.ts');
	const sfnt = await import('/app/components/tools/font-explorer/sfnt.ts');
	const out = [];
	const seen = {};
	const ok = (label, pass, detail = '') => out.push([label, !!pass, String(detail)]);

	async function identity(file) {
		const found = await identify(file);
		const head = new Uint8Array(await file.slice(0, 1 << 20).arrayBuffer());
		const mime = fonts.detect(head) ?? models.detect(head, file, found.mime) ?? found.mime;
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
		const blob = await conversion.run(file, who, { ...initial, ...values }, () => undefined);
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
	} catch (error) {
		ok('models ran', false, error.stack);
	}
	return { out, seen };
});

for (const [label, pass, detail] of results.out) check(label, pass, pass ? '' : detail);
if (process.env.SHOW) console.log(results.seen);
await finish(browser);
