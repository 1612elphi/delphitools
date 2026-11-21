// BASE_URL=http://localhost:<port> node scripts/verify/schemata-data.mjs

import { BASE, check, finish, launch } from './harness.mjs';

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

const TEXTS = {
	json: '{"a":1,"b":[1,2,{"c":"x"}]}\n',
	rows: '[{"name":"ada","age":36},{"name":"bob, jr","age":41}]',
	yaml: 'name: ada\nage: 36\ntags:\n  - x\n  - y\n',
	toml: 'title = "x"\n\n[owner]\nname = "ada"\nage = 36\n',
	csv: 'name,age\nada,36\n"bob, jr",41\n',
	semicolon: 'name;age\nada;36\nbob;41\n',
	tab: 'name\tage\nada\t36\nbob\t41\n',
	xml: '<?xml version="1.0"?>\n<people><person id="1"><name>ada</name></person><person id="2"><name>bob</name></person></people>\n',
	bareXml: '<people><person id="1">ada</person></people>\n',
	srt: '1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n',
	vtt: 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello\n',
	ass: '[Script Info]\nScriptType: v4.00+\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\\i1}Hello{\\i0}, world\\Nagain\n',
	prose: 'This is a note.\nIt has two lines, and a comma.\nNothing else: really.\n',
};

const result = await page.evaluate(
	async (TEXTS, PARQUET, SEVEN_ZIP, DOCX) => {
		const { identify } = await import('/app/lib/schemata/identify.ts');
		const { DATA_CONVERSIONS } = await import(
			'/app/lib/schemata/data.ts'
		);
		const { ARCHIVE_CONVERSIONS } = await import(
			'/app/lib/schemata/archives.ts'
		);
		const { detect } = await import('/app/lib/schemata/data-text.ts');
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

		async function convert(file, id, values = {}) {
			const identity = await identified(file);
			const conversion = all.find(
				(c) => c.id === id && c.accepts(identity),
			);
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
				);
				return { blob, name: `out.${conversion.ext}` };
			} catch (error) {
				return { error: error.message };
			}
		}

		// local file headers in order; jszip writes the sizes into them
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

		const out = { mimes: {}, offered: {}, texts: {}, errors: {}, zips: {} };
		const textFile = (key) => new File([TEXTS[key]], `${key}.txt`);
		for (const key of Object.keys(TEXTS)) {
			const identity = await identified(textFile(key));
			out.mimes[key] = identity.mime;
			out.offered[key] = all
				.filter((c) => c.accepts(identity))
				.map((c) => c.id);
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

		const database = await text('csv>sqlite', textFile('csv'), 'sqlite');
		if (database) {
			const file = new File([database], 'people.bin');
			out.mimes.sqlite = (await identified(file)).mime;
			await text('sqlite>json', file, 'json', { indent: 3 });
			await text('sqlite>sql', file, 'sql');
			const zip = await convert(file, 'csv-zip');
			out.zips.sqlite = zip.error ?? (await entries(zip.blob));
			out.offered.sqlite = all
				.filter((c) => c.accepts({ mime: out.mimes.sqlite }))
				.map((c) => c.id);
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
		};
		for (const [key, blob] of Object.entries(archives)) {
			const file = new File([blob], `in.txt.${key}`);
			out.mimes[key] = (await identified(file)).mime;
			const zip = await convert(file, 'zip');
			out.zips[key] = zip.error ?? (await entries(zip.blob));
		}
		return out;
	},
	TEXTS,
	PARQUET,
	SEVEN_ZIP,
	DOCX,
);

const { mimes, offered, texts, errors, zips } = result;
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
same('SQLite targets', offered.sqlite?.join(), 'json,yaml,toml,xml,sql,csv-zip,strings');
same('Parquet identified', mimes.parquet, 'application/vnd.apache.parquet');

same('JSON to YAML', texts['json>yaml'], 'a: 1\nb:\n  - 1\n  - 2\n  - c: x\n');
same('JSON to TOML', texts['json>toml'], 'a = 1\nb = [ 1, 2, { c = "x" } ]\n');
check('JSON to XML', texts['json>xml']?.includes('<root>\n\t<a>1</a>\n\t<b>1</b>\n\t<b>2</b>\n\t<b>\n\t\t<c>x</c>'), texts['json>xml']);
same('a JSON object is refused as CSV', errors['json>csv'], 'not a table');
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
same('gz of one file to ZIP', files(zips.gz), JSON.stringify({ 'in.txt': 'hello\n' }));
check('docx to ZIP keeps its entries', Object.keys(zips.docx).join() === '[Content_Types].xml,word/document.xml', files(zips.docx));

await finish(browser);
