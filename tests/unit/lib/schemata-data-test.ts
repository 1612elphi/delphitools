import { module, test } from 'qunit';
import {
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
import { detect as detectDocument } from 'delphitools-v2/lib/schemata/documents';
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
		assert.throws(() => tableOf({ a: 1, b: 2 }), /not a table/);
		assert.throws(() => tableOf([]), /not a table/);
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

	test('a ZIP entry path cannot leave its folder', function (assert) {
		assert.strictEqual(safePath('../../a/./b.txt'), 'a/b.txt');
		assert.strictEqual(safePath('/abs\\x.txt'), 'abs/x.txt');
		assert.strictEqual(safePath('..'), 'file');
	});
});
