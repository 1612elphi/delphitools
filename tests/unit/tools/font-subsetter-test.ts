import { module, test } from 'qunit';
import { glyphMap } from 'delphitools-v2/components/tools/font-subsetter/cmap';
import {
	FORMATS,
	blockedFormats,
	fontFaceCss,
	keptCodes,
	mergeRanges,
	parseRanges,
	selectedRanges,
	subsetName,
	textCodes,
	unicodeRange,
} from 'delphitools-v2/components/tools/font-subsetter/selection';

/** An sfnt holding only a format 4 cmap: A–C by delta to glyphs 1–3, a by glyph array to 5, b to nothing. */
function format4Font(): ArrayBuffer {
	const header = [4, 0, 0, 6, 4, 1, 2];
	const ends = [0x43, 0x62, 0xffff];
	const starts = [0x41, 0x61, 0xffff];
	const deltas = [(1 - 0x41) & 0xffff, 0, 1];
	const rangeOffsets = [0, 4, 0];
	const glyphIds = [5, 0];
	const words = [
		...header,
		...ends,
		0,
		...starts,
		...deltas,
		...rangeOffsets,
		...glyphIds,
	];
	const sub = words.length * 2;
	const buffer = new ArrayBuffer(12 + 16 + 12 + sub);
	const view = new DataView(buffer);
	view.setUint32(0, 0x10000);
	view.setUint16(4, 1);
	[...'cmap'].forEach((c, i) => view.setUint8(12 + i, c.charCodeAt(0)));
	view.setUint32(20, 28);
	view.setUint32(24, 12 + sub);
	view.setUint16(30, 1);
	view.setUint16(32, 3);
	view.setUint16(34, 1);
	view.setUint32(36, 12);
	words.forEach((word, i) => view.setUint16(40 + i * 2, word));
	return buffer;
}

module('Unit | Tool | font-subsetter', function () {
	test('custom ranges read as CSS writes them', function (assert) {
		assert.deepEqual(parseRanges('U+0000-00FF, U+20AC'), {
			ranges: [
				[0, 0xff],
				[0x20ac, 0x20ac],
			],
			invalid: [],
		});
		assert.deepEqual(
			parseRanges('u+4?? 41-5a\n1F600').ranges,
			[
				[0x400, 0x4ff],
				[0x41, 0x5a],
				[0x1f600, 0x1f600],
			],
			'wildcards, no prefix, any separator',
		);
	});

	test('entries that are no range come back as invalid', function (assert) {
		assert.deepEqual(
			parseRanges(
				'U+00FF-0000, U+110000, hello, U+4?-50, U+0041',
			).invalid,
			['U+00FF-0000', 'U+110000', 'hello', 'U+4?-50'],
		);
		assert.deepEqual(parseRanges('  ,  '), {
			ranges: [],
			invalid: [],
		});
	});

	test('text gives its code points, controls left out', function (assert) {
		assert.deepEqual(textCodes('a\n€😀'), [0x61, 0x20ac, 0x1f600]);
	});

	test('ranges merge when they overlap or touch', function (assert) {
		assert.deepEqual(
			mergeRanges([
				[10, 20],
				[0, 4],
				[5, 6],
				[15, 30],
				[40, 40],
			]),
			[
				[0, 6],
				[10, 30],
				[40, 40],
			],
		);
	});

	test('the selection joins text, presets and custom ranges', function (assert) {
		assert.deepEqual(
			selectedRanges('€a', ['digits'], [[0x62, 0x63]]),
			[
				[0x30, 0x39],
				[0x61, 0x63],
				[0x20ac, 0x20ac],
			],
		);
		assert.deepEqual(selectedRanges('', [], []), []);
	});

	test('kept codes are the selected ones the font maps', function (assert) {
		const cmap = new Map([
			[0x20, 3],
			[0x41, 1],
			[0x42, 2],
			[0xa0, 3],
			[0x20ac, 0],
		]);
		const kept = keptCodes(
			[
				[0x20, 0x41],
				[0xa0, 0x20ac],
			],
			cmap,
		);
		assert.deepEqual(kept, [0x20, 0x41, 0xa0]);
	});

	test('unicode-range is the merged selection in hex', function (assert) {
		assert.strictEqual(
			unicodeRange([
				[0x20ac, 0x20ac],
				[0, 0x7f],
				[0x80, 0xff],
				[0x1f600, 0x1f64f],
			]),
			'U+0000-00FF, U+20AC, U+1F600-1F64F',
		);
	});

	test('every font offers four formats, CFF outlines cannot be TTF', function (assert) {
		assert.deepEqual(
			FORMATS.map((f) => `${f.ext} ${f.css}`),
			[
				'woff2 woff2',
				'woff woff',
				'ttf truetype',
				'otf opentype',
			],
		);
		assert.deepEqual(
			blockedFormats(true).map((i) => FORMATS[i]!.ext),
			['ttf'],
		);
		assert.deepEqual(blockedFormats(false), []);
	});

	test('the @font-face rule names the subset file and format', function (assert) {
		const format = FORMATS[0];
		const file = subsetName('Inter Bold.otf', format);
		assert.strictEqual(file, 'Inter Bold-subset.woff2');
		const css = fontFaceCss({
			family: "O'Font",
			file,
			format,
			weight: '700',
			italic: true,
			ranges: [[0, 0x7f]],
		});
		assert.true(css.includes("font-family: 'O\\'Font';"));
		assert.true(
			css.includes(
				"src: url('Inter Bold-subset.woff2') format('woff2');",
			),
		);
		assert.true(css.includes('font-weight: 700;'));
		assert.false(
			css.includes('font-stretch'),
			'no stretch for a static font',
		);
		assert.true(css.includes('font-style: italic;'));
		assert.true(css.includes('unicode-range: U+0000-007F;'));
		assert.true(
			fontFaceCss({
				family: 'V',
				file,
				format,
				weight: '300 800',
				stretch: '75% 100%',
				italic: false,
				ranges: [[0, 0x7f]],
			}).includes(
				'font-weight: 300 800;\n  font-stretch: 75% 100%;\n',
			),
			'a variable font declares its axis ranges',
		);
	});

	test('a format 4 cmap maps by delta and by glyph array', function (assert) {
		assert.deepEqual(
			[...glyphMap(format4Font())],
			[
				[0x41, 1],
				[0x42, 2],
				[0x43, 3],
				[0x61, 5],
			],
		);
	});
});
