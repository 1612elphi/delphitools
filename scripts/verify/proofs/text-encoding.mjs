// usage: bun scripts/verify/proofs/text-encoding.mjs
import { readFileSync } from 'node:fs';
import * as morse from '../../../app/lib/morse.ts';
import * as braille from '../../../app/lib/braille.ts';
import * as jwt from '../../../app/lib/jwt.ts';
import * as spelling from '../../../app/lib/spelling-alphabets.ts';
import * as rhymes from '../../../app/lib/rhymes.ts';
import * as subtitles from '../../../app/lib/subtitles.ts';
import * as ipa from '../../../app/lib/ipa.ts';
import * as shavian from '../../../app/lib/shavian/transliterate.ts';
import { heuristicTransliterate } from '../../../app/lib/shavian/heuristic.ts';
import { parseDictJson } from '../../../app/lib/shavian/dictionary.ts';
import {
	SHAVIAN_LETTERS,
	arpabetToIpa,
	arpabetToShavian,
} from '../../../app/lib/shavian/phoneme-map.ts';
import { reverseIndex, toLatin } from '../../../app/lib/shavian/reverse.ts';
import * as encoder from '../../../app/components/tools/encoder/engine.ts';
import * as decoder from '../../../app/components/tools/decoder/engine.ts';
import * as bits from '../../../app/components/tools/decoder/bits.ts';
import { railPattern } from '../../../app/components/tools/decoder/scene.ts';
import * as diff from '../../../app/components/tools/text-diff/diff.ts';
import * as der from '../../../app/components/tools/cert-decoder/der.ts';
import * as base from '../../../app/components/tools/base-converter/base-number.ts';
import * as inspect from '../../../app/components/tools/unicode-inspector/inspect.ts';
import { tapeOf } from '../../../app/components/tools/morse-code/layout.ts';

const root = new URL('../../../', import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));

let failures = 0;
const show = (value) =>
	JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? `${v}n` : v));

function claim(name, run) {
	const started = performance.now();
	try {
		const count = run();
		console.log(
			`ok ${name} [${count}] ${Math.round(performance.now() - started)} ms`,
		);
	} catch (error) {
		failures++;
		console.log(`FAIL ${name}: ${error.message}`);
	}
}

function check(condition, ...detail) {
	if (!condition) throw new Error(detail.map(show).join(' '));
}

function exactly(found, expected) {
	check(show(found) === show(expected), 'fails on', found.slice(0, 12), 'of', found.length);
}

function eachString(alphabet, max, visit, prefix = '', depth = 0) {
	if (depth === max) return;
	for (const symbol of alphabet) {
		visit(prefix + symbol);
		eachString(alphabet, max, visit, prefix + symbol, depth + 1);
	}
}

function eachScalar(visit) {
	for (let code = 0; code <= 0x10ffff; code++)
		if (code < 0xd800 || code > 0xdfff)
			visit(String.fromCodePoint(code), code);
}

const utf8 = new TextEncoder();
const bytesOf = (text) => [...utf8.encode(text)];
const binary = (bytes) => String.fromCharCode(...bytes);
const hasOwn = (table, key) => Object.hasOwn(table, key);

claim('morse.encode of one UTF-16 code unit is over [.- ] and decode gives back its table characters', () => {
	let count = 0;
	for (let unit = 0; unit < 0x10000; unit++) {
		const char = String.fromCharCode(unit);
		const out = morse.encode(char);
		const want = [...char.toUpperCase()]
			.filter((c) => hasOwn(morse.MORSE, c))
			.join('');
		check(/^[.\- ]*$/.test(out), char, out);
		check(morse.decode(out) === want, char, out, morse.decode(out));
		check(!out || morse.looksLikeMorse(out), char, out);
		count++;
	}
	return `UTF-16 code units, ${count}`;
});

claim('morse.decode, words, timings and tapeOf agree on every Morse string', () => {
	let count = 0;
	const visit = (text) => {
		const words = morse.words(text);
		const codes = words.flat();
		check(codes.every((code) => /^[.-]+$/.test(code)), text, words);
		const decoded = morse.decode(text);
		const canonical = words.map((word) => word.join(' ')).join(' / ');
		if (codes.every((code) => hasOwn(morse.FROM_MORSE, code)))
			check(morse.encode(decoded) === canonical, text, decoded);
		check(morse.decode(canonical) === decoded, text, canonical);
		const timings = morse.timings(text, 1200);
		const total = timings.reduce((sum, t) => sum + t.ms, 0);
		check(total === tapeOf(text).total, text, total, tapeOf(text).total);
		check(
			timings.every((t, i) => t.on === (i % 2 === 0)),
			text,
			timings,
		);
		count++;
	};
	visit('');
	eachString(['.', '-', ' ', '/'], 8, visit);
	return `strings of 0..8 over ". - space /", ${count}`;
});

claim('morse.decode gives U+FFFD for every code that is not in the table', () => {
	let count = 0;
	const visit = (code) => {
		const known = hasOwn(morse.FROM_MORSE, code);
		const decoded = morse.decode(code);
		check(known ? morse.encode(decoded) === code : decoded === '�', code, decoded);
		count++;
	};
	eachString(['.', '-'], 8, visit);
	for (const name of Object.getOwnPropertyNames(Object.prototype)) {
		check(morse.decode(name.replace(/_/g, 'x')) === '�', name, morse.decode(name));
		check(tapeOf(name.replace(/_/g, 'x')).glyphs[0].label === '?', name);
		check(decoder.morseDecode(name) === '', name, decoder.morseDecode(name));
		count++;
	}
	return `dot-dash codes of 1..8 and Object.prototype names, ${count}`;
});

const cells = Array.from({ length: 256 }, (_, i) => String.fromCharCode(0x2800 + i));

claim('braille.read conserves its cells and indicators give no text', () => {
	let count = 0;
	const visit = (text) => {
		const readings = braille.read(text);
		check(readings.map((r) => r.cells).join('') === text, text, readings);
		check(
			readings.every((r) => r.kind !== 'indicator' || r.text === ''),
			text,
			readings,
		);
		count++;
	};
	eachString(cells, 2, visit);
	eachString(cells.slice(0, 64), 3, (text) => {
		if ([...text].length === 3) visit(text);
	});
	return `all strings of 1..2 of the 256 cells and all triples of the 64 six-dot cells, ${count}`;
});

claim('braille.dots inverts braille.cell and is empty off the block', () => {
	let count = 0;
	for (let mask = 1; mask < 256; mask++) {
		const dots = [1, 2, 3, 4, 5, 6, 7, 8].filter((d) => mask & (1 << (d - 1)));
		check(braille.dots(braille.cell(dots.join(''))) === dots.join('-'), mask);
		count++;
	}
	for (let unit = 0; unit < 0x10000; unit++) {
		const inBlock = unit > 0x2800 && unit <= 0x28ff;
		check((braille.dots(String.fromCharCode(unit)) !== '') === inBlock, unit);
		count++;
	}
	return `dot sets 255 + UTF-16 code units 65536, ${count}`;
});

claim('braille round trip of one code unit fails only on the lone double quote', () => {
	const failing = [];
	let count = 0;
	for (let unit = 0; unit < 0x10000; unit++) {
		if (unit >= 0x2800 && unit <= 0x28ff) continue;
		const char = String.fromCharCode(unit);
		if (braille.fromBraille(braille.toBraille(char)) !== char) failing.push(char);
		count++;
	}
	exactly(failing, ['"']);
	return `UTF-16 code units outside U+2800..28FF, ${count}`;
});

claim('braille round trip holds on every short text without ? and "', () => {
	const failing = [];
	let count = 0;
	eachString(['a', 'k', 'A', 'K', '1', ' ', ',', '.', '-', '(', '/', "'"], 5, (text) => {
		if (braille.fromBraille(braille.toBraille(text)) !== text) failing.push(text);
		count++;
	});
	exactly(failing, []);
	return `strings of 1..5 over "a k A K 1 space , . - ( / '", ${count}`;
});

const base64Url = (bytes) =>
	btoa(binary(bytes)).replace(/\+/g, '-').replace(/\//g, '_');

claim('jwt.base64UrlToBytes inverts base64url, padded or not', () => {
	let count = 0;
	const visit = (bytes) => {
		const padded = base64Url(bytes);
		for (const text of [padded, padded.replace(/=+$/, '')]) {
			const back = jwt.base64UrlToBytes(text);
			check(back !== null && show([...back]) === show(bytes), bytes, text);
		}
		count++;
	};
	visit([]);
	for (let a = 0; a < 256; a++) {
		visit([a]);
		for (let b = 0; b < 256; b++) visit([a, b]);
	}
	return `byte strings of 0..2, ${count}`;
});

claim('jwt.base64UrlToBytes takes only the base64url alphabet', () => {
	let count = 0;
	for (let unit = 0; unit < 0x10000; unit++) {
		const char = String.fromCharCode(unit);
		check(jwt.base64UrlToBytes(char) === null || char === '=', char);
		const two = jwt.base64UrlToBytes(`A${char}`);
		check((two !== null) === /^[A-Za-z0-9_-]$/.test(char), char);
		count++;
	}
	return `UTF-16 code units alone and after "A", ${count}`;
});

const canonical = (char, alphabet) =>
	hasOwn(alphabet.words, char)
		? char
		: hasOwn(alphabet.words, char.toUpperCase())
			? char.toUpperCase()
			: /\s/.test(char)
				? ' '
				: char;

claim('spelling: unspell(spellText) gives back every code unit as its table letter, except the word separator /', () => {
	const failing = [];
	let count = 0;
	for (const alphabet of spelling.ALPHABETS)
		for (let unit = 0; unit < 0x10000; unit++) {
			const char = String.fromCharCode(unit);
			const back = spelling.unspell(spelling.spellText(char, alphabet), alphabet);
			if (back !== canonical(char, alphabet)) failing.push(`${alphabet.id} ${char} ${back}`);
			count++;
		}
	exactly(failing, ['nato /  ', 'din5009 /  ', 'german /  ']);
	return `3 alphabets x UTF-16 code units, ${count}; "/" spells as the separator and reads back as a space`;
});

claim('spelling: unspell(spellText) round trips every text of table letters and spaces', () => {
	let count = 0;
	for (const alphabet of spelling.ALPHABETS) {
		const keys = Object.keys(alphabet.words);
		check(
			new Set(Object.values(alphabet.words).map((w) => w.toLowerCase().replace(/-/g, ''))).size ===
				keys.length,
			alphabet.id,
		);
		eachString([...keys, ' '], 3, (text) => {
			const spelled = spelling.spellText(text, alphabet);
			check(spelling.unspell(spelled, alphabet) === text, alphabet.id, text, spelled);
			if ([...text].length > 1)
				check(spelling.looksSpelled(spelled, alphabet), alphabet.id, text);
			count++;
		});
	}
	return `strings of 1..3 over each table and space, ${count}`;
});

const core = parseDictJson(json('app/lib/shavian/dictionary-core.json'));

claim('rhymes: the index partitions the dictionary and rhymesFor lists the rest of the class', () => {
	let count = 0;
	const none = new Map();
	for (const mode of ['perfect', 'near']) {
		const index = rhymes.indexRhymes(core, mode);
		let indexed = 0;
		for (const words of index.values()) indexed += words.length;
		let keyed = 0;
		for (const [word, phones] of core) {
			const key = rhymes.rhymeKey(phones, mode);
			check(Boolean(key) === rhymes.syllablesOf(phones) > 0, word);
			if (key) keyed++;
			const groups = rhymes.rhymesFor(word, core, index, mode, none);
			const listed = groups.flatMap((g) => g.words);
			check(listed.length === (key ? index.get(key).length - 1 : 0), word, mode);
			check(!listed.includes(word), word);
			check(
				groups.every(
					(g, i) =>
						(i === 0 || groups[i - 1].syllables < g.syllables) &&
						g.words.every(
							(w) =>
								rhymes.syllablesOf(core.get(w)) === g.syllables &&
								rhymes.rhymeKey(core.get(w), mode) === key,
						),
				),
				word,
				mode,
			);
			count++;
		}
		check(indexed === keyed, mode, indexed, keyed);
	}
	const near = new Map();
	for (const phones of core.values()) {
		const perfect = rhymes.rhymeKey(phones, 'perfect');
		const key = rhymes.rhymeKey(phones, 'near');
		check((near.get(perfect) ?? key) === key, perfect);
		near.set(perfect, key);
	}
	return `core dictionary words x 2 modes, ${count}`;
});

claim('shavian and ipa: every dictionary sound has a letter, and tokenise spells as spellingOf', () => {
	shavian.setCoreDictionary(core);
	const index = reverseIndex(core, new Map());
	let count = 0;
	let plain = 0;
	for (const [word, phones] of core) {
		for (const phone of phones)
			check(arpabetToShavian(phone) && arpabetToIpa(phone), word, phone);
		const spelled = shavian.spellingOf(word, phones);
		check(spelled, word);
		check(index.get(spelled).includes(word), word, spelled);
		const back = toLatin(spelled, index);
		check(back.length === 1 && back[0].candidates.includes(word), word, back);
		count++;
		if (!/^[a-z']+$/.test(word)) continue;
		plain++;
		const tokens = shavian.tokenise(word);
		check(tokens.length === 1 && tokens[0].gloss.shavian === spelled, word, tokens);
		const [token] = ipa.transcribe(word, (w) => core.get(w));
		check(!token.guess && token.ipa === token.symbols.join(''), word, token);
		check(!token.symbols.includes('?'), word, token);
		check(token.symbols.filter((s) => s === 'ˈ').length <= 1, word, token);
	}
	shavian.setCoreDictionary(new Map());
	return `core dictionary words, ${count}; ${plain} spelt in a-z and apostrophe`;
});

claim('shavian: every sound of the full dictionary has a letter', () => {
	const full = parseDictJson(json('public/data/shavian-dictionary-full.json'));
	let count = 0;
	for (const [word, phones] of full) {
		for (const phone of phones)
			check(arpabetToShavian(phone) && arpabetToIpa(phone), word, phone);
		count++;
	}
	return `full dictionary words, ${count}`;
});

claim('shavian.heuristicTransliterate gives only Shavian letters and drops only gh, q and a lone final e', () => {
	const letters = new Set(SHAVIAN_LETTERS.map((l) => l.shavian));
	const silent = [];
	let count = 0;
	eachString([..."abcdefghijklmnopqrstuvwxyz'"], 3, (word) => {
		const out = heuristicTransliterate(word);
		check(out.every((p) => letters.has(p.shavian) && p.ipa), word, out);
		if (!out.length && /[a-z]/.test(word)) silent.push(word);
		count++;
	});
	exactly(silent, [
		'gh', 'ghe', 'ghq', "gh'", 'q', 'qgh', 'qq', 'qqe', 'qqq', "qq'", "q'",
		"q'e", "q'q", "q''", "'gh", "'q", "'qe", "'qq", "'q'", "''e", "''q",
	]);
	return `strings of 1..3 over a-z and apostrophe, ${count}`;
});

claim('subtitles.parseTimestamp inverts formatTimestamp', () => {
	let count = 0;
	const visit = (ms) => {
		for (const separator of [',', '.'])
			check(
				subtitles.parseTimestamp(subtitles.formatTimestamp(ms, separator)) === ms,
				ms,
				separator,
			);
		count++;
	};
	for (let ms = 0; ms <= 3_600_000; ms++) visit(ms);
	for (let s = 3601; s <= 360_000; s++) for (const ms of [0, 1, 999]) visit(s * 1000 + ms);
	return `every ms of the first hour, then ms 0, 1 and 999 of every second to 100 h, ${count}`;
});

function lcsLength(a, b) {
	let row = new Array(b.length + 1).fill(0);
	for (const x of a) {
		const next = [0];
		b.forEach((y, j) =>
			next.push(x === y ? row[j] + 1 : Math.max(row[j + 1], next[j])),
		);
		row = next;
	}
	return row[b.length];
}

function sequences(symbols, max) {
	const out = [[]];
	for (let from = 0, length = 0; length < max; length++) {
		const to = out.length;
		for (let i = from; i < to; i++)
			for (const symbol of symbols) out.push([...out[i], symbol]);
		from = to;
	}
	return out;
}

function checkDiff(a, b) {
	const d = diff.diffSequences(a, b);
	const old = d.filter((line) => line.type !== 'add');
	const next = d.filter((line) => line.type !== 'del');
	check(show(old.map((line) => line.text)) === show(a), a, b, d);
	check(show(next.map((line) => line.text)) === show(b), a, b, d);
	check(old.every((line, i) => line.oldLine === i + 1), a, b, d);
	check(next.every((line, i) => line.newLine === i + 1), a, b, d);
	const same = d.filter((line) => line.type === 'same').length;
	check(same === lcsLength(a, b), a, b, same);
	const { blocks, oldLengths, newLengths } = diff.ribbonBlocks(d);
	check(oldLengths.length === a.length && newLengths.length === b.length, a, b);
	let left = 0;
	let right = 0;
	blocks.forEach((block, i) => {
		check(block.left[0] === left && block.right[0] === right, a, b, blocks);
		check(i === 0 || blocks[i - 1].kind !== block.kind, a, b, blocks);
		[, left] = block.left;
		[, right] = block.right;
	});
	check(left === a.length && right === b.length, a, b, blocks);
	const marks = diff.sideMarks(d, diff.rowSpans(d));
	check(
		Object.keys(marks.old).length === a.length &&
			Object.keys(marks.new).length === b.length,
		a,
		b,
		marks,
	);
}

claim('text-diff: the diff rebuilds both sides, numbers them, is minimal, and its blocks tile both sides', () => {
	let count = 0;
	for (const [symbols, max] of [
		[['x y', 'x z', ''], 5],
		[['p', 'q'], 7],
	]) {
		const all = sequences(symbols, max);
		for (const a of all)
			for (const b of all) {
				checkDiff(a, b);
				count++;
			}
	}
	const long = Array.from({ length: 2000 }, (_, i) => `a${i}`);
	checkDiff(long, long.map((line) => `${line}!`).reverse().slice(0, 2001));
	return `pairs of sequences of 0..5 over 3 lines and of 0..7 over 2 lines, ${count}`;
});

const sign = (code, char) =>
	code === 0x20
		? '␣'
		: code === 0x0a
			? '↵'
			: code === 0x09
				? '⇥'
				: code < 0x21 || code === 0x7f
					? code.toString(16).toUpperCase().padStart(2, '0')
					: char;

claim('encoder: Base64 and URL escapes round trip every character', () => {
	const failing = [];
	let count = 0;
	eachScalar((char) => {
		const b64 = encoder.encodeBase64(char);
		check(/^[A-Za-z0-9+/]+={0,2}$/.test(b64) && b64.length % 4 === 0, char, b64);
		const back = encoder.decodeBase64(b64);
		const loose = b64.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
		check(encoder.decodeBase64(loose) === back, char, loose);
		if (back !== char) failing.push(char);
		const escaped = encoder.urlOutcome(char, false).text;
		check(/^(?:[A-Za-z0-9\-_.!~*'()]|%[0-9A-F]{2})+$/.test(escaped), char, escaped);
		check(encoder.urlOutcome(escaped, true).text === char, char, escaped);
		count++;
	});
	exactly(failing, ['\ufeff']);
	return `Unicode scalar values, ${count}; Base64 fails only on U+FEFF`;
});

claim('encoder: byte labels and the URL picture name every character but U+FEFF', () => {
	const failing = [];
	let count = 0;
	eachScalar((char, code) => {
		const bytes = bytesOf(char);
		const names = encoder.labels(bytes);
		check(names.length === bytes.length, char, names);
		const named = names[0] === sign(code, char) && names.slice(1).every((n) => n === '');
		const bottom = char === ' ' ? '␣' : char;
		const escaped = encodeURIComponent(char);
		const pairs = encoder.urlDecodePairs(escaped);
		check(pairs.length === 1, char, pairs);
		check(pairs[0].top === escaped || pairs[0].newline, char, pairs);
		if (!named || pairs[0].bottom !== bottom) failing.push(char);
		const [pair] = encoder.urlEncodePairs(char);
		check(pair.newline || pair.bottom === escaped, char, pair);
		count++;
	});
	exactly(failing, ['\ufeff']);
	return `Unicode scalar values, ${count}; byte labels and URL-picture text of EF BB BF are empty`;
});

claim('encoder: a lone surrogate encodes as U+FFFD in Base64 and throws in URL mode', () => {
	let count = 0;
	for (let unit = 0xd800; unit < 0xe000; unit++) {
		const char = String.fromCharCode(unit);
		check(encoder.encodeBase64(char) === encoder.encodeBase64('�'), unit);
		for (const run of [
			() => encoder.urlOutcome(char, false),
			() => encoder.urlEncodePairs(char),
		]) {
			let threw = false;
			try {
				run();
			} catch {
				threw = true;
			}
			check(threw, unit);
		}
		count++;
	}
	return `lone surrogates, ${count}; counterexample to "the encoder never throws"`;
});

const bitsOf = (bytes) => bytes.map((b) => b.toString(2).padStart(8, '0')).join('');
const slotBits = (slots) =>
	slots
		.filter((s) => s === 'one' || s === 'zero')
		.map((s) => (s === 'one' ? 1 : 0))
		.join('');

claim('encoder: the Base64 picture regroups the bytes into the characters btoa gives', () => {
	let count = 0;
	const visit = (bytes) => {
		const b64 = btoa(binary(bytes));
		const reading = encoder.encoding(bytes);
		check(reading.count === 1, bytes);
		const [group] = reading.groups(0, 1);
		check(group.slots.length === encoder.slotsPerGroup, bytes);
		check(group.bottom.map((u) => u.label).join('') === b64, bytes, group.bottom);
		check(slotBits(group.slots) === bitsOf(bytes), bytes, group.slots);
		const [back] = encoder.decoding(b64).groups(0, 1);
		check(back.top.map((u) => u.label).join('') === b64, bytes, back.top);
		check(slotBits(back.slots) === bitsOf(bytes), bytes, back.slots);
		check(
			show(back.bottom.slice(0, bytes.length).map((u) => u.label)) ===
				show(encoder.labels(bytes)),
			bytes,
			back.bottom,
		);
		count++;
	};
	for (let a = 0; a < 256; a++) {
		visit([a]);
		for (let b = 0; b < 256; b++) visit([a, b]);
	}
	return `byte strings of 1..2, ${count}`;
});

claim('encoder: a window of groups labels as the whole does', () => {
	let count = 0;
	eachString(['\x41', '\xc2', '\xe2', '\xf0', '\x9f', '\x98', '\x80'], 6, (text) => {
		if (text.length !== 6) return;
		const bytes = Array.from(text, (c) => c.charCodeAt(0));
		const reading = encoder.encoding(bytes);
		check(show(reading.groups(1, 2)[0]) === show(reading.groups(0, 2)[1]), bytes);
		const back = encoder.decoding(btoa(text));
		check(show(back.groups(1, 2)[0]) === show(back.groups(0, 2)[1]), bytes);
		count++;
	});
	return `6-byte strings over 41 C2 E2 F0 9F 98 80, ${count}`;
});

claim('decoder: caesarShift by -s inverts s and keeps each letter in its case', () => {
	let count = 0;
	for (let unit = 0; unit < 0x10000; unit++) {
		const char = String.fromCharCode(unit);
		const kind = /[A-Z]/.test(char) ? 0 : /[a-z]/.test(char) ? 1 : 2;
		for (let shift = 0; shift < 26; shift++) {
			const out = decoder.caesarShift(char, shift);
			check(decoder.caesarShift(out, -shift) === char, char, shift);
			check(
				kind === 2
					? out === char
					: (kind ? /^[a-z]$/ : /^[A-Z]$/).test(out),
				char,
				shift,
			);
			count++;
		}
		check(decoder.rot47(decoder.rot47(char)) === char, char);
		check((decoder.rot47(char) !== char) === (unit >= 33 && unit <= 126), char);
		check(decoder.atbash(decoder.atbash(char)) === char, char);
	}
	for (const letter of 'azAZ')
		for (let shift = -80; shift <= 80; shift++)
			check(
				decoder.caesarShift(letter, shift) ===
					decoder.caesarShift(letter, ((shift % 26) + 26) % 26),
				letter,
				shift,
			);
	return `UTF-16 code units x 26 shifts, ${count}; rot47 and atbash involutions on the same units`;
});

const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'];
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

claim('decoder: affine and vigenere decode what they encode, for every key', () => {
	let count = 0;
	for (let a = 0; a < 26; a++) {
		const coprime = gcd(a, 26) === 1;
		check(decoder.AFFINE_COPRIMES.includes(a) === coprime, a);
		const inverse = decoder.modInverse(a, 26);
		check(coprime ? (a * inverse) % 26 === 1 : inverse === null, a, inverse);
		for (let b = 0; b < 26; b++) {
			if (!coprime) {
				let threw = false;
				try {
					decoder.affine('a', a, b, false);
				} catch {
					threw = true;
				}
				check(threw, a, b);
				continue;
			}
			for (const letter of letters) {
				const out = decoder.affine(letter, a, b, true);
				check(decoder.affine(out, a, b, false) === letter, a, b, letter);
				check(/[A-Z]/.test(letter) === /[A-Z]/.test(out) && /^[A-Za-z]$/.test(out), a, b, letter);
				count++;
			}
		}
	}
	for (const key of letters)
		for (const letter of letters) {
			const out = decoder.vigenere(letter, key, true);
			check(decoder.vigenere(out, key, false) === letter, key, letter);
			check(out === decoder.caesarShift(letter, key.toUpperCase().charCodeAt(0) - 65), key, letter);
			count++;
		}
	return `affine: 12 a x 26 b x 52 letters; vigenere: 52 key letters x 52 letters, ${count}`;
});

claim('decoder: Morse, A1Z26 and Bacon decode what they encode', () => {
	const table = [...Object.keys(morse.MORSE), ' '];
	let count = 0;
	eachString(table, 3, (text) => {
		const want = text.replace(/ +/g, ' ');
		const back = decoder.morseDecode(decoder.morseEncode(text));
		check(back === want, text, decoder.morseEncode(text), back);
		count++;
	});
	eachString(['A', 'J', 'Z', 'k', ' ', '!', '7'], 5, (text) => {
		const upper = text.toUpperCase();
		const a1 = decoder.a1z26Decode(decoder.a1z26Encode(text));
		check(a1 === upper.replace(/ +/g, ' ').replace(/[^A-Z ]/g, ''), text, a1);
		const bacon = decoder.baconDecode(decoder.baconEncode(text));
		check(bacon === upper.replace(/[^A-Z]/g, ''), text, bacon);
		count++;
	});
	for (let n = 0; n < 32; n++) {
		const code = n.toString(2).padStart(5, '0').replace(/0/g, 'A').replace(/1/g, 'B');
		check(decoder.baconDecode(code) === (n < 26 ? String.fromCharCode(65 + n) : '?'), code);
		count++;
	}
	for (let n = -3; n <= 30; n++) {
		const want = n >= 1 && n <= 26 ? String.fromCharCode(64 + n) : '';
		check(decoder.a1z26Decode(String(Math.abs(n))) === (n < 0 ? decoder.a1z26Decode(String(-n)) : want), n);
	}
	return `Morse: strings of 1..3 over the table and space; A1Z26 and Bacon: strings of 1..5 over "A J Z k space ! 7"; the 32 Bacon codes, ${count}`;
});

claim('decoder: rail fence decode inverts encode and the picture lays the same rails', () => {
	let count = 0;
	for (let length = 0; length <= 64; length++) {
		const text = String.fromCharCode(...Array.from({ length }, (_, i) => 0x100 + i));
		for (let rails = 1; rails <= 70; rails++) {
			const out = decoder.railFenceEncode(text, rails);
			check(decoder.railFenceDecode(out, rails) === text, length, rails);
			if (rails > 1) {
				const pattern = railPattern(length, rails);
				const laid = [...text]
					.map((char, i) => [pattern[i], i, char])
					.sort((a, b) => a[0] - b[0] || a[1] - b[1])
					.map(([, , char]) => char)
					.join('');
				check(laid === out, length, rails);
			}
			count++;
		}
	}
	return `texts of 0..64 distinct characters x 1..70 rails, ${count}`;
});

claim('decoder: rail fence round trips characters outside the BMP', () => {
	let count = 0;
	eachString(['a', 'b', '😀', '𝒳'], 6, (text) => {
		for (let rails = 2; rails <= 4; rails++)
			check(
				decoder.railFenceDecode(decoder.railFenceEncode(text, rails), rails) === text,
				text,
				rails,
			);
		count++;
	});
	return `strings of 1..6 over "a b 😀 𝒳" x 2..4 rails, ${count}`;
});

const codecs = [
	['base64', decoder.base64Encode, decoder.base64Decode, /^[A-Za-z0-9+/]+={0,2}$/],
	['base32', decoder.base32Encode, decoder.base32Decode, /^[A-Z2-7]+=*$/],
	['hex', decoder.hexEncode, decoder.hexDecode, /^[0-9a-f]{2}(?: [0-9a-f]{2})*$/],
	['binary', decoder.binaryEncode, decoder.binaryDecode, /^[01]{8}(?: [01]{8})*$/],
];

claim('decoder: Base64, Base32, hex and binary round trip every character', () => {
	let count = 0;
	for (const [name, encode, decode, shape] of codecs) {
		const failing = [];
		eachScalar((char) => {
			const out = encode(char);
			check(shape.test(out), name, char, out);
			if (decode(out) !== char) failing.push(char);
			count++;
		});
		exactly(failing, ['\ufeff']);
		check(encode('').length % (name === 'base32' ? 8 : 1) === 0, name);
	}
	return `4 codes x Unicode scalar values, ${count}; each fails only on U+FEFF`;
});

claim('decoder: hexDecode takes hex digits only', () => {
	const wrong = [];
	let count = 0;
	const chars = [];
	for (let unit = 0; unit < 256; unit++) {
		const char = String.fromCharCode(unit);
		if (!/\s/.test(char)) chars.push(char);
	}
	for (const a of chars)
		for (const b of chars) {
			const text = a + b;
			let decoded = true;
			try {
				decoder.hexDecode(text);
			} catch {
				decoded = false;
			}
			if (decoded !== /^(?:[0-9a-f]{2}|0x)$/i.test(text)) wrong.push(text);
			count++;
		}
	exactly(wrong, []);
	return `pairs of the non-space characters U+0000..00FF, ${count}`;
});

claim('decoder bits: valueOf reads the code alphabet', () => {
	const stray = [];
	let count = 0;
	const want = {
		base64: /^[A-Za-z0-9+/_-]$/,
		base32: /^[A-Za-z2-7]$/,
		hex: /^[0-9A-Fa-f]$/,
		binary: /^[01]$/,
	};
	for (const [name, code] of Object.entries(bits.codes))
		for (let unit = 0; unit < 0x10000; unit++) {
			const char = String.fromCharCode(unit);
			if ((bits.valueOf(code, char) !== undefined) !== want[name].test(char))
				stray.push(`${name} U+${unit.toString(16)}`);
			count++;
		}
	exactly(stray, ['base32 U+131', 'base32 U+17f', 'base32 U+fb05', 'base32 U+fb06']);
	return `4 codes x UTF-16 code units, ${count}; Base32 also reads U+0131 ı, U+017F ſ, U+FB05 ﬅ, U+FB06 ﬆ`;
});

claim('decoder bits: the picture spells what the engine encodes and reads it back', () => {
	let count = 0;
	const visit = (bytes) => {
		const text = binary(bytes);
		for (const [name, encode] of codecs) {
			const code = bits.codes[name];
			const encoded = encode(text).replace(/\s/g, '');
			const reading = bits.encoding(bytes, code);
			const spelled = reading
				.groups(0, reading.count)
				.flatMap((g) => g.bottom.map((u) => u.label))
				.join('');
			check(spelled === encoded, name, bytes, spelled, encoded);
			const back = bits.decoding(bits.encoded(encoded, name), code);
			const groups = back.groups(0, back.count);
			check(
				groups.flatMap((g) => g.top.map((u) => u.label)).join('') === encoded,
				name,
				bytes,
			);
			check(
				slotBits(groups.flatMap((g) => g.slots)).startsWith(bitsOf(bytes)),
				name,
				bytes,
			);
			count++;
		}
	};
	for (let a = 0; a < 128; a++) {
		visit([a]);
		for (let b = 0; b < 128; b++) visit([a, b]);
	}
	return `4 codes x ASCII byte strings of 1..2, ${count}`;
});

claim('unicode-inspector: escapeText escapes all but printable ASCII and each escape names its code point', () => {
	let count = 0;
	eachScalar((char, code) => {
		const plain = (code >= 0x20 && code <= 0x7e) || code === 0x0a || code === 0x09;
		const hexed = code.toString(16).toUpperCase();
		check(inspect.escapeText(char, 'unicode') === (plain ? char : `\\u{${hexed}}`), char);
		check(inspect.escapeText(char, 'html') === (plain ? char : `&#x${hexed};`), char);
		const js = inspect.escapeText(char, 'js');
		check(plain ? js === char : JSON.parse(`"${js}"`) === char, char, js);
		const counts = inspect.countText(char);
		check(
			counts.codePoints === 1 &&
				counts.utf16 === char.length &&
				counts.utf8 === utf8.encode(char).length,
			char,
			counts,
		);
		check(inspect.CATEGORY_NAMES[inspect.generalCategory(char)], char);
		count++;
	});
	return `Unicode scalar values, ${count}`;
});

const unescapeHtml = (text) =>
	text.replace(/&(amp|lt|gt);/g, (_all, name) =>
		name === 'amp' ? '&' : name === 'lt' ? '<' : '>',
	);

claim('unicode-inspector: escapeHtml leaves no markup and unescapes to the text', () => {
	let count = 0;
	eachString(['&', '<', '>', 'a', 'm', 'p', 'l', 't', 'g', ';'], 5, (text) => {
		const out = inspect.escapeHtml(text);
		check(!/[<>]/.test(out) && unescapeHtml(out) === text, text, out);
		count++;
	});
	return `strings of 1..5 over "& < > a m p l t g ;", ${count}`;
});

claim('unicode-inspector: stripInvisibles leaves nothing it would strip, and the pieces rebuild the text', () => {
	let count = 0;
	const symbols = ['a', ' ', '\u200b', '\u200d', '\u202e', '\u00ad', '👨', '\ufe0f', '\u0301', 'а'];
	eachString(symbols, 4, (text) => {
		const marks = inspect.inspect(text);
		check(
			inspect.pieces(text, marks).map((p) => p.text).join('') === text,
			text,
		);
		check(
			marks.every((m) => 0 <= m.start && m.start < m.end && m.end <= text.length),
			text,
			marks,
		);
		const stripped = inspect.stripInvisibles(text);
		check(inspect.stripInvisibles(stripped) === stripped, text, stripped);
		count++;
	});
	return `strings of 1..4 over a, space, ZWSP, ZWJ, RLO, SHY, 👨, VS16, U+0301, Cyrillic а, ${count}`;
});

const derErrors = new Set(['Truncated DER', 'Unsupported tag', 'Bad DER length']);

claim('cert-decoder: readTlv gives an element inside its bytes or a DER error', () => {
	let count = 0;
	const visit = (bytes) => {
		let tlv;
		try {
			tlv = der.readTlv(bytes);
		} catch (error) {
			check(error instanceof Error && derErrors.has(error.message), [...bytes], String(error));
		}
		if (tlv) {
			const header = tlv.whole.length - tlv.body.length;
			check(
				tlv.tag === bytes[0] &&
					tlv.whole.byteOffset === bytes.byteOffset &&
					tlv.whole.length <= bytes.length &&
					header >= 2 &&
					tlv.body.byteOffset === bytes.byteOffset + header,
				[...bytes],
			);
		}
		count++;
	};
	const buffer = new Uint8Array(3);
	visit(buffer.subarray(0, 0));
	for (let a = 0; a < 256; a++) {
		buffer[0] = a;
		visit(buffer.subarray(0, 1));
		for (let b = 0; b < 256; b++) {
			buffer[1] = b;
			visit(buffer.subarray(0, 2));
			if (a !== 0x30 && a !== 0x3f) continue;
			for (let c = 0; c < 256; c++) {
				buffer[2] = c;
				visit(buffer);
			}
		}
	}
	return `byte strings of 0..2, and of 3 under tags 30 and 3F, ${count}`;
});

claim('cert-decoder: PEM, hex, bit length and OIDs read back', () => {
	let count = 0;
	const visit = (bytes) => {
		const body = Uint8Array.from(bytes);
		const pem = der.toPem(body, 'CERTIFICATE');
		const inside = pem.replace(/-----[^-]+-----/g, '');
		check(show([...der.fromBase64(inside)]) === show(bytes), bytes, pem);
		check(
			show(der.hex(body).split(':').map((h) => parseInt(h, 16))) === show(bytes),
			bytes,
		);
		const magnitude = BigInt(`0x${der.hex(body, '') || '0'}`);
		check(
			der.bitLength(body) === (magnitude ? magnitude.toString(2).length : 0),
			bytes,
			der.bitLength(body),
		);
		count++;
	};
	for (let a = 0; a < 256; a++) {
		visit([a]);
		for (let b = 0; b < 256; b++) visit([a, b]);
	}
	const base128 = (value) => {
		const out = [value & 0x7f];
		for (let rest = value >> 7; rest; rest >>= 7) out.unshift((rest & 0x7f) | 0x80);
		return out;
	};
	for (let first = 0; first < 3; first++)
		for (let second = 0; second < (first === 2 ? 200 : 40); second++)
			for (let third = 0; third < 2048; third += 1) {
				const body = Uint8Array.from([
					...base128(first * 40 + second),
					...base128(third),
				]);
				check(der.oid(body) === `${first}.${second}.${third}`, first, second, third);
				count++;
			}
	return `byte strings of 1..2; OIDs 0..1 . 0..39 . 0..2047 and 2 . 0..199 . 0..2047, ${count}`;
});

claim('cert-decoder: UTCTime reads every day of its century', () => {
	let count = 0;
	const two = (n) => String(n).padStart(2, '0');
	for (
		let at = Date.UTC(1950, 0, 1, 12, 34, 56);
		at < Date.UTC(2050, 0, 1);
		at += 86_400_000
	) {
		const date = new Date(at);
		const text =
			two(date.getUTCFullYear() % 100) +
			two(date.getUTCMonth() + 1) +
			two(date.getUTCDate()) +
			'123456Z';
		const body = Uint8Array.from(text, (c) => c.charCodeAt(0));
		check(der.time({ tag: 0x17, body, whole: body }).getTime() === at, text);
		const long = Uint8Array.from(
			`${date.getUTCFullYear()}${text.slice(2)}`,
			(c) => c.charCodeAt(0),
		);
		check(der.time({ tag: 0x18, body: long, whole: long }).getTime() === at, text);
		count++;
	}
	return `days from 1950-01-01 to 2049-12-31, ${count}`;
});

claim('base-converter: read inverts format in every base, and a prefix picks its base', () => {
	const [decimal, hex] = base.radixes;
	let count = 0;
	for (let n = 0; n < 0x10000; n++) {
		const value = BigInt(n);
		for (const radix of base.radixes) {
			check(base.valueOf(base.read(base.format(value, radix), radix)) === value, n, radix.name);
			const prefixed = base.format(value, radix, true);
			for (const typed of base.radixes) {
				const reads = typed === hex ? radix === hex : radix !== decimal || typed === decimal;
				if (reads)
					check(base.valueOf(base.read(prefixed, typed)) === value, n, radix.name, typed.name);
			}
			count++;
		}
		check(base.wordFitting(value) === (n < 256 ? 8 : 16), n);
	}
	for (const [text, kind] of [
		[base.maxValue.toString(), 'value'],
		[(base.maxValue + 1n).toString(), 'tooLarge'],
	])
		check(base.read(text, decimal).kind === kind, text);
	return `0..65535 x 4 bases, ${count}`;
});

claim('base-converter: apply matches 8-bit arithmetic', () => {
	const [and, or, xor, not, left, right] = base.operations;
	let count = 0;
	for (let a = 0; a < 256; a++) {
		const big = BigInt(a);
		check(base.apply(not, big, undefined, 0, 8) === BigInt(~a & 0xff), a);
		for (let shift = 0; shift <= 9; shift++) {
			check(base.apply(left, big, undefined, shift, 8) === BigInt((a << shift) & 0xff), a, shift);
			check(base.apply(right, big, undefined, shift, 8) === BigInt(a >> shift), a, shift);
		}
		for (let b = 0; b < 256; b++) {
			const other = BigInt(b);
			check(base.apply(and, big, other, 0, 8) === BigInt(a & b), a, b);
			check(base.apply(or, big, other, 0, 8) === BigInt(a | b), a, b);
			check(base.apply(xor, big, other, 0, 8) === BigInt(a ^ b), a, b);
			count++;
		}
	}
	return `all pairs of bytes x AND OR XOR, each byte x NOT and shifts 0..9, ${count}`;
});

console.log(failures ? `FAILURES (${failures})` : 'ALL PASS');
process.exit(failures ? 1 : 0);
