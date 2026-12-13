// usage: bun scripts/verify/proofs/gaps-calc.mjs
import { plugin } from 'bun';

// bun lacks Path2D
globalThis.Path2D ??= class {
	rect() {}
};
plugin({
	name: 'stub-ember-modifier',
	setup(build) {
		build.module('ember-modifier', () => ({
			exports: { modifier: (f) => f },
			loader: 'object',
		}));
	},
});

const qr = await import('../../../app/components/tools/qr-genny/qr.ts');

let failures = 0;
const show = (value) => JSON.stringify(value);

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

// passes while bug persists
function counterexample(name, run, expected) {
	const started = performance.now();
	const found = [];
	const count = run(found);
	const ms = Math.round(performance.now() - started);
	if (show(found) === show(expected)) {
		console.log(
			`ok counterexample ${name} [${count}, fails on ${found.length}: ${show(found.slice(0, 3))}] ${ms} ms`,
		);
	} else {
		failures++;
		console.log(
			`FAIL counterexample ${name}: expected ${show(expected)}, found ${show(found.slice(0, 8))} (${found.length})`,
		);
	}
}

function check(condition, ...detail) {
	if (!condition) throw new Error(detail.map(show).join(' '));
}

// independent iso 18004 decoder

// ec codewords, block count
const EC_PER_BLOCK = {
	L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
	M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
	Q: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
	H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
};
const BLOCKS = {
	L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
	M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
	Q: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
	H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
};
const LEVEL_BITS = { L: 1, M: 0, Q: 3, H: 2 };
const LEVELS = ['L', 'M', 'Q', 'H'];
const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

function alignment(version) {
	if (version === 1) return [];
	const count = Math.floor(version / 7) + 2;
	const size = version * 4 + 17;
	const step =
		version === 32
			? 26
			: Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
	const out = [6];
	for (let pos = size - 7; out.length < count; pos -= step)
		out.splice(1, 0, pos);
	return out;
}

function formatBits(level, mask) {
	const data = (LEVEL_BITS[level] << 3) | mask;
	let rem = data;
	for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
	return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version) {
	let rem = version;
	for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
	return (version << 12) | rem;
}

const MASKS = [
	(r, c) => (r + c) % 2 === 0,
	(r) => r % 2 === 0,
	(r, c) => c % 3 === 0,
	(r, c) => (r + c) % 3 === 0,
	(r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
	(r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
	(r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
	(r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

const templates = new Map();
function template(version) {
	if (templates.has(version)) return templates.get(version);
	const n = version * 4 + 17;
	const fixed = Array.from({ length: n }, () => new Array(n).fill(null));
	const set = (r, c, dark) => {
		if (r >= 0 && c >= 0 && r < n && c < n) fixed[r][c] = dark;
	};
	for (const [top, left] of [
		[0, 0],
		[0, n - 7],
		[n - 7, 0],
	])
		for (let dr = -1; dr <= 7; dr++)
			for (let dc = -1; dc <= 7; dc++) {
				const d = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
				set(top + dr, left + dc, d !== 2 && d !== 4);
			}
	for (let i = 0; i < n; i++) {
		if (fixed[6][i] === null) fixed[6][i] = i % 2 === 0;
		if (fixed[i][6] === null) fixed[i][6] = i % 2 === 0;
	}
	const centres = alignment(version);
	for (const r of centres)
		for (const c of centres) {
			if (
				(r === 6 && c === 6) ||
				(r === 6 && c === n - 7) ||
				(r === n - 7 && c === 6)
			)
				continue;
			for (let dr = -2; dr <= 2; dr++)
				for (let dc = -2; dc <= 2; dc++)
					fixed[r + dr][c + dc] =
						Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
		}
	const reserved = Array.from({ length: n }, () => new Array(n).fill(false));
	for (let i = 0; i < 9; i++) {
		reserved[8][i] = reserved[i][8] = true;
	}
	for (let i = 0; i < 8; i++) {
		reserved[8][n - 1 - i] = reserved[n - 1 - i][8] = true;
	}
	if (version >= 7)
		for (let i = 0; i < 18; i++) {
			const a = n - 11 + (i % 3);
			const b = Math.floor(i / 3);
			reserved[b][a] = reserved[a][b] = true;
		}
	const t = { n, fixed, reserved };
	templates.set(version, t);
	return t;
}

const EXP = new Array(512);
const LOG = new Array(256);
{
	let x = 1;
	for (let i = 0; i < 255; i++) {
		EXP[i] = x;
		LOG[x] = i;
		x <<= 1;
		if (x & 0x100) x ^= 0x11d;
	}
	for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const gfMul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

// highest degree first
function rsValid(block, ec) {
	for (let j = 0; j < ec; j++) {
		let s = 0;
		for (const c of block) s = gfMul(s, EXP[j]) ^ c;
		if (s !== 0) return false;
	}
	return true;
}

const countBits = (mode, version) => {
	const band = version < 10 ? 0 : version < 27 ? 1 : 2;
	return { 1: [10, 12, 14], 2: [9, 11, 13], 4: [8, 16, 16] }[mode][band];
};

function decode(matrix) {
	const n = matrix.length;
	const version = (n - 17) / 4;
	check(Number.isInteger(version) && version >= 1 && version <= 40, 'size', n);
	for (const row of matrix) check(row.length === n, 'not square');
	const { fixed, reserved } = template(version);
	for (let r = 0; r < n; r++)
		for (let c = 0; c < n; c++)
			if (fixed[r][c] !== null && !reserved[r][c])
				check(matrix[r][c] === fixed[r][c], 'function module', version, r, c);
	check(matrix[n - 8][8] === true, 'dark module');
	const bit = (r, c) => (matrix[r][c] ? 1 : 0);
	let one = 0;
	let two = 0;
	for (let i = 0; i < 15; i++) {
		const [r1, c1] =
			i < 6 ? [i, 8] : i === 6 ? [7, 8] : i === 7 ? [8, 8] : i === 8 ? [8, 7] : [8, 14 - i];
		const [r2, c2] = i < 8 ? [8, n - 1 - i] : [n - 15 + i, 8];
		one |= bit(r1, c1) << i;
		two |= bit(r2, c2) << i;
	}
	check(one === two, 'format copies differ', one, two);
	let level;
	let mask;
	for (const l of LEVELS)
		for (let m = 0; m < 8; m++)
			if (formatBits(l, m) === one) [level, mask] = [l, m];
	check(level !== undefined, 'format bits are no codeword', one);
	if (version >= 7) {
		let a = 0;
		let b = 0;
		for (let i = 0; i < 18; i++) {
			const x = n - 11 + (i % 3);
			const y = Math.floor(i / 3);
			a |= bit(y, x) << i;
			b |= bit(x, y) << i;
		}
		check(a === versionBits(version) && b === a, 'version bits', version, a, b);
	}
	const bits = [];
	for (let right = n - 1; right >= 1; right -= 2) {
		if (right === 6) right = 5;
		for (let vert = 0; vert < n; vert++)
			for (let j = 0; j < 2; j++) {
				const c = right - j;
				const upward = ((right + 1) & 2) === 0;
				const r = upward ? n - 1 - vert : vert;
				if (fixed[r][c] !== null || reserved[r][c] || (r === n - 8 && c === 8)) continue;
				bits.push(matrix[r][c] !== MASKS[mask](r, c) ? 1 : 0);
			}
	}
	const total = Math.floor(bits.length / 8);
	for (let i = total * 8; i < bits.length; i++) check(bits[i] === 0, 'remainder bit');
	const words = [];
	for (let i = 0; i < total; i++) {
		let w = 0;
		for (let k = 0; k < 8; k++) w = (w << 1) | bits[i * 8 + k];
		words.push(w);
	}
	const ec = EC_PER_BLOCK[level][version - 1];
	const count = BLOCKS[level][version - 1];
	const dataTotal = total - ec * count;
	const short = Math.floor(dataTotal / count);
	const longs = dataTotal % count;
	const blocks = Array.from({ length: count }, (_, b) => ({
		data: [],
		size: short + (b >= count - longs ? 1 : 0),
		ec: [],
	}));
	let at = 0;
	for (let i = 0; i <= short; i++)
		for (const block of blocks) if (i < block.size) block.data.push(words[at++]);
	for (let i = 0; i < ec; i++) for (const block of blocks) block.ec.push(words[at++]);
	check(at === total, 'codeword count', at, total);
	for (const [b, block] of blocks.entries())
		check(rsValid([...block.data, ...block.ec], ec), 'syndrome', version, level, b);
	const data = blocks.flatMap((block) => block.data);
	const stream = data.flatMap((w) => [7, 6, 5, 4, 3, 2, 1, 0].map((k) => (w >> k) & 1));
	let p = 0;
	const take = (k) => {
		check(p + k <= stream.length, 'stream overrun');
		let v = 0;
		for (let i = 0; i < k; i++) v = (v << 1) | stream[p++];
		return v;
	};
	const segments = [];
	for (;;) {
		if (stream.length - p < 4) break;
		const mode = take(4);
		if (mode === 0) break;
		check([1, 2, 4].includes(mode), 'mode', mode);
		const length = take(countBits(mode, version));
		if (mode === 4) {
			const bytes = [];
			for (let i = 0; i < length; i++) bytes.push(take(8));
			segments.push({ mode: 'Byte', bytes });
		} else if (mode === 2) {
			let text = '';
			for (let i = 0; i + 1 < length; i += 2) {
				const v = take(11);
				check(v < 45 * 45, 'alnum pair');
				text += ALNUM[Math.floor(v / 45)] + ALNUM[v % 45];
			}
			if (length % 2) {
				const v = take(6);
				check(v < 45, 'alnum single');
				text += ALNUM[v];
			}
			segments.push({ mode: 'Alphanumeric', text });
		} else {
			let text = '';
			for (let i = 0; i < length; i += 3) {
				const k = Math.min(3, length - i);
				const v = take([0, 4, 7, 10][k]);
				check(v < 10 ** k, 'numeric group');
				text += String(v).padStart(k, '0');
			}
			segments.push({ mode: 'Numeric', text });
		}
	}
	while (p % 8) check(take(1) === 0, 'pad bit');
	for (let i = 0; p < stream.length; i++) check(take(8) === (i % 2 ? 0x11 : 0xec), 'pad byte');
	return { level, mask, version, segments };
}

function needed(text, mode, bytes, version) {
	const head = 4 + countBits({ Numeric: 1, Alphanumeric: 2, Byte: 4 }[mode], version);
	if (mode === 'Byte') return head + 8 * bytes.length;
	if (mode === 'Alphanumeric') return head + 11 * Math.floor(text.length / 2) + 6 * (text.length % 2);
	return head + 10 * Math.floor(text.length / 3) + [0, 4, 7][text.length % 3];
}

const dataCodewords = (version, level) => {
	const n = version * 4 + 17;
	const t = template(version);
	let modules = 0;
	for (let r = 0; r < n; r++)
		for (let c = 0; c < n; c++)
			if (t.fixed[r][c] === null && !t.reserved[r][c] && !(r === n - 8 && c === 8)) modules++;
	return Math.floor(modules / 8) - EC_PER_BLOCK[level][version - 1] * BLOCKS[level][version - 1];
};
const capacity = new Map();
const capacityOf = (version, level) => {
	const key = `${version}${level}`;
	if (!capacity.has(key)) capacity.set(key, dataCodewords(version, level) * 8);
	return capacity.get(key);
};

const utf8 = new TextEncoder();
const unitBytes = (text) => [...utf8.encode(text)];
const masksSeen = { L: new Set(), M: new Set(), Q: new Set(), H: new Set() };

function readsBack(text, level) {
	const matrix = qr.qrMatrix(text, level);
	const mode = qr.qrMode(text);
	const bytes = unitBytes(text);
	let smallest = 1;
	while (smallest <= 40 && needed(text, mode, bytes, smallest) > capacityOf(smallest, level)) smallest++;
	if (smallest > 40) {
		check(matrix === undefined, 'over capacity yet a matrix', text.length, level);
		return 'overflow';
	}
	check(matrix !== undefined, 'no matrix', text, level);
	const read = decode(matrix);
	masksSeen[level].add(read.mask);
	check(read.level === level, 'level', read.level, level);
	check(read.version === smallest, 'version', text.length, level, read.version, smallest);
	check(read.segments.length === 1 && read.segments[0].mode === mode, 'segments', read.segments.map((s) => s.mode), mode);
	const segment = read.segments[0];
	if (mode === 'Byte') check(show(segment.bytes) === show(bytes), 'bytes', text, segment.bytes.slice(0, 8), bytes.slice(0, 8));
	else check(segment.text === text, 'text', text, segment.text);
	return read.version;
}

claim('qr decoder tables: data codewords per version and level are the ISO capacities (spot values)', () => {
	// iso 18004 table 7
	const spots = [[1, 'L', 19], [1, 'H', 9], [7, 'M', 124], [10, 'Q', 154], [40, 'L', 2956], [40, 'H', 1276]];
	for (const [v, l, d] of spots) check(dataCodewords(v, l) === d, v, l, dataCodewords(v, l), d);
	return `${spots.length} spots`;
});

claim('qr every version 1-40 at every level and mode: the longest payload a version holds reads back in it, one more goes up a version', () => {
	const alphabets = {
		Numeric: '0123456789',
		Alphanumeric: ALNUM,
		Byte: 'abcdefghijklmnopqrstuvwxyz',
		NonAscii: 'aé€😀',
	};
	let count = 0;
	for (const level of LEVELS)
		for (const [name, chars] of Object.entries(alphabets)) {
			const units = [...chars];
			const payload = (length) => {
				let s = '';
				for (let i = 0; i < length; i++) s += units[(i * 7 + 3) % units.length];
				return s;
			};
			let length = 1;
			for (let v = 1; v <= 40; v++) {
				const fits = (k) => {
					const t = payload(k);
					return needed(t, qr.qrMode(t), unitBytes(t), v) <= capacityOf(v, level);
				};
				while (fits(length + 1)) length++;
				check(readsBack(payload(length), level) === v, name, level, v, length);
				const next = readsBack(payload(length + 1), level);
				check(next === (v === 40 ? 'overflow' : v + 1), name, level, v, next);
				count += 2;
			}
		}
	return `${count} payloads`;
});

claim('qr every one-unit payload (every UTF-16 code unit) at every level reads back as its UTF-8 bytes', () => {
	let count = 0;
	for (let u = 0; u < 0x10000; u++)
		for (const level of LEVELS) {
			readsBack(String.fromCharCode(u), level);
			count++;
		}
	return `${count} payloads`;
});

function badRanges(bad) {
	const ranges = [];
	for (let u = 0; u < 0x10000; u++) {
		if (u >= 0xd800 && u < 0xe000) continue;
		if (!bad(u)) continue;
		const last = ranges.at(-1);
		if (last && (last[1] === u - 1 || (last[1] === 0xd7ff && u === 0xe000))) last[1] = u;
		else ranges.push([u, u]);
	}
	return ranges;
}

claim('qr byte mode carries the UTF-8 bytes iOS writes (QRGeneratorModel data(using: .utf8)) for every BMP scalar', () => {
	const bad = badRanges((u) => {
		const text = String.fromCharCode(u);
		const segment = decode(qr.qrMatrix(text, 'L')).segments[0];
		return show(segment.bytes ?? [...utf8.encode(segment.text)]) !== show([...utf8.encode(text)]);
	}).map(([a, b]) => `${a.toString(16)}-${b.toString(16)}`);
	check(bad.length === 0, bad);
	return '63,488 scalars at L';
});

claim('qr every mask pattern appears at every level over the payloads above, each with its own format codeword', () => {
	for (const level of LEVELS) check(masksSeen[level].size === 8, level, [...masksSeen[level]]);
	const codes = new Set(LEVELS.flatMap((l) => [0, 1, 2, 3, 4, 5, 6, 7].map((m) => formatBits(l, m))));
	check(codes.size === 32, codes.size);
	return '4 levels x 8 masks';
});

const { parse: parseRecipe } = await import('../../../app/lib/recipe-parse.ts');
const { syntaxLines } = await import('../../../app/components/tools/recipe-table/syntax.ts');
const recipeScale = await import('../../../app/lib/recipe-scale.ts');

function highlighted(line, started) {
	const runs = syntaxLines(started ? `s\n${line}` : line).at(-1);
	check(runs.map((r) => r.text).join('') === line, 'runs do not join to the line', line);
	const first = runs.find((r) => r.kind);
	if (!first) return 'blank';
	if (first.kind === 'mark') return first.text === '|' ? 'step' : 'sigil';
	return first.kind;
}

function parsed(line, started) {
	if (!line.trim()) return 'blank';
	if (started) {
		const r = parseRecipe(`s\n${line}`);
		if (r.root && r.root.line === 2) return 'step';
		return line.trim().startsWith('>') ? 'note' : 'sigil';
	}
	const r = parseRecipe(line);
	if (r.root) return 'step';
	if (r.problems.some((p) => p.message === 'no step above')) return 'sigil';
	return line.trim().startsWith('>') ? 'note' : 'meta';
}

claim('recipe highlighter and parser agree on the kind of every line of up to 4 tokens (keywords, colon, sigils, pipe, prep, space, tab, \\r, U+2028, U+FEFF), before and after the first step; runs join to the line', () => {
	const tokens = ['title', 'Serves', ':', ' ', '\r', '\u2028', '\ufeff', '-', '@', 'x', '=', '>', '|', ' / ', 'a', '\t'];
	let count = 0;
	const walk = (prefix, depth) => {
		for (const t of tokens) {
			const line = prefix + t;
			for (const started of [false, true]) {
				const a = highlighted(line, started);
				const b = parsed(line, started);
				check(a === b, line, started, a, b);
				count++;
			}
			if (depth > 1) walk(line, depth - 1);
		}
	};
	walk('', 4);
	return `${count} lines`;
});

const { shortcutKey } = await import('../../../app/lib/shortcut-key.ts');

claim('shortcutKey: every UTF-16 code unit as key, on every letter, punctuation and number-row code, shifted or not, answers one code point and never an upper-case letter', () => {
	const codes = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => `Key${c}`).concat(['Digit1', 'Digit0', 'Minus', 'Equal', 'Backquote', 'BracketLeft', 'BracketRight', 'Semicolon', 'Quote', 'Comma', 'Period', 'Slash', 'Backslash', 'IntlBackslash', 'Space', '']);
	let count = 0;
	const odd = [];
	for (let u = 0; u < 0x10000; u++) {
		const key = String.fromCharCode(u);
		for (const code of codes)
			for (const shiftKey of [false, true]) {
				const r = shortcutKey({ key, code, shiftKey, altKey: false, isComposing: false, getModifierState: () => false });
				if (/^\p{L}$/u.test(r)) check(r === r.toLowerCase(), u.toString(16), code, r);
				if ([...r].length !== 1 && !odd.includes(u)) odd.push(u);
				count++;
			}
	}
	// u+0130 lowercases with u+0307
	check(show(odd) === show([0x130]), odd.map((u) => u.toString(16)));
	return `${count} events; U+0130 alone gives two code points`;
});

counterexample(
	'recipe formatAmount is a fixed point of formatAmount . parseNumber, every multiple of 0.0001 in (0, 100]',
	(found) => {
		let bad = 0;
		for (let k = 1; k <= 1_000_000; k++) {
			const text = recipeScale.formatAmount(k / 10_000);
			if (recipeScale.formatAmount(recipeScale.parseNumber(text)) !== text) {
				bad++;
				if (found.length < 3) found.push(text);
			}
		}
		found.push(bad);
		return '1,000,000 amounts';
	},
	['0.23', '0.23', '0.23', 56456],
);

console.log(failures ? `FAILURES (${failures})` : 'ALL PASS');
process.exit(failures ? 1 : 0);
