import { module, test } from 'qunit';
import {
	acyclic,
	csvToRecords,
	detect,
	parseAss,
	parseCsv,
	printableRuns,
	tableOf,
	valueToXml,
	writeCsv,
	xmlToValue,
} from 'delphitools-v2/lib/schemata/data-text';
import { stemOf, tarFiles } from 'delphitools-v2/lib/schemata/archives';
import { parseYaml, sqlColumns } from 'delphitools-v2/lib/schemata/data';
import { inflate, pngText } from 'delphitools-v2/lib/schemata/image-meta';
import {
	errataSubtype,
	hiddenParts,
	jpegEnd,
	pngEnd,
	zipAtEnd,
} from 'delphitools-v2/lib/schemata/polyglot';
import { detectDocument } from 'delphitools-v2/lib/schemata/detect';
import { kindOf } from 'delphitools-v2/lib/schemata/identify';
import { safePath } from 'delphitools-v2/lib/zip-files';

const sniff = (text: string, size = text.length) =>
	detect(new TextEncoder().encode(text), { size } as File, 'text/plain');

module('Unit | lib | schemata data', function () {
	test('parseCsv reads quoted fields, doubled quotes and line breaks', function (assert) {
		assert.deepEqual(
			parseCsv('a,b\r\n"x, ""y""","line\nbreak"\n,\n'),
			[
				['a', 'b'],
				['x, "y"', 'line\nbreak'],
				['', ''],
			],
		);
		assert.deepEqual(parseCsv('a;b\n1;2'), [
			['a', 'b'],
			['1', '2'],
		]);
	});

	test('writeCsv output parses back to the same cells', function (assert) {
		const rows = [
			['a', 'b'],
			['x, "y"', 'line\nbreak'],
		];
		assert.deepEqual(parseCsv(writeCsv(rows)), rows);
	});

	test('csvToRecords converts only numbers that print back unchanged', function (assert) {
		assert.deepEqual(csvToRecords('n,zip,e\n36,007,1e3\n'), [
			{ n: 36, zip: '007', e: '1e3' },
		]);
	});

	test('tableOf accepts rows under one-key objects and refuses the rest', function (assert) {
		assert.deepEqual(
			tableOf({ people: { person: [{ a: 1 }, { b: 2 }] } }),
			{
				columns: ['a', 'b'],
				rows: [
					[1, undefined],
					[undefined, 2],
				],
			},
		);
		assert.deepEqual(tableOf({ title: 'x', people: [{ a: 1 }] }), {
			columns: ['a'],
			rows: [[1]],
		});
		assert.throws(() => tableOf({ a: 1, b: 2 }), /no rows found/);
		assert.throws(
			() => tableOf({ a: [{}], b: [{}] }),
			/no rows found/,
		);
		assert.throws(() => tableOf([]), /no rows found/);
		assert.throws(() => tableOf([[], [1]]), /no rows found/);
		assert.throws(() => tableOf([{}, {}]), /no rows found/);
	});

	test('XML element names that are Object members stay data', function (assert) {
		const value = xmlToValue(
			'<r><toString>1</toString><__proto__>2</__proto__><__proto__>3</__proto__><constructor/></r>',
		) as { r: Record<string, unknown> };
		const own = (key: string): unknown =>
			Object.getOwnPropertyDescriptor(value.r, key)?.value;
		assert.strictEqual(own('toString'), '1');
		assert.deepEqual(own('__proto__'), ['2', '3']);
		assert.strictEqual(own('constructor'), '');
		assert.strictEqual(
			Object.getPrototypeOf(value.r),
			Object.prototype,
		);
	});

	test('XML output drops characters XML 1.0 forbids', function (assert) {
		const xml = valueToXml({
			a: {
				'@b': 'x\u0001y',
				'#text': 'p\u0000q\uFFFEr\uD800s\t',
			},
		});
		const doc = new DOMParser().parseFromString(
			xml,
			'application/xml',
		);
		assert.strictEqual(doc.querySelector('parsererror'), null);
		assert.deepEqual(xmlToValue(xml), {
			a: { '@b': 'xy', '#text': 'pqrs' },
		});
	});

	test('sqlColumns renames empty names and duplicates that differ in case', function (assert) {
		assert.deepEqual(sqlColumns(['a', 'A', 'a_2', '', '']), [
			'a',
			'A_2',
			'a_2_2',
			'column_4',
			'column_5',
		]);
	});

	test('parseYaml takes several documents as an array', async function (assert) {
		assert.deepEqual(await parseYaml('a: 1\n---\nb: 2\n'), [
			{ a: 1 },
			{ b: 2 },
		]);
		assert.deepEqual(await parseYaml('a: 1\n'), { a: 1 });
		assert.strictEqual(await parseYaml(''), null);
		await assert.rejects(parseYaml('a: [\n'));
	});

	test('acyclic cuts a YAML alias to its own ancestor and keeps a shared one', async function (assert) {
		const cyclic = acyclic(await parseYaml('x: &x\n  y: *x\n'));
		assert.deepEqual(cyclic, { x: { y: null } });
		assert.throws(() => tableOf(cyclic), /no rows found/);
		assert.ok(valueToXml(cyclic).includes('<y></y>'));
		const shared = acyclic(
			await parseYaml('a: &a [1, 2]\nb: *a\n'),
		);
		assert.deepEqual(shared, { a: [1, 2], b: [1, 2] });
		assert.strictEqual(
			JSON.stringify(shared),
			'{"a":[1,2],"b":[1,2]}',
		);
	});

	test('acyclic refuses deep nesting without recursing', function (assert) {
		let deep: unknown = 1;
		for (let i = 0; i < 100_000; i++) deep = [deep];
		assert.throws(() => acyclic(deep), /too deep/);
		let fine: unknown = 1;
		for (let i = 0; i < 100; i++) fine = [fine];
		assert.strictEqual(acyclic(fine), fine);
	});

	test('XML survives a round trip through its value', function (assert) {
		const value = {
			people: {
				'@count': '2',
				person: [
					{ '@id': '1', '#text': 'a & b' },
					{ '@id': '2', name: 'bob' },
				],
			},
		};
		assert.deepEqual(xmlToValue(valueToXml(value)), value);
		assert.throws(() => xmlToValue('<a><b></a>'), /invalid XML/);
	});

	test('pngText skips a corrupt chunk and inflate stops at its limit', async function (assert) {
		const chunk = (type: string, body: number[]) => [
			0,
			0,
			0,
			body.length,
			...Array.from(type, (c) => c.charCodeAt(0)),
			...body,
			0,
			0,
			0,
			0,
		];
		const text = (s: string) =>
			Array.from(s, (c) => c.charCodeAt(0));
		const png = Uint8Array.from([
			0x89,
			0x50,
			0x4e,
			0x47,
			0x0d,
			0x0a,
			0x1a,
			0x0a,
			...chunk('zTXt', [...text('bad'), 0, 0, 1, 2, 3]),
			...chunk('tEXt', [...text('good'), 0, ...text('yes')]),
		]);
		assert.strictEqual(await pngText(png), 'good: yes\n');
		const packed = new Uint8Array(
			await new Response(
				new Blob([new Uint8Array(1 << 16)])
					.stream()
					.pipeThrough(
						new CompressionStream(
							'deflate',
						),
					),
			).arrayBuffer(),
		);
		assert.strictEqual((await inflate(packed)).length, 1 << 16);
		await assert.rejects(inflate(packed, 1000), /too large/);
	});

	test('pngText inflates at most 8 MiB of text per file', async function (assert) {
		const packed = new Uint8Array(
			await new Response(
				new Blob([new Uint8Array(3 << 20).fill(0x41)])
					.stream()
					.pipeThrough(
						new CompressionStream(
							'deflate',
						),
					),
			).arrayBuffer(),
		);
		const body = Uint8Array.from([0x6b, 0, 0, ...packed]);
		const chunk = new Uint8Array(12 + body.length);
		new DataView(chunk.buffer).setUint32(0, body.length);
		chunk.set([0x7a, 0x54, 0x58, 0x74], 4);
		chunk.set(body, 8);
		const png = new Uint8Array(
			await new Blob([
				Uint8Array.of(
					0x89,
					0x50,
					0x4e,
					0x47,
					0x0d,
					0x0a,
					0x1a,
					0x0a,
				),
				chunk,
				chunk,
				chunk,
				chunk,
			]).arrayBuffer(),
		);
		const text = await pngText(png);
		assert.ok(text.length <= 8 << 20, `${text.length}`);
		assert.strictEqual(text.split('k: ').length - 1, 2);
	});

	test('jpegEnd skips junk bytes between segments', function (assert) {
		const jpeg = Uint8Array.from([
			0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0x12, 0x34, 0xff,
			0xda, 0, 2, 1, 0xff, 0xd9,
		]);
		assert.strictEqual(jpegEnd(jpeg), 17);
	});

	test('pngEnd and jpegEnd find the end past stuffed bytes and fill', function (assert) {
		const png = Uint8Array.from([
			0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0,
			0, 0x49, 0x45, 0x4e, 0x44, 1, 2, 3, 4, 9, 9,
		]);
		assert.strictEqual(pngEnd(png), 20);
		assert.strictEqual(pngEnd(png.subarray(0, 18)), -1);
		const jpeg = Uint8Array.from([
			0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 0xff, 0, 2, 0xff, 0xd0,
			3, 0xff, 0xff, 0xd9, 7,
		]);
		assert.strictEqual(jpegEnd(jpeg), 16);
		assert.strictEqual(jpegEnd(jpeg.subarray(0, 14)), -1);
	});

	test('hiddenParts finds data after a JPEG end in a later read window', async function (assert) {
		// 0xff split across windows
		const scanData = new Uint8Array(9 << 20);
		scanData[(4 << 20) - 7] = 0xff;
		const file = new File(
			[
				Uint8Array.of(0xff, 0xd8, 0xff, 0xda, 0, 2),
				scanData,
				Uint8Array.of(
					0xff,
					0xd9,
					0x89,
					0x50,
					0x4e,
					0x47,
				),
			],
			'a.jpg',
		);
		const head = new Uint8Array(
			await file.slice(0, 1 << 20).arrayBuffer(),
		);
		const parts = await hiddenParts(
			file,
			head,
			'image/jpeg',
			false,
			(bytes) => (bytes[0] === 0x89 ? 'image/png' : null),
			(mime) => mime,
		);
		assert.deepEqual(
			parts.map((p) => `${p.mime}@${p.offset}`),
			[`image/png@${6 + scanData.length + 2}`],
		);
	});

	test('zipAtEnd finds a ZIP after other bytes and where its offsets count from', async function (assert) {
		const entry = new Uint8Array(46);
		entry.set([0x50, 0x4b, 1, 2]);
		const local = Uint8Array.from([0x50, 0x4b, 3, 4]);
		const eocd = new Uint8Array(22);
		eocd.set([0x50, 0x4b, 5, 6]);
		new DataView(eocd.buffer).setUint32(12, 46, true);
		new DataView(eocd.buffer).setUint32(16, 4, true);
		const file = Uint8Array.from([
			...new Uint8Array(10),
			...local,
			...entry,
			...eocd,
		]);
		const readAt = (at: number, length: number) =>
			Promise.resolve(file.subarray(at, at + length));
		assert.deepEqual(await zipAtEnd(file, 0, readAt), {
			first: 10,
			base: 10,
		});
		assert.strictEqual(
			await zipAtEnd(file.subarray(0, 60), 0, readAt),
			null,
		);
	});

	test('errataSubtype finds the embedded document dictionary', function (assert) {
		const at = (text: string) =>
			errataSubtype(new TextEncoder().encode(text));
		assert.strictEqual(
			at(
				'xx<</Type/EmbeddedFile/Subtype/application#2Fx-errata-document>>',
			),
			22,
		);
		assert.strictEqual(
			at('<</Subtype /application#2Fx-errata-document'),
			2,
		);
		assert.strictEqual(
			at('<</Subtype/application#2Fjson>> x-errata-document'),
			-1,
		);
	});

	test('detect names structured text and leaves prose alone', function (assert) {
		assert.strictEqual(
			sniff('a = 1\n[t]\nb = "x"\n'),
			'application/toml',
		);
		assert.strictEqual(
			sniff('---\nname: ada\ntags:\n  - x\n'),
			'application/yaml',
		);
		assert.strictEqual(sniff('a;b\n1;2\n'), 'text/csv');
		assert.strictEqual(sniff('<a><b/></a>'), 'application/xml');
		assert.strictEqual(
			sniff('[{"a": 1}, {"a', 1 << 30),
			'application/json',
		);
		assert.strictEqual(sniff('[Script Info]\n'), 'text/x-ass');
		assert.strictEqual(
			sniff('Dear Ada,\nNote: see below.\nBye\n'),
			null,
		);
		assert.strictEqual(sniff('one, two\nthree, four\n'), null);
		assert.strictEqual(sniff('<html><body></body></html>'), null);
	});

	test('parseAss follows the Format line and keeps commas in the text', function (assert) {
		assert.deepEqual(
			parseAss(
				'[Events]\nFormat: Start, End, Text\nDialogue: 0:00:01.50,0:01:00.00,{\\b1}a, b\\Nc\n',
			),
			[{ start: 1500, end: 60000, text: 'a, b\nc' }],
		);
	});

	test('printableRuns carries a run across two calls', function (assert) {
		const state = { run: '' };
		const bytes = (text: string) => new TextEncoder().encode(text);
		assert.strictEqual(
			printableRuns(bytes('ab\0wor'), 4, state),
			'',
		);
		assert.strictEqual(
			printableRuns(bytes('ld\0'), 4, state),
			'world\n',
		);
	});

	test('a long run of spaces in a bracket line is rejected in linear time', function (assert) {
		const started = performance.now();
		sniff(`a = 1\n[${' '.repeat(100000)}!\n`);
		assert.true(performance.now() - started < 500);
	});

	test('the document detector leaves a settled type alone', function (assert) {
		const head = new TextEncoder().encode(
			'# ID,Name\n1,Ann\n2,Bob\n',
		);
		const file = { name: 'a.csv', size: head.length } as File;
		assert.strictEqual(
			detectDocument(head, file, 'text/csv'),
			null,
		);
		assert.strictEqual(
			detectDocument(head, file, 'text/plain'),
			'text/markdown',
		);
	});

	test('an OOXML type is not text', function (assert) {
		assert.strictEqual(
			kindOf(
				'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
			),
			'binary',
		);
		assert.strictEqual(kindOf('application/xml'), 'text');
		assert.strictEqual(kindOf('image/svg+xml'), 'image');
		assert.strictEqual(kindOf('application/x-subrip'), 'text');
	});

	test('an archive stem drops a compound extension', function (assert) {
		assert.strictEqual(stemOf('a.b.tar.gz'), 'a.b');
		assert.strictEqual(stemOf('a.TAR.XZ'), 'a');
		assert.strictEqual(stemOf('a.tgz'), 'a');
		assert.strictEqual(stemOf('a.zip'), 'a');
	});

	test('tarFiles splits a long path into the ustar prefix', async function (assert) {
		const long = `${'d'.repeat(120)}/file.txt`;
		const bytes = new Uint8Array(
			await tarFiles([
				{ name: long, blob: new Blob(['hi']) },
			]).arrayBuffer(),
		);
		const text = (at: number, length: number) =>
			new TextDecoder()
				.decode(bytes.subarray(at, at + length))
				.replace(/\0.*$/s, '');
		assert.strictEqual(bytes.length, 512 * 2 + 1024);
		assert.strictEqual(text(0, 100), 'file.txt');
		assert.strictEqual(text(345, 155), 'd'.repeat(120));
		assert.strictEqual(text(124, 12), '00000000002');
		const sum = bytes
			.subarray(0, 512)
			.reduce(
				(total, byte, i) =>
					total +
					(i >= 148 && i < 156 ? 32 : byte),
				0,
			);
		assert.strictEqual(parseInt(text(148, 7), 8), sum);
		assert.strictEqual(text(512, 2), 'hi');
	});

	test('a ZIP entry path cannot leave its folder', function (assert) {
		assert.strictEqual(safePath('../../a/./b.txt'), 'a/b.txt');
		assert.strictEqual(safePath('/abs\\x.txt'), 'abs/x.txt');
		assert.strictEqual(safePath('..'), 'file');
	});
});
