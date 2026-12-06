import { module, test } from 'qunit';
import {
	codePointRows,
	countFlags,
	countText,
	escapeText,
	generalCategory,
	inspect,
	inspectView,
	pieces,
	stripInvisibles,
	tracePath,
} from 'delphitools-v2/components/tools/unicode-inspector/inspect';
import { parseNames } from 'delphitools-v2/components/tools/unicode-inspector/names';

const kinds = (text: string) =>
	inspect(text).map((m) => `${m.kind}@${m.start}-${m.end}`);

module('Unit | Tool | unicode-inspector', function () {
	test('the Trojan Source comment flags every bidi control', function (assert) {
		const source =
			'/*\u202E } \u2066if (isAdmin)\u2069 \u2066 begin admins only */';
		const counts = countFlags(inspect(source));
		assert.strictEqual(counts.bidi, 4);
		assert.strictEqual(counts.invisible, 0);
		assert.strictEqual(
			stripInvisibles(source).length,
			source.length - 4,
		);
	});

	test('a Cyrillic a in a Latin word is a lookalike and mixes scripts', function (assert) {
		assert.deepEqual(kinds('p\u0430ypal'), [
			'mixed@0-6',
			'confusable@1-2',
		]);
	});

	test('a word spelt only in lookalikes is flagged beside Latin text', function (assert) {
		const spoof = 'visit \u0440\u0430\u0443\u0440\u0430\u04cf now';
		assert.strictEqual(countFlags(inspect(spoof)).confusable, 6);
		assert.strictEqual(countFlags(inspect(spoof)).mixed, 0);
	});

	test('plain Russian is not flagged', function (assert) {
		assert.deepEqual(
			kinds(
				'\u0441\u043e\u0440 \u043f\u0440\u0438\u0432\u0435\u0442',
			),
			[],
		);
	});

	test('zero-width, no-break space and controls', function (assert) {
		assert.deepEqual(kinds('a\u200Bb\u00A0c\u0007\td\n'), [
			'invisible@1-2',
			'space@3-4',
			'control@5-6',
		]);
	});

	test('emoji joiners and selectors are left alone', function (assert) {
		assert.deepEqual(
			kinds('\u{1F469}\u200D\u{1F4BB} \u2764\uFE0F'),
			[],
		);
		assert.deepEqual(kinds('a\u200Db'), ['invisible@1-2']);
	});

	test('a decomposed accent is not NFC', function (assert) {
		assert.deepEqual(kinds('cafe\u0301'), ['nfc@3-5']);
		assert.deepEqual(kinds('caf\u00e9'), []);
	});

	test('Japanese mixing kanji and kana is one script', function (assert) {
		assert.deepEqual(
			kinds(
				'\u65e5\u672c\u8a9e\u306e\u30c6\u30ad\u30b9\u30c8',
			),
			[],
		);
	});

	test('pieces cover the text and carry nested marks', function (assert) {
		const text = 'x p\u0430y';
		const out = pieces(text, inspect(text));
		assert.strictEqual(out.map((p) => p.text).join(''), text);
		assert.deepEqual(
			out.map((p) => [p.text, p.kinds.join('+')]),
			[
				['x ', ''],
				['p', 'mixed'],
				['\u0430', 'mixed+confusable'],
				['y', 'mixed'],
			],
		);
	});

	test('counts code points, UTF-16, UTF-8 and graphemes', function (assert) {
		assert.deepEqual(countText('e\u0301\u{1F600}a'), {
			codePoints: 4,
			utf16: 5,
			utf8: 1 + 2 + 4 + 1,
			graphemes: 3,
		});
	});

	test('code point rows name and categorise', function (assert) {
		const text = 'A\u0430\u200B';
		const rows = codePointRows(
			text,
			0,
			text.length,
			inspect(text),
			10,
		);
		assert.deepEqual(
			rows.map((r) => [r.code, r.name, r.category, r.kind]),
			[
				[
					'U+0041',
					'LATIN CAPITAL LETTER A',
					'Lu',
					undefined,
				],
				[
					'U+0430',
					'CYRILLIC SMALL LETTER A',
					'Ll',
					'confusable',
				],
				[
					'U+200B',
					'ZERO WIDTH SPACE',
					'Cf',
					'invisible',
				],
			],
		);
		assert.strictEqual(generalCategory('\u{1F600}'), 'So');
	});

	test('escapes', function (assert) {
		assert.strictEqual(
			escapeText('a\u00e9\u{1F600}', 'unicode'),
			'a\\u{E9}\\u{1F600}',
		);
		assert.strictEqual(
			escapeText('a\u00e9\u{1F600}', 'js'),
			'a\\u00E9\\uD83D\\uDE00',
		);
		assert.strictEqual(
			escapeText('a\u00e9\n', 'html'),
			'a&#xE9;\n',
		);
	});
	test('inspect view: one element per grapheme, invisibles boxed, newlines bare', function (assert) {
		const text = 'a<\u200Be\u0301\n\u202Ex\u{1F469}\u200D\u{1F4BB}';
		const view = inspectView(text, inspect(text));
		assert.deepEqual(view.ranges, [
			[0, 1],
			[1, 2],
			[2, 3],
			[3, 5],
			[6, 7],
			[7, 8],
			[8, 13],
		]);
		const elements = view.html.match(/<i[^>]*>[^<]*<\/i>/g)!;
		assert.strictEqual(elements.length, view.ranges.length);
		assert.strictEqual(elements[1], '<i>&lt;</i>');
		assert.strictEqual(
			elements[2],
			'<i class="ui-box ui-mark ui-mark--invisible" aria-label="U+200B"></i>',
		);
		assert.strictEqual(
			elements[3],
			'<i class="ui-mark ui-mark--nfc">e\u0301</i>',
		);
		// the override is boxed, not drawn, so it cannot reorder what follows
		assert.strictEqual(
			elements[4],
			'<i class="ui-box ui-mark ui-mark--bidi" aria-label="U+202E"></i>',
		);
		assert.strictEqual(
			elements[6],
			'<i>\u{1F469}\u200D\u{1F4BB}</i>',
		);
		assert.true(view.html.includes('</i>\n<i'));
	});

	test('a joiner on a letter marks it without boxing it', function (assert) {
		const text = 'a\u200D';
		assert.strictEqual(
			inspectView(text, inspect(text)).html,
			'<i class="ui-mark ui-mark--invisible">a\u200D</i>',
		);
	});

	test('names: listed, runs, Hangul and blocks', function (assert) {
		const names = parseNames(
			[
				'#17.0.0',
				'B0;7f;Basic Latin',
				'Bac00;d7af;Hangul Syllables',
				'R4e00;9fff;CJK UNIFIED IDEOGRAPH-',
				'42;LATIN CAPITAL LETTER A',
				';LATIN CAPITAL LETTER B',
				'1fc9;ZERO WIDTH SPACE',
				'',
			].join('\n'),
		);
		assert.strictEqual(names.name(0x41), 'LATIN CAPITAL LETTER A');
		assert.strictEqual(names.name(0x42), 'LATIN CAPITAL LETTER B');
		assert.strictEqual(names.name(0x200b), 'ZERO WIDTH SPACE');
		assert.strictEqual(names.name(0x43), undefined);
		assert.strictEqual(
			names.name(0x4e2d),
			'CJK UNIFIED IDEOGRAPH-4E2D',
		);
		assert.strictEqual(names.name(0xd55c), 'HANGUL SYLLABLE HAN');
		assert.strictEqual(names.name(0xac00), 'HANGUL SYLLABLE GA');
		assert.strictEqual(names.block(0x41), 'Basic Latin');
		assert.strictEqual(names.block(0xd55c), 'Hangul Syllables');
		assert.strictEqual(names.block(0x200b), undefined);
	});
	test('a trace turns square corners and never doubles a point', function (assert) {
		const path = tracePath([
			{ x: 300, y: 10 },
			{ x: 40, y: 60 },
			{ x: 90, y: 60 },
			{ x: 90, y: 120 },
		]);
		assert.deepEqual(path, [
			{ x: 300, y: 10 },
			{ x: 300, y: 60 },
			{ x: 40, y: 60 },
			{ x: 90, y: 60 },
			{ x: 90, y: 120 },
		]);
		for (let i = 1; i < path.length; i++)
			assert.notStrictEqual(
				path[i]!.x === path[i - 1]!.x,
				path[i]!.y === path[i - 1]!.y,
			);
	});
});
