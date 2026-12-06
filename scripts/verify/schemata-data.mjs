// BASE_URL=http://localhost:<port> node scripts/verify/schemata-data.mjs

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE, check, finish, launch } from './harness.mjs';

// polyglots: needs magick and zip on PATH
const dir = mkdtempSync(join(tmpdir(), 'sch-poly-'));
const at = (name) => join(dir, name);
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'pipe', cwd: dir });
run('magick', '-size', '40x24', 'gradient:red-blue', at('a.png'));
run('magick', at('a.png'), at('a.jpg'));
run('magick', at('a.png'), at('a.gif'));
run('magick', at('a.png'), at('a.pdf'));
writeFileSync(at('note.txt'), 'hidden\n');
run('zip', '-q', at('a.zip'), 'note.txt');
const bytes = (name) => readFileSync(at(name));
const POLY = Object.fromEntries(
	Object.entries({
		'png-zip.png': ['a.png', 'a.zip'],
		'pdf-zip.pdf': ['a.pdf', 'a.zip'],
		'jpg-zip.jpg': ['a.jpg', 'a.zip'],
		'gif-zip.gif': ['a.gif', 'a.zip'],
		'png-jpg.png': ['a.png', 'a.jpg'],
		'jpg-jpg.jpg': ['a.jpg', 'a.jpg'],
		'plain.png': ['a.png'],
		'plain.zip': ['a.zip'],
	}).map(([name, parts]) => [name, Buffer.concat(parts.map(bytes)).toString('base64')]),
);
POLY['gif-pdf.gif'] = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(200), bytes('a.pdf')]).toString('base64');

const { browser, page } = await launch();
await page.goto(`${BASE}/schemata`, { waitUntil: 'domcontentloaded' });

// name, age and big columns, two rows; written by hyparquet-writer 0.11, uncompressed
const PARQUET =
	'UEFSMRUGFSAVJFwVBBUAFQQVABUEFQAAAAMDDjQDAAAAYWRhAwAAAGJvYhUGFRQVGFwVBBUAFQQVABUEFQAAAAMDCBwkAAAAKQAAABUGFSQVKFwVBBUAFQQVABUEFQAAAAMDEDwBAAAAAAAAAAIAAAAAAAAAFQQZTEgEcm9vdBUGABUMJQIYBG5hbWUlAAAVAiUCGANhZ2UAFQQlAhgDYmlnABYEGRwZPCYIHBUMGRUAGRgEbmFtZRUCFgQWShZOJgg8NgAoA2JvYhgDYWRhABkcFQYVABUCAAAAJlYcFQIZFQAZGANhZ2UVAhYEFj4WQiZWPDYAKAQpAAAAGAQkAAAAABkcFQYVABUCAAAAJpgBHBUEGRUAGRgDYmlnFQIWBBZOFlImmAE8NgAoCAIAAAAAAAAAGAgBAAAAAAAAAAAZHBUGFQAVAgAAABbWARYENuIBACgJaHlwYXJxdWV0GTwcAAAcAAAcAAAA9gAAAFBBUjE=';
// d/a.txt ("hello") and d/sub/b.txt ("world"), written by 7-Zip
const SEVEN_ZIP =
	'N3q8ryccAASZDlALfQAAAAAAAAAhAAAAAAAAADomseABAAtoZWxsbwp3b3JsZAoAAACBMweuD87ysgwHyEN/QbH6/duItu9sks0KiHn5UnuRo0BqDOuuNjD54TSBeaw6rMQZ5jmRBfjAwUbpMjh4DBPaSlLD79Bp0IDA6fkzleNIouMFu+1kOSnz31wFNLdYvXN4hL5tlpvTmYAAABcGEAEJbQAHCwEAASMDAQEFXQAQAAAMgKYKAahjdsIAAA==';
// [Content_Types].xml and word/document.xml, the two entries libmagic needs to report Word
const DOCX =
	'UEsDBBQAAAAIAEAZdV3muHRrXAAAAGIAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbBXMTQqAIBBA4auE+xxr0SJKL9EFRKYfylGcIer22fLxwZvcE6/mxsJHoll12ihnp+XNyE0V4lntInkE4LBj9KxTRqqyphK91CwbZB9OvyH0xgwQEgmStPI/FNgPUEsDBAoAAAAAAEAZdV0ByRrGBQAAAAUAAAARAAAAd29yZC9kb2N1bWVudC54bWw8dy8+ClBLAQIeAxQAAAAIAEAZdV3muHRrXAAAAGIAAAATAAAAAAAAAAEAAACkgQAAAABbQ29udGVudF9UeXBlc10ueG1sUEsBAh4DCgAAAAAAQBl1XQHJGsYFAAAABQAAABEAAAAAAAAAAQAAAKSBjQAAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAACAAIAgAAAAMEAAAAAAA==';
// "hello\n" by bzip2 1.0.8
const BZIP2 = 'QlpoOTFBWSZTWcHAgOIAAAFBAAAQAkSgADDNAMNGKZcXckU4UJDBwIDi';

const TEXTS = {
	json: '{"a":1,"b":[1,2,{"c":"x"}]}\n',
	rows: '[{"name":"ada","age":36},{"name":"bob, jr","age":41}]',
	yaml: 'name: ada\nage: 36\ntags:\n  - x\n  - y\n',
	toml: 'title = "x"\n\n[owner]\nname = "ada"\nage = 36\n',
	tomlRows: 'title = "x"\n\n[[people]]\nname = "ada"\n\n[[people]]\nname = "bob"\n',
	csv: 'name,age\nada,36\n"bob, jr",41\n',
	semicolon: 'name;age\nada;36\nbob;41\n',
	tab: 'name\tage\nada\t36\nbob\t41\n',
	xml: '<?xml version="1.0"?>\n<people><person id="1"><name>ada</name></person><person id="2"><name>bob</name></person></people>\n',
	bareXml: '<people><person id="1">ada</person></people>\n',
	srt: '1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n',
	vtt: 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello\n',
	ass: '[Script Info]\nScriptType: v4.00+\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\\i1}Hello{\\i0}, world\\Nagain\n',
	yamlMulti: 'a: 1\nb: x\n---\na: 2\nb: y\n',
	dupes: '[{"a":1,"A":2},{"a":3,"A":4}]',
	protoXml: '<r><__proto__>x</__proto__><toString>y</toString></r>\n',
	control: '{"a":"x\\u0001y"}\n',
	prose: 'This is a note.\nIt has two lines, and a comma.\nNothing else: really.\n',
};

const result = await page.evaluate(
	async (TEXTS, PARQUET, SEVEN_ZIP, DOCX, BZIP2) => {
		const { identify } = await import('/app/lib/schemata/identify.ts');
		const { DATA_CONVERSIONS } = await import(
			'/app/lib/schemata/data.ts'
		);
		const { ARCHIVE_CONVERSIONS } = await import(
			'/app/lib/schemata/archives.ts'
		);
		const { detect } = await import('/app/lib/schemata/data-text.ts');
		const { zipFiles } = await import('/app/lib/zip-files.ts');
		const stringsEntry = (await import('/app/lib/schemata/convert.ts')).CONVERSIONS.find((c) => c.id === 'strings');
		const all = [...DATA_CONVERSIONS, ...ARCHIVE_CONVERSIONS, stringsEntry];
		const bytesOf = (b64) =>
			Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

		async function identified(file) {
			const identity = await identify(file);
			const head = new Uint8Array(
				await file.slice(0, 1 << 20).arrayBuffer(),
			);
			return {
				...identity,
				libmagic: identity.mime,
				mime: detect(head, file, identity.mime) ?? identity.mime,
			};
		}

		// as the page offers
		async function offeredFor(file, identity) {
			const out = [];
			for (const c of all)
				if (c.accepts(identity) && (await Promise.resolve(c.check?.(file, identity) ?? true).catch(() => false)))
					out.push(c);
			return out;
		}

		async function convert(file, id, values = {}) {
			const identity = await identified(file);
			const conversion = (await offeredFor(file, identity)).find((c) => c.id === id);
			if (!conversion) return { error: `${id} not offered` };
			try {
				const blob = await conversion.run(
					file,
					identity,
					{
						...Object.fromEntries(
							conversion.settings.map((s) => [
								s.id,
								s.initial,
							]),
						),
						...values,
					},
					() => undefined,
					new AbortController().signal,
				);
				((t) => { t.n++; if (conversion.output && blob.type.split(';')[0].toLowerCase() !== conversion.output.mime) t.wrong.push(`${conversion.id}: ${blob.type}`); })((window.__types ??= { n: 0, wrong: [] }));
				return { blob, name: blob instanceof File ? blob.name : `out.${conversion.ext}` };
			} catch (error) {
				return { error: error.message };
			}
		}

		// jszip fills local sizes
		async function entries(blob) {
			const data = new DataView(await blob.arrayBuffer());
			const out = {};
			let at = 0;
			while (at + 30 < data.byteLength && data.getUint32(at, true) === 0x04034b50) {
				const method = data.getUint16(at + 8, true);
				const size = data.getUint32(at + 18, true);
				const nameLength = data.getUint16(at + 26, true);
				const start = at + 30 + nameLength + data.getUint16(at + 28, true);
				const name = new TextDecoder().decode(
					new Uint8Array(data.buffer, at + 30, nameLength),
				);
				const body = new Blob([new Uint8Array(data.buffer, start, size)]);
				out[name] = method
					? await new Response(
							body.stream().pipeThrough(new DecompressionStream('deflate-raw')),
						).text()
					: await body.text();
				at = start + size;
			}
			return out;
		}

		function tar(files) {
			const blocks = [];
			for (const [name, text] of Object.entries(files)) {
				const body = new TextEncoder().encode(text);
				const header = new Uint8Array(512);
				const put = (at, s) => header.set(new TextEncoder().encode(s), at);
				put(0, name);
				put(100, '0000644\0');
				put(108, '0000000\0');
				put(116, '0000000\0');
				put(124, body.length.toString(8).padStart(11, '0') + '\0');
				put(136, '00000000000\0');
				put(148, '        ');
				put(156, '0');
				put(257, 'ustar\x0000');
				const sum = header.reduce((a, b) => a + b, 0);
				put(148, sum.toString(8).padStart(6, '0') + '\0 ');
				const padded = new Uint8Array(Math.ceil(body.length / 512) * 512);
				padded.set(body);
				blocks.push(header, padded);
			}
			blocks.push(new Uint8Array(1024));
			return new Blob(blocks);
		}

		const gzip = (blob) =>
			new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();

		const out = { mimes: {}, offered: {}, texts: {}, errors: {}, zips: {}, names: {} };
		const textFile = (key) => new File([TEXTS[key]], `${key}.txt`);
		for (const key of Object.keys(TEXTS)) {
			const identity = await identified(textFile(key));
			out.mimes[key] = identity.mime;
			out.offered[key] = (await offeredFor(textFile(key), identity)).map((c) => c.id);
		}
		// a head that ends mid-document, as identify passes for a file over 1 MiB
		const cut = new TextEncoder().encode('{"rows": [{"a": 1}, {"a"');
		out.mimes.cutJson = detect(cut, { size: 1 << 30 }, 'text/plain');

		async function text(label, file, id, values) {
			const result = await convert(file, id, values);
			if (result.error) out.errors[label] = result.error;
			else out.texts[label] = await result.blob.text();
			return result.blob;
		}

		await text('json>yaml', textFile('json'), 'yaml');
		await text('json>toml', textFile('json'), 'toml');
		await text('json>xml', textFile('json'), 'xml');
		await text('json>csv', textFile('json'), 'csv');
		await text('rows>toml', textFile('rows'), 'toml');
		await text('csv>toml', textFile('csv'), 'toml');
		await text('tomlRows>csv', textFile('tomlRows'), 'csv');
		await text('rows>csv', textFile('rows'), 'csv');
		await text('rows>csv;', textFile('rows'), 'csv', { delimiter: 1 });
		await text('rows>md', textFile('rows'), 'md-table');
		await text('rows>html', textFile('rows'), 'html-table');
		await text('yaml>json', textFile('yaml'), 'json', { indent: 3 });
		await text('toml>json', textFile('toml'), 'json', { indent: 3 });
		await text('csv>json', textFile('csv'), 'json', { indent: 3 });
		await text('semicolon>json', textFile('semicolon'), 'json', { indent: 3 });
		await text('tab>json', textFile('tab'), 'json', { indent: 3 });
		await text('xml>json', textFile('xml'), 'json', { indent: 3 });
		await text('xml>csv', textFile('xml'), 'csv');
		await text('bareXml>yaml', textFile('bareXml'), 'yaml');
		await text('yamlMulti>json', textFile('yamlMulti'), 'json', { indent: 3 });
		await text('protoXml>json', textFile('protoXml'), 'json', { indent: 3 });
		await text('control>xml', textFile('control'), 'xml');
		const dupes = await text('dupes>sqlite', textFile('dupes'), 'sqlite');
		if (dupes) await text('dupes>sql', new File([dupes], 'dupes.sqlite'), 'sql');

		const database = await text('csv>sqlite', textFile('csv'), 'sqlite');
		if (database) {
			const file = new File([database], 'people.bin');
			out.mimes.sqlite = (await identified(file)).mime;
			await text('sqlite>json', file, 'json', { indent: 3 });
			await text('sqlite>sql', file, 'sql');
			const zip = await convert(file, 'csv-zip');
			out.zips.sqlite = zip.error ?? (await entries(zip.blob));
			out.offered.sqlite = (await offeredFor(file, { mime: out.mimes.sqlite })).map((c) => c.id);
		}

		const parquet = new File([bytesOf(PARQUET)], 'p.bin');
		out.mimes.parquet = (await identified(parquet)).mime;
		await text('parquet>json', parquet, 'json', { indent: 3 });
		await text('parquet>csv', parquet, 'csv');

		await text('srt>vtt', textFile('srt'), 'vtt');
		await text('vtt>srt', textFile('vtt'), 'srt');
		await text('ass>srt', textFile('ass'), 'srt');
		await text('srt>ass', textFile('srt'), 'ass');

		const strings = new File(
			[Uint8Array.from([0, 1, 72, 101, 108, 108, 111, 0, 97, 98, 255, 119, 111, 114, 108, 100])],
			's.bin',
		);
		await text('strings', strings, 'strings');
		await text('strings 2', strings, 'strings', { min: 2 });

		const tree = { 'd/a.txt': 'hello\n', 'd/sub/b.txt': 'world\n' };
		const archives = {
			tar: tar(tree),
			'tar.gz': await gzip(tar(tree)),
			gz: await gzip(new Blob(['hello\n'])),
			'7z': new Blob([bytesOf(SEVEN_ZIP)]),
			docx: new Blob([bytesOf(DOCX)]),
			bz2: new Blob([bytesOf(BZIP2)]),
			one: tar({ 'x/only.txt': 'only\n' }),
		};
		for (const [key, blob] of Object.entries(archives)) {
			const file = new File([blob], `in.txt.${key}`);
			const identity = await identified(file);
			out.mimes[key] = identity.mime;
			out.offered[key] = (await offeredFor(file, identity)).map((c) => c.id);
			const zip = await convert(file, 'zip');
			out.zips[key] = zip.error ?? (await entries(zip.blob));
			out.names[key] = zip.name;
			const inner = await convert(file, 'inner');
			out.texts[`${key} inner`] = inner.error ?? `${inner.name}: ${await inner.blob.text()}`;
		}
		await text('7z files', new File([archives['7z']], 'a.7z'), 'files');
		const evil = new File([tar({ 'constructor/assign': 'x\n', '__proto__/toString': 'y\n' })], 'evil.tar');
		await text('evil files', evil, 'files');
		out.zips.evil = await convert(evil, 'zip').then((zip) => zip.error ?? entries(zip.blob));
		out.evil = [typeof Object.assign, Object.prototype.toString.call([])];

		const zipIn = new File([await zipFiles([{ name: 'd/a.txt', blob: new Blob(['hello\n']) }, { name: 'b.txt', blob: new Blob(['world\n']) }])], 'pack.zip');
		out.offered.zip = (await offeredFor(zipIn, await identified(zipIn))).map((c) => c.id);
		await text('zip files', zipIn, 'files');
		const tgz = await convert(zipIn, 'tar-gz');
		out.names.tgz = tgz.name ?? tgz.error;
		if (tgz.blob) {
			const back = await convert(new File([tgz.blob], tgz.name), 'zip');
			out.zips.roundTrip = back.error ?? (await entries(back.blob));
			out.names.roundTrip = back.name;
		}
		return out;
	},
	TEXTS,
	PARQUET,
	SEVEN_ZIP,
	DOCX,
	BZIP2,
);

const poly = await page.evaluate(async (POLY) => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const { ARCHIVE_CONVERSIONS } = await import('/app/lib/schemata/archives.ts');
	const hidden = ARCHIVE_CONVERSIONS.find((c) => c.id === 'hidden');
	const fileOf = (name) => new File([Uint8Array.from(atob(POLY[name]), (c) => c.charCodeAt(0))], name);
	const base64 = async (blob) => btoa(Array.from(new Uint8Array(await blob.arrayBuffer()), (b) => String.fromCharCode(b)).join(''));
	const out = { parts: {}, hidden: {}, ms: {} };
	for (const name of Object.keys(POLY)) {
		const file = fileOf(name);
		const identity = await identify(file);
		out.parts[name] = identity.also.map((p) => `${p.mime}@${p.offset}+${p.length}`).join(' ');
		if (!hidden.accepts(identity)) continue;
		const blob = await hidden.run(file, identity, {}, () => {}, new AbortController().signal);
		out.hidden[name] = { name: blob.name, type: blob.type, b64: await base64(blob) };
	}
	const zeros = new Uint8Array(60 << 20);
	const jpg = new Uint8Array(await fileOf('jpg-zip.jpg').arrayBuffer());
	const sos = jpg.findLastIndex((b, i) => b === 0xff && jpg[i + 1] === 0xda);
	const sosEnd = sos + 2 + ((jpg[sos + 2] << 8) | jpg[sos + 3]);
	const big = {
		'big.jpg': [jpg.subarray(0, sosEnd), zeros, Uint8Array.of(0xff, 0xd9)],
		'big.png': [fileOf('plain.png'), zeros],
		'big.pdf': [fileOf('gif-pdf.gif').slice(206), zeros, fileOf('plain.zip')],
	};
	for (const [name, parts] of Object.entries(big)) {
		const file = new File(parts, name);
		await identify(file);
		const started = performance.now();
		const identity = await identify(file);
		out.ms[name] = Math.round(performance.now() - started);
		out.parts[name] = identity.also.map((p) => p.mime).join(' ');
	}
	return out;
}, POLY);
const hybrid = await page.evaluate(async (zip64) => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const { ARCHIVE_CONVERSIONS } = await import('/app/lib/schemata/archives.ts');
	const { getMupdf } = await import('/app/lib/mupdf.ts');
	const { attachHybrid } = await import('/app/lib/errata/write/hybrid.ts');
	const { openAta, saveAta } = await import('/app/lib/errata/write/ata.ts');
	const { newDoc } = await import('/app/lib/errata/write/model.ts');
	const mupdf = await getMupdf();
	const hidden = ARCHIVE_CONVERSIONS.find((c) => c.id === 'hidden');
	// as exportWritePdf saves
	const pdfWith = async (attach, options = 'compress,garbage') => {
		const pdf = new mupdf.PDFDocument();
		pdf.insertPage(-1, pdf.addPage([0, 0, 200, 200], 0, {}, 'BT ET'));
		await attach(pdf);
		return pdf.saveToBuffer(options).asUint8Array().slice();
	};
	const hybridPdf = await pdfWith((pdf) => attachHybrid(pdf, newDoc('Hybrid')));
	// uncompressed: eocd in body
	const rawPdf = await pdfWith((pdf) => attachHybrid(pdf, newDoc('Raw')), 'garbage');
	const plainPdf = await pdfWith((pdf) => {
		const now = new Date();
		pdf.insertEmbeddedFile('a.txt', pdf.addEmbeddedFile('a.txt', 'text/plain', new TextEncoder().encode('attached'), now, now, true));
	});
	const zip = Uint8Array.from(atob(zip64), (c) => c.charCodeAt(0));
	const files = {
		'hybrid.pdf': new File([hybridPdf], 'hybrid.pdf'),
		'plain.pdf': new File([plainPdf], 'plain.pdf'),
		'hybrid-zip.pdf': new File([hybridPdf, zip], 'hybrid-zip.pdf'),
		'hybrid-raw.pdf': new File([rawPdf], 'hybrid-raw.pdf'),
		'doc.ata': new File([saveAta(newDoc('Alone'))], 'doc.ata'),
	};
	const out = { parts: {}, labels: {}, offered: {} };
	for (const [name, file] of Object.entries(files)) {
		const identity = await identify(file);
		out.parts[name] = identity.also.map((p) => p.label);
		out.labels[name] = `${identity.label}|${identity.short}|${identity.mime}`;
		out.offered[name] = ARCHIVE_CONVERSIONS.filter((c) => c.accepts(identity)).map((c) => c.id);
		if (name === 'hybrid-raw.pdf') out.rawHasZip = new TextDecoder('latin1').decode(rawPdf).includes('PK\x05\x06');
		if (name === 'hybrid.pdf') {
			const blob = await hidden.run(file, identity, {}, () => {}, new AbortController().signal);
			out.hidden = { name: blob.name, type: blob.type };
			try {
				out.hidden.opened = openAta(new Uint8Array(await blob.arrayBuffer())).name;
			} catch (error) {
				out.hidden.opened = `error ${error.message}`;
			}
		}
	}
	const random = new Uint8Array(60 << 20);
	for (let at = 0; at < random.length; at += 65536) crypto.getRandomValues(random.subarray(at, at + 65536));
	const head = hybridPdf.subarray(0, hybridPdf.indexOf(10) + 1);
	out.ms = {};
	for (const [name, parts] of Object.entries({ 'big-hybrid.pdf': [head, random, hybridPdf], 'big-plain.pdf': [plainPdf, random] })) {
		const file = new File(parts, name);
		await identify(file);
		const started = performance.now();
		const identity = await identify(file);
		out.ms[name] = Math.round(performance.now() - started);
		out.parts[name] = identity.also.map((p) => p.label);
	}
	return out;
}, bytes('a.zip').toString('base64'));
console.log(JSON.stringify(hybrid));
check('errata: a hybrid PDF reports one finding, the Errata document', JSON.stringify(hybrid.parts['hybrid.pdf']) === '["Errata document"]', JSON.stringify(hybrid.parts['hybrid.pdf']));
check('errata: Hidden file is the .ata and openAta accepts it', hybrid.hidden?.name === 'hybrid.ata' && hybrid.hidden.type === 'application/x-errata-document' && hybrid.hidden.opened === 'Hybrid', JSON.stringify(hybrid.hidden));
check('errata: a PDF with an ordinary attachment reports nothing', hybrid.parts['plain.pdf'].length === 0 && !hybrid.offered['plain.pdf'].includes('hidden'), JSON.stringify(hybrid.parts['plain.pdf']));
check('errata: a hybrid PDF with a ZIP after %%EOF reports both', JSON.stringify(hybrid.parts['hybrid-zip.pdf']) === '["Errata document","ZIP archive"]', JSON.stringify(hybrid.parts['hybrid-zip.pdf']));
check('errata: a raw hybrid holds a ZIP EOCD in its body, and only the Errata document is reported', hybrid.rawHasZip && JSON.stringify(hybrid.parts['hybrid-raw.pdf']) === '["Errata document"]', `${hybrid.rawHasZip} ${JSON.stringify(hybrid.parts['hybrid-raw.pdf'])}`);
check('errata: a standalone .ata is an Errata document', hybrid.labels['doc.ata'] === 'Errata document|ATA|application/x-errata-document', hybrid.labels['doc.ata']);
check('errata: a standalone .ata gets the ZIP-based targets only', hybrid.offered['doc.ata'].join() === 'zip,files', hybrid.offered['doc.ata'].join());
check('errata: a 60 MB hybrid PDF scanned to its end is found', JSON.stringify(hybrid.parts['big-hybrid.pdf']) === '["Errata document"]', JSON.stringify(hybrid.parts['big-hybrid.pdf']));
for (const [name, ms] of Object.entries(hybrid.ms)) check(`errata: identify a 60 MB ${name} in 400 ms`, ms < 400, `${ms} ms`);

const zipSize = bytes('a.zip').length;
const offsets = { png: bytes('a.png').length, jpg: bytes('a.jpg').length, pdf: bytes('a.pdf').length, gif: bytes('a.gif').length };
check('polyglot: PNG then ZIP', poly.parts['png-zip.png'] === `application/zip@${offsets.png}+${zipSize}`, poly.parts['png-zip.png']);
check('polyglot: PDF then ZIP', poly.parts['pdf-zip.pdf'] === `application/zip@${offsets.pdf}+${zipSize}`, poly.parts['pdf-zip.pdf']);
check('polyglot: JPEG then ZIP', poly.parts['jpg-zip.jpg'] === `application/zip@${offsets.jpg}+${zipSize}`, poly.parts['jpg-zip.jpg']);
check('polyglot: GIF then ZIP', poly.parts['gif-zip.gif'] === `application/zip@${offsets.gif}+${zipSize}`, poly.parts['gif-zip.gif']);
check('polyglot: PNG then JPEG', poly.parts['png-jpg.png'] === `image/jpeg@${offsets.png}+${offsets.jpg}`, poly.parts['png-jpg.png']);
check('polyglot: a PDF header after a GIF head', poly.parts['gif-pdf.gif'] === `application/pdf@206+${offsets.pdf}`, poly.parts['gif-pdf.gif']);
check('polyglot: a JPEG after a JPEG (a gain map) is not hidden', poly.parts['jpg-jpg.jpg'] === '', poly.parts['jpg-jpg.jpg']);
check('polyglot: plain PNG and ZIP hide nothing', poly.parts['plain.png'] === '' && poly.parts['plain.zip'] === '' && !poly.hidden['plain.zip']);
for (const name of ['png-zip.png', 'pdf-zip.pdf', 'jpg-zip.jpg', 'gif-zip.gif']) {
	const h = poly.hidden[name];
	const path = at(`out-${h.name}`);
	writeFileSync(path, Buffer.from(h.b64, 'base64'));
	let tested = '';
	try {
		tested = execFileSync('unzip', ['-t', path], { stdio: 'pipe' }).toString();
	} catch (error) {
		tested = String(error.stdout ?? error);
	}
	check(`hidden file of ${name}: a ZIP unzip -t passes`, h.type === 'application/zip' && h.name === `${name.split('.')[0]}.zip` && tested.includes('No errors detected') && !tested.includes('extra bytes'), `${h.name} ${tested.trim().split('\n').pop()}`);
}
const hiddenJpg = poly.hidden['png-jpg.png'];
check('hidden file of a PNG then JPEG is the JPEG', hiddenJpg?.name === 'png-jpg.jpg' && Buffer.from(hiddenJpg.b64, 'base64').equals(bytes('a.jpg')), hiddenJpg?.name);
const hiddenPdf = poly.hidden['gif-pdf.gif'];
check('hidden file of a GIF then PDF is the PDF', hiddenPdf?.name === 'gif-pdf.pdf' && Buffer.from(hiddenPdf.b64, 'base64').equals(bytes('a.pdf')), hiddenPdf?.name);
for (const [name, ms] of Object.entries(poly.ms)) check(`polyglot: identify a 60 MB ${name} in 400 ms`, ms < 400, `${ms} ms, ${poly.parts[name] || 'none'}`);
check('polyglot: the 60 MB PDF still finds its ZIP', poly.parts['big.pdf'] === 'application/zip', poly.parts['big.pdf']);

const { mimes, offered, texts, errors, zips, names } = result;
const same = (label, actual, expected) =>
	check(label, actual === expected, JSON.stringify(actual));
const json = (label, expected) =>
	same(label, texts[label], `${JSON.stringify(expected)}\n`);
const people = [
	{ name: 'ada', age: 36 },
	{ name: 'bob', age: 41 },
];

same('JSON identified', mimes.json, 'application/json');
same('YAML identified', mimes.yaml, 'application/yaml');
same('TOML identified', mimes.toml, 'application/toml');
same('CSV identified', mimes.csv, 'text/csv');
same('semicolon CSV identified', mimes.semicolon, 'text/csv');
same('tab CSV identified', mimes.tab, 'text/csv');
check('XML identified', mimes.xml.endsWith('/xml'), mimes.xml);
same('XML without a declaration identified', mimes.bareXml, 'application/xml');
same('SRT identified', mimes.srt, 'application/x-subrip');
same('VTT identified', mimes.vtt, 'text/vtt');
same('ASS identified', mimes.ass, 'text/x-ass');
same('prose stays plain text', mimes.prose, 'text/plain');
same('prose gets strings only', offered.prose.join(), 'strings');
same('a JSON head cut mid-document is JSON', mimes.cutJson, 'application/json');
check('JSON is not offered JSON', !offered.json.includes('json'), offered.json.join());
same('SQLite identified', mimes.sqlite, 'application/vnd.sqlite3');
same('SQLite of one table offers every target', offered.sqlite?.join(), 'json,yaml,toml,csv,xml,md-table,html-table,sql,csv-zip,strings');
same('Parquet identified', mimes.parquet, 'application/vnd.apache.parquet');

same('JSON to YAML', texts['json>yaml'], 'a: 1\nb:\n  - 1\n  - 2\n  - c: x\n');
same('JSON to TOML', texts['json>toml'], 'a = 1\nb = [ 1, 2, { c = "x" } ]\n');
check('JSON to XML', texts['json>xml']?.includes('<root>\n\t<a>1</a>\n\t<b>1</b>\n\t<b>2</b>\n\t<b>\n\t\t<c>x</c>'), texts['json>xml']);
same('a JSON object without rows is not offered CSV', errors['json>csv'], 'csv not offered');
same('JSON rows to TOML go under data', texts['rows>toml'], '[[data]]\nname = "ada"\nage = 36\n\n[[data]]\nname = "bob, jr"\nage = 41\n');
check('CSV to TOML', texts['csv>toml']?.startsWith('[[data]]\nname = "ada"\nage = 36\n'), texts['csv>toml'] ?? errors['csv>toml']);
same('TOML with one array of tables to CSV', texts['tomlRows>csv'], 'name\r\nada\r\nbob\r\n');
same('rows to CSV, a comma quoted', texts['rows>csv'], 'name,age\r\nada,36\r\n"bob, jr",41\r\n');
same('rows to CSV, semicolons', texts['rows>csv;'], 'name;age\r\nada;36\r\nbob, jr;41\r\n');
same('rows to Markdown table', texts['rows>md'], '| name | age |\n| --- | --- |\n| ada | 36 |\n| bob, jr | 41 |\n');
check('rows to HTML table', texts['rows>html']?.includes('<tr><td>bob, jr</td><td>41</td></tr>'), texts['rows>html']);
json('yaml>json', { name: 'ada', age: 36, tags: ['x', 'y'] });
json('toml>json', { title: 'x', owner: { name: 'ada', age: 36 } });
json('csv>json', [people[0], { name: 'bob, jr', age: 41 }]);
json('semicolon>json', people);
json('tab>json', people);
json('xml>json', { people: { person: [{ '@id': '1', name: 'ada' }, { '@id': '2', name: 'bob' }] } });
same('XML records to CSV', texts['xml>csv'], '@id,name\r\n1,ada\r\n2,bob\r\n');
same('XML attribute and text to YAML', texts['bareXml>yaml'], 'people:\n  person:\n    "@id": "1"\n    "#text": ada\n');

json('sqlite>json', { data: [people[0], { name: 'bob, jr', age: 41 }] });
json('yamlMulti>json', [{ a: 1, b: 'x' }, { a: 2, b: 'y' }]);
same('XML elements named __proto__ and toString stay data', texts['protoXml>json'], '{"r":{"__proto__":"x","toString":"y"}}\n');
check('XML output drops control characters', texts['control>xml']?.includes('<a>xy</a>'), texts['control>xml'] ?? errors['control>xml']);
same('SQLite renames a column that differs only in case', texts['dupes>sql'] ?? errors['dupes>sqlite'] ?? errors['dupes>sql'], 'CREATE TABLE data ("a", "A_2");\n');
same('SQLite schema', texts['sqlite>sql'], 'CREATE TABLE data ("name", "age");\n');
same('SQLite tables as CSV', JSON.stringify(zips.sqlite), JSON.stringify({ 'data.csv': 'name,age\r\nada,36\r\n"bob, jr",41\r\n' }));
json('parquet>json', [{ ...people[0], big: 1 }, { ...people[1], big: 2 }]);
same('Parquet to CSV', texts['parquet>csv'], 'name,age,big\r\nada,36,1\r\nbob,41,2\r\n');

same('SRT to VTT', texts['srt>vtt'], 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello\n\n00:00:03.000 --> 00:00:04.000\nWorld\n');
same('VTT to SRT', texts['vtt>srt'], '1\n00:00:01,000 --> 00:00:02,500\nHello\n');
same('ASS to SRT, tags removed', texts['ass>srt'], '1\n00:00:01,000 --> 00:00:02,500\nHello, world\nagain\n');
check('SRT to ASS', texts['srt>ass']?.endsWith('Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,Hello\nDialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,World\n'), texts['srt>ass']);
same('strings, minimum 4', texts['strings'], 'Hello\nworld\n');
same('strings, minimum 2', texts['strings 2'], 'Hello\nab\nworld\n');

const tree = JSON.stringify({ 'd/': '', 'd/a.txt': 'hello\n', 'd/sub/': '', 'd/sub/b.txt': 'world\n' });
const files = (zip) =>
	typeof zip === 'string'
		? zip
		: JSON.stringify(Object.fromEntries(Object.entries(zip).sort()));
same('tar identified', mimes.tar, 'application/x-tar');
same('tar to ZIP', files(zips.tar), tree);
same('tar.gz to ZIP', files(zips['tar.gz']), tree);
same('7z to ZIP', files(zips['7z']), tree);
same('tar.gz to ZIP is named without .tar', names['tar.gz'], 'in.txt.zip');
same('bare gz is not offered ZIP', zips.gz, 'zip not offered');
same('bare gz gives its inner file', texts['gz inner'], 'in.txt: hello\n');
same('bare bz2 is offered nothing it cannot read', offered.bz2.join(), 'strings');
same('one-file tar gives that file', texts['one inner'], 'only.txt: only\n');
same('two-file tar is not offered one file', texts['tar inner'], 'inner not offered');
same('7z file list', texts['7z files'], '6  d/a.txt\n6  d/sub/b.txt\n');
same('ZIP targets', offered.zip.join(), 'tar-gz,files,strings');
same('ZIP file list', texts['zip files'], '6  b.txt\n6  d/a.txt\n');
same('ZIP to TAR.GZ named', names.tgz, 'pack.tar.gz');
same('TAR.GZ written here reads back', files(zips.roundTrip), JSON.stringify({ 'b.txt': 'world\n', 'd/': '', 'd/a.txt': 'hello\n' }));
same('TAR.GZ to ZIP named', names.roundTrip, 'pack.zip');
same('entry paths leave built-ins alone', result.evil.join(), 'function,[object Array]');
same('prototype-named entries list', texts['evil files'], '2  __proto__/toString\n2  constructor/assign\n');
same('prototype-named entries extract', files(zips.evil), JSON.stringify({ '__proto__/': '', '__proto__/toString': 'y\n', 'constructor/': '', 'constructor/assign': 'x\n' }));
check('docx to ZIP keeps its entries', Object.keys(zips.docx).join() === '[Content_Types].xml,word/document.xml', files(zips.docx));

const stops = await page.evaluate(async () => {
	const { CONVERSIONS, initialValues } = await import('/app/lib/schemata/convert.ts');
	const { ARCHIVE_CONVERSIONS, tarFiles } = await import('/app/lib/schemata/archives.ts');
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	// late: reads after settle
	class Counted extends File {
		late = 0;
		settled = false;
		slice(...args) {
			if (this.settled) this.late++;
			return super.slice(...args);
		}
	}
	const abortAfter = async (list, id, file, mime, delay) => {
		const c = list.find((c) => c.id === id && c.accepts({ mime, kind: 'binary' }));
		const controller = new AbortController();
		const work = c.run(file, { mime, kind: 'binary' }, initialValues(c.settings), () => {}, controller.signal);
		await sleep(delay);
		const at = performance.now();
		controller.abort();
		let name = 'resolved';
		try {
			await work;
		} catch (error) {
			name = error.name === "AbortError" ? error.name : `${error.name}: ${error.message}`;
		}
		const ms = Math.round(performance.now() - at);
		file.settled = true;
		await sleep(500);
		return { name, ms, late: file.late ?? 0 };
	};
	const big = () => new Counted([new Uint8Array(60 << 20).fill(65)], 'big.bin');
	const out = {};
	for (const id of ['hex', 'base64', 'strings', 'checksums']) out[id] = await abortAfter(CONVERSIONS, id, big(), 'application/octet-stream', id === 'checksums' ? 5 : 200);
	const at = performance.now();
	const hex = await CONVERSIONS.find((c) => c.id === 'hex').run(new File(['hello'], 'h.bin'), { mime: 'application/octet-stream' }, { row: 1 }, () => {}, new AbortController().signal);
	out.after = { size: hex.size, ms: Math.round(performance.now() - at) };
	const tar = new File([tarFiles(Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.bin`, blob: new Blob([new Uint8Array(64 << 20).fill(i)]) })))], 'big.tar');
	out.tarGz = await abortAfter(ARCHIVE_CONVERSIONS, 'tar-gz', tar, 'application/x-tar', 150);
	out.tarGzExtract = await abortAfter(ARCHIVE_CONVERSIONS, 'tar-gz', tar, 'application/x-tar', 30);
	const small = new File([tarFiles([{ name: 'a.txt', blob: new Blob(['a']) }])], 'small.tar');
	const zip = await ARCHIVE_CONVERSIONS.find((c) => c.id === 'zip').run(small, { mime: 'application/x-tar' }, {}, () => {}, new AbortController().signal);
	out.zipAfter = { size: zip.size };
	const terminate = Worker.prototype.terminate;
	let ended = 0;
	Worker.prototype.terminate = function () {
		ended++;
		return terminate.call(this);
	};
	const json = { mime: 'application/json', kind: 'text' };
	const yaml = CONVERSIONS.find((c) => c.id === 'yaml' && c.accepts(json));
	const yamlOf = (text) => yaml.run(new File([text], 'a.json'), json, initialValues(yaml.settings), () => {}, new AbortController().signal).then(() => 'resolved', (error) => error.message);
	await yamlOf('{"a":1}');
	const kept = ended;
	out.failed = [await yamlOf('{'), ended - kept];
	Worker.prototype.terminate = terminate;
	return out;
});
console.log(JSON.stringify(stops));
for (const key of ['hex', 'base64', 'strings', 'checksums', 'tarGz', 'tarGzExtract'])
	check(`cancel ${key}: AbortError within 300 ms`, stops[key].name === 'AbortError' && stops[key].ms < 300, JSON.stringify(stops[key]));
for (const key of ['hex', 'base64', 'strings']) check(`cancel ${key}: no read after the settle`, stops[key].late === 0, JSON.stringify(stops[key]));
check('cancel: a hex dump right after succeeds', stops.after.size > 0, JSON.stringify(stops.after));
check('cancel: an archive conversion right after succeeds', stops.zipAfter.size > 0, JSON.stringify(stops.zipAfter));
check('a worker that replied an error is ended', stops.failed[0] !== 'resolved' && stops.failed[1] === 1, JSON.stringify(stops.failed));

// disk files, like drops
const SIZE = 60_000_000;
writeFileSync(at('big-zeros.png'), Buffer.concat([bytes('a.png'), Buffer.alloc(SIZE - bytes('a.png').length)]));
run('magick', '-size', '4600x4600', 'xc:', '+noise', 'Random', '-quality', '100', at('big.jpg'));
run('magick', at('big.jpg'), '-compress', 'JPEG', at('big.pdf'));
writeFileSync(at('big-random.bin'), randomBytes(SIZE));
writeFileSync(at('big-jpg-png.jpg'), Buffer.concat([bytes('big.jpg'), bytes('a.png')]));
const bigNames = ['big-zeros.png', 'big.jpg', 'big.pdf', 'big-random.bin', 'big-jpg-png.jpg'];
await page.evaluate(() => {
	const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, id: 'identify-files' });
	document.body.append(input);
});
await (await page.$('#identify-files')).uploadFile(...bigNames.map(at), at('a.png'));
const frames = await page.evaluate(async () => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const files = [...document.querySelector('#identify-files').files];
	const small = files.pop();
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const watch = async (work) => {
		let gap = 0;
		let last = performance.now();
		let on = true;
		const tick = (now) => {
			gap = Math.max(gap, now - last);
			last = now;
			if (on) requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		await sleep(50);
		const started = performance.now();
		const value = await work();
		const ms = performance.now() - started;
		await sleep(50);
		on = false;
		return { value, ms: Math.round(ms), gap: Math.round(gap) };
	};
	await identify(small);
	const out = { idle: (await watch(() => sleep(300))).gap, big: {} };
	for (const file of files) {
		const { value, ms, gap } = await watch(() => identify(file));
		out.big[file.name] = { ms, gap, mime: value.mime, also: value.also.map((p) => p.mime).join(' ') };
	}
	const alone = await watch(() => identify(small));
	const second = performance.now();
	const firstDone = identify(files[1]);
	await identify(small);
	out.second = Math.round(performance.now() - second);
	await firstDone;
	out.alone = alone.ms;
	return out;
});
console.log(JSON.stringify(frames));
for (const [name, { ms, gap, mime, also }] of Object.entries(frames.big)) {
	check(`identify off the main thread: a 60 MB ${name} in 400 ms`, ms < 400, `${ms} ms, ${mime} ${also}`);
	check(`identify off the main thread: no frame gap 8 ms over idle for ${name}`, gap <= frames.idle + 8, `${gap} ms (idle ${frames.idle} ms)`);
}
check('identify: the zero tail of a PNG hides nothing', frames.big['big-zeros.png'].mime === 'image/png' && frames.big['big-zeros.png'].also === '');
check('identify: random bytes are data and hide nothing', frames.big['big-random.bin'].mime === 'application/octet-stream' && frames.big['big-random.bin'].also === '', frames.big['big-random.bin'].mime);
check('identify: a PNG after a 60 MB JPEG is found across read windows', frames.big['big-jpg-png.jpg'].also === 'image/png', frames.big['big-jpg-png.jpg'].also);
check('identify: a second drop waits under 100 ms behind a 60 MB JPEG', frames.second < 100, `${frames.second} ms, alone ${frames.alone} ms`);

const hostile = await page.evaluate(async () => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const { detect } = await import('/app/lib/schemata/data-text.ts');
	const { DATA_CONVERSIONS } = await import('/app/lib/schemata/data.ts');
	const { initialValues } = await import('/app/lib/schemata/convert.ts');
	const out = {};
	const files = {
		cyclic: new File(['x: &x\n  y: *x\n'], 'cyclic.yaml'),
		deep: new File(['['.repeat(100_000) + ']'.repeat(100_000)], 'deep.json'),
	};
	for (const [key, file] of Object.entries(files)) {
		const started = performance.now();
		const libmagic = await identify(file);
		const head = new Uint8Array(await file.slice(0, 1 << 20).arrayBuffer());
		const identity = { ...libmagic, mime: detect(head, file, libmagic.mime) ?? libmagic.mime };
		const offered = [];
		for (const c of DATA_CONVERSIONS)
			if (c.accepts(identity) && (await Promise.resolve(c.check?.(file, identity) ?? true).catch(() => false))) offered.push(c);
		const runs = {};
		for (const c of offered) {
			const at = performance.now();
			let result;
			try {
				result = `ok ${(await (await c.run(file, identity, initialValues(c.settings), () => {}, new AbortController().signal)).text()).length}`;
			} catch (error) {
				result = `error ${error.message}`;
			}
			runs[c.id] = { result, ms: Math.round(performance.now() - at) };
		}
		out[key] = { mime: identity.mime, offered: offered.map((c) => c.id), runs, ms: Math.round(performance.now() - started) };
	}
	return out;
});
console.log(JSON.stringify(hostile));
check('cyclic YAML: loads in a second and offers its targets', hostile.cyclic.mime === 'application/yaml' && hostile.cyclic.offered.length >= 3 && hostile.cyclic.ms < 1000, `${hostile.cyclic.offered.join()} in ${hostile.cyclic.ms} ms`);
check('cyclic YAML: every target works or fails short within a second', Object.values(hostile.cyclic.runs).every(({ result, ms }) => ms < 1000 && (result.startsWith('ok') || result.split(' ').length <= 4)), JSON.stringify(hostile.cyclic.runs));
same('cyclic YAML to JSON cuts the cycle', hostile.cyclic.runs.json?.result, `ok ${JSON.stringify({ x: { y: null } }, null, 2).length + 1}`);
check('100,000 nested arrays: identified in a second, nothing hangs', hostile.deep.ms < 1000 && Object.values(hostile.deep.runs).every(({ ms }) => ms < 1000), `${hostile.deep.offered.join() || 'none'} in ${hostile.deep.ms} ms`);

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
	Object.fromEntries(['data.csv', 'subtitles.srt', 'subtitles.vtt', 'data.sqlite', 'data.xml', 'data.json'].map((n) => [n, readFileSync(join(SAMPLES, n)).toString('base64')])),
);
for (const [name, o] of Object.entries(offers)) console.log(`       ${name} (${o.mime}) routes: ${o.routes.join('; ') || 'none'}`);
for (const [name, o] of Object.entries(offers)) check(`${name}: no route ends in its own format`, !o.ends.includes(o.mime), o.routes.join('; '));
check('CSV: the first target is JSON', offers['data.csv'].first?.id === 'json', JSON.stringify(offers['data.csv'].first));
check('SRT: the first target is WebVTT', offers['subtitles.srt'].first?.id === 'vtt', JSON.stringify(offers['subtitles.srt'].first));
check('WebVTT: the first target is SRT', offers['subtitles.vtt'].first?.id === 'srt', JSON.stringify(offers['subtitles.vtt'].first));
check('SQLite: the first target is a data format', offers['data.sqlite'].first?.id === 'json', JSON.stringify(offers['data.sqlite'].first));
check('XML: identified as application/xml, no XML via JSON', offers['data.xml'].mime === 'application/xml' && !offers['data.xml'].routes.some((r) => r.startsWith('XML ')), offers['data.xml'].routes.join('; '));

const typed = await page.evaluate(() => window.__types ?? { n: 0, wrong: [] });
check(`declared outputs: every blob has its declared type (${typed.n} runs)`, typed.n > 0 && typed.wrong.length === 0, typed.wrong.join('; '));

await finish(browser);
