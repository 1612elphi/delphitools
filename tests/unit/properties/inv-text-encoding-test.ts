import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import * as morse from 'delphitools-v2/lib/morse';
import * as braille from 'delphitools-v2/lib/braille';
import { decodeJwt } from 'delphitools-v2/lib/jwt';
import { formatJson, parseJson } from 'delphitools-v2/lib/json-format';
import type { IndentId } from 'delphitools-v2/lib/json-format';
import {
	ALPHABETS,
	spellText,
	unspell,
} from 'delphitools-v2/lib/spelling-alphabets';
import {
	parseSubtitles,
	writeSrt,
	writeVtt,
} from 'delphitools-v2/lib/subtitles';
import { transcribe } from 'delphitools-v2/lib/ipa';
import { tokenise } from 'delphitools-v2/lib/shavian/transliterate';
import { heuristicTransliterate } from 'delphitools-v2/lib/shavian/heuristic';
import { parseDictJson } from 'delphitools-v2/lib/shavian/dictionary';
import { tapeOf } from 'delphitools-v2/components/tools/morse-code/layout';
import * as decoder from 'delphitools-v2/components/tools/decoder/engine';
import { codes, valueOf } from 'delphitools-v2/components/tools/decoder/bits';
import {
	decodeBase64,
	encodeBase64,
	labels,
	urlOutcome,
} from 'delphitools-v2/components/tools/encoder/engine';
import { diffLines } from 'delphitools-v2/components/tools/text-diff/diff';
import {
	inspect,
	pieces,
	escapeText,
	stripInvisibles,
} from 'delphitools-v2/components/tools/unicode-inspector/inspect';
import {
	addLineNumbers,
	removeLineNumbers,
	toCamelCase,
} from 'delphitools-v2/components/tools/markdown-writer/text-ops';
import * as base from 'delphitools-v2/components/tools/base-converter/base-number';

function eachString(
	alphabet: string[],
	max: number,
	visit: (text: string) => void,
	prefix = '',
): void {
	if (max === 0) return;
	for (const symbol of alphabet) {
		visit(prefix + symbol);
		eachString(alphabet, max - 1, visit, prefix + symbol);
	}
}

const text = fc.string({ unit: 'binary', maxLength: 40 });
const tricky = fc.string({
	unit: fc.constantFrom(
		'a',
		' ',
		'\n',
		'\u200b',
		'\u200d',
		'\u202e',
		'\u00ad',
		'\u{1f468}',
		'\ufe0f',
		'\u0301',
		'\u0430',
		'\ud800',
	),
	maxLength: 20,
});

module('Property | inv text encoding', function () {
	test('exhaustive: no Object.prototype name decodes as Morse', function (assert) {
		const names = Object.getOwnPropertyNames(Object.prototype);
		for (const name of names) {
			assert.strictEqual(morse.decode(name), '\ufffd', name);
			assert.strictEqual(decoder.morseDecode(name), '', name);
			assert.strictEqual(
				tapeOf(name).glyphs[0]?.label,
				'?',
				name,
			);
		}
	});

	test('exhaustive: a capitals word ends at a number in braille', function (assert) {
		const failing: string[] = [];
		eachString(['A', 'K', 'a', '1', ' '], 4, (value) => {
			if (
				braille.fromBraille(
					braille.toBraille(value),
				) !== value
			)
				failing.push(value);
		});
		assert.deepEqual(failing, []);
	});

	test('exhaustive: rail fence round trips characters outside the BMP', function (assert) {
		const failing: string[] = [];
		eachString(['a', '\u{1f600}'], 5, (value) => {
			for (let rails = 2; rails <= 4; rails++)
				if (
					decoder.railFenceDecode(
						decoder.railFenceEncode(
							value,
							rails,
						),
						rails,
					) !== value
				)
					failing.push(`${value} ${rails}`);
		});
		assert.deepEqual(failing, []);
	});

	test('exhaustive: hexDecode takes two-character strings of hex digits only', function (assert) {
		const chars: string[] = [];
		for (let unit = 0; unit < 256; unit++) {
			const char = String.fromCharCode(unit);
			if (!/\s/.test(char)) chars.push(char);
		}
		const wrong: string[] = [];
		for (const a of chars)
			for (const b of chars) {
				let decoded = true;
				try {
					decoder.hexDecode(a + b);
				} catch {
					decoded = false;
				}
				if (
					decoded !==
					/^(?:[0-9a-f]{2}|0x)$/i.test(a + b)
				)
					wrong.push(a + b);
			}
		assert.deepEqual(wrong, []);
	});

	test('morse: decode(encode) keeps the table characters of each word', function (assert) {
		holds(
			assert,
			fc.property(text, (value) => {
				const want = value
					.toUpperCase()
					.trim()
					.split(/\s+/)
					.map((word) =>
						[...word]
							.filter((c) =>
								Object.hasOwn(
									morse.MORSE,
									c,
								),
							)
							.join(''),
					)
					.filter(Boolean)
					.join(' ');
				return (
					morse.decode(morse.encode(value)) ===
					want
				);
			}),
		);
	});

	test('braille: round trip without ? and ", and read conserves the cells', function (assert) {
		const plain = fc.string({
			unit: fc.constantFrom(..."aAkKzZ01959 ,.-(/'"),
			maxLength: 30,
		});
		holds(
			assert,
			fc.property(
				plain,
				(value) =>
					braille.fromBraille(
						braille.toBraille(value),
					) === value,
			),
		);
		holds(
			assert,
			fc.property(
				text,
				(value) =>
					braille
						.read(value)
						.map((r) => r.cells)
						.join('') === value,
			),
		);
	});

	test('jwt: decodeJwt never throws', function (assert) {
		const segment = fc.string({
			unit: fc.constantFrom(...'eyJhbGciOiJ9_-.=A0'),
			maxLength: 30,
		});
		holds(
			assert,
			fc.property(fc.oneof(text, segment), (value) => {
				decodeJwt(value);
				return true;
			}),
		);
	});

	test('json: format is idempotent and parseJson never throws', function (assert) {
		const indents: IndentId[] = ['2', '4', 'tab', 'minify'];
		holds(
			assert,
			fc.property(
				fc.jsonValue(),
				fc.constantFrom(...indents),
				(value, indent) => {
					const once = formatJson(value, indent);
					const parsed = parseJson(once);
					return (
						parsed.ok &&
						formatJson(
							parsed.value,
							indent,
						) === once
					);
				},
			),
		);
		holds(
			assert,
			fc.property(text, (value) => {
				const parsed = parseJson(value);
				return (
					parsed.ok ||
					(parsed.error.position >= 0 &&
						parsed.error.position <=
							value.length)
				);
			}),
		);
	});

	test('spelling: unspell(spellText) round trips words of table letters', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(...ALPHABETS),
				fc.array(fc.integer({ min: 0, max: 999 }), {
					minLength: 1,
					maxLength: 12,
				}),
				(alphabet, picks) => {
					const keys = Object.keys(
						alphabet.words,
					);
					const value = picks
						.map(
							(p) =>
								keys[
									p %
										keys.length
								],
						)
						.join('');
					return (
						unspell(
							spellText(
								value,
								alphabet,
							),
							alphabet,
						) === value
					);
				},
			),
		);
	});

	test('subtitles: SRT and VTT parse back to the cues written', function (assert) {
		const cue = fc.record({
			start: fc.integer({ min: 0, max: 360_000_000 }),
			end: fc.integer({ min: 0, max: 360_000_000 }),
			text: fc.stringMatching(
				/^[a-z>-]{1,6}( [a-z>-]{1,6}){0,3}(\n[a-z>-]{1,6}( [a-z>-]{1,6}){0,3}){0,2}$/,
			),
		});
		holds(
			assert,
			fc.property(fc.array(cue, { maxLength: 6 }), (cues) => {
				const srt = parseSubtitles(writeSrt(cues));
				const vtt = parseSubtitles(writeVtt(cues));
				return (
					JSON.stringify(srt) ===
						JSON.stringify(cues) &&
					JSON.stringify(vtt) ===
						JSON.stringify(cues)
				);
			}),
		);
	});

	test('ipa and shavian: tokens rebuild the text', function (assert) {
		holds(
			assert,
			fc.property(text, (value) => {
				const ipa = transcribe(value, () => undefined)
					.map((t) => t.value)
					.join('');
				const shavian = tokenise(value)
					.map((t) => t.value)
					.join('');
				return ipa === value && shavian === value;
			}),
			100,
		);
	});

	test('shavian: parseDictJson keeps the phones before a comment', function (assert) {
		const phone = fc.constantFrom(
			'AA1',
			'B',
			'K',
			'IY0',
			'place,',
			'dutch',
		);
		holds(
			assert,
			fc.property(
				fc.array(phone, { maxLength: 5 }),
				fc.option(fc.array(phone, { maxLength: 3 }), {
					nil: undefined,
				}),
				(phones, comment) => {
					const raw = comment
						? [...phones, '#', ...comment]
						: [...phones];
					const parsed = parseDictJson({
						word: raw,
					}).get('word');
					return (
						JSON.stringify(parsed) ===
						JSON.stringify(phones)
					);
				},
			),
		);
	});

	test('text-diff: the diff rebuilds both sides', function (assert) {
		const lines = fc.array(fc.constantFrom('a', 'b', 'c', ''), {
			maxLength: 30,
		});
		holds(
			assert,
			fc.property(lines, lines, (a, b) => {
				const d = diffLines(a.join('\n'), b.join('\n'));
				const old = d
					.filter((l) => l.type !== 'add')
					.map((l) => l.text);
				const next = d
					.filter((l) => l.type !== 'del')
					.map((l) => l.text);
				return (
					old.join('\n') === a.join('\n') &&
					next.join('\n') === b.join('\n')
				);
			}),
		);
	});

	test('decoder: rail fence, Base64, Base32 and hex round trip', function (assert) {
		holds(
			assert,
			fc.property(
				text,
				fc.integer({ min: 1, max: 12 }),
				(value, rails) => {
					if (
						decoder.railFenceDecode(
							decoder.railFenceEncode(
								value,
								rails,
							),
							rails,
						) !== value
					)
						return false;
					if (value.startsWith('\ufeff'))
						return true;
					return [
						[
							decoder.base64Encode,
							decoder.base64Decode,
						],
						[
							decoder.base32Encode,
							decoder.base32Decode,
						],
						[
							decoder.hexEncode,
							decoder.hexDecode,
						],
					].every(
						([encode, decode]) =>
							decode!(
								encode!(value),
							) === value,
					);
				},
			),
		);
	});

	test('unicode-inspector: pieces rebuild the text and stripInvisibles is idempotent', function (assert) {
		holds(
			assert,
			fc.property(fc.oneof(text, tricky), (value) => {
				const rebuilt = pieces(value, inspect(value))
					.map((p) => p.text)
					.join('');
				const once = stripInvisibles(value);
				return (
					rebuilt === value &&
					stripInvisibles(once) === once
				);
			}),
		);
	});

	test('base-converter: read inverts format in every base', function (assert) {
		holds(
			assert,
			fc.property(
				fc.bigInt({ min: 0n, max: base.maxValue }),
				fc.constantFrom(...base.radixes),
				fc.boolean(),
				(value, radix, prefixed) =>
					base.valueOf(
						base.read(
							base.format(
								value,
								radix,
								prefixed,
							),
							radix,
						),
					) === value,
			),
		);
	});

	test.todo(
		'encoder: URL mode does not throw on a lone surrogate',
		function (assert) {
			let threw = false;
			try {
				urlOutcome('\ud800', false);
			} catch {
				threw = true;
			}
			assert.false(threw);
		},
	);

	test.todo(
		'encoder and decoder: Base64 keeps a leading U+FEFF',
		function (assert) {
			assert.strictEqual(
				decodeBase64(encodeBase64('\ufeffa')),
				'\ufeffa',
			);
			assert.strictEqual(
				decoder.base64Decode(
					decoder.base64Encode('\ufeffa'),
				),
				'\ufeffa',
			);
		},
	);

	test.todo(
		'encoder: the bytes EF BB BF are labelled',
		function (assert) {
			assert.strictEqual(
				labels([0xef, 0xbb, 0xbf])[0],
				'\ufeff',
			);
		},
	);

	test.todo(
		'decoder: Base32 takes only its ASCII alphabet',
		function (assert) {
			assert.strictEqual(
				valueOf(codes.base32, '\u0131'),
				undefined,
			);
			assert.throws(() =>
				decoder.base32Decode('\u0131'.repeat(8)),
			);
		},
	);

	test.todo(
		'shavian: the heuristic gives a letter for q',
		function (assert) {
			assert.notDeepEqual(heuristicTransliterate('q'), []);
		},
	);

	test.todo(
		'markdown-writer: removeLineNumbers undoes addLineNumbers',
		function (assert) {
			assert.strictEqual(
				removeLineNumbers(addLineNumbers('  a')),
				'  a',
			);
		},
	);

	test.todo(
		'markdown-writer: toCamelCase is idempotent',
		function (assert) {
			assert.strictEqual(
				toCamelCase(toCamelCase('a b')),
				toCamelCase('a b'),
			);
		},
	);

	test.todo(
		'unicode-inspector: escapeText tells a character from its escape',
		function (assert) {
			assert.notStrictEqual(
				escapeText('\u00e9', 'unicode'),
				escapeText('\\u{E9}', 'unicode'),
			);
		},
	);
});
