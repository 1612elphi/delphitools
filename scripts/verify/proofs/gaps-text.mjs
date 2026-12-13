// usage: bun scripts/verify/proofs/gaps-text.mjs
import { spawnSync } from 'node:child_process';
import { Expression } from 'delphicanon/lib/math/expression';
import { flagSvg, semaphoreSvg } from '../../../app/lib/signal-flags.ts';
import { toCurl } from '../../../app/lib/request-builder.ts';
import { scaleCues } from '../../../app/lib/subtitles.ts';
import { countText } from '../../../app/components/tools/word-counter/count.ts';
import { cut } from '../../../app/components/tools/meta-tag-genny/tags.ts';
import {
	byteSize,
	wireLines,
} from '../../../app/components/tools/request-builder/wire.ts';
import {
	RATES,
	parseRatePair,
} from '../../../app/components/tools/subtitle-converter/rates.ts';
import {
	toLatex,
	toMathml,
	toTypst,
} from '../../../app/components/tools/expression-builder/formats.ts';
import { alphabets } from '../../../app/components/tools/expression-builder/alphabets.ts';
import { cover } from '../../../app/components/tools/base64-image-encoder/mosaic.ts';
import { fromBase64 } from '../../../app/components/tools/cert-decoder/der.ts';
import {
	decodeDer,
	fileText,
	readInput,
} from '../../../app/components/tools/cert-decoder/x509.ts';
import {
	duration,
	marks as jwtMarks,
} from '../../../app/components/tools/jwt-decoder/anatomy.ts';
import {
	matchLines,
	pieces,
	runRegex,
} from '../../../app/components/tools/regex-tester/regex.ts';
import { tokenRuns } from '../../../app/components/tools/json-formatter/shape.ts';
import {
	EXPIRED,
	LEAF,
	REQUEST,
	ROOT,
} from '../../../tests/unit/tools/cert-decoder-fixtures.ts';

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

function check(condition, ...detail) {
	if (!condition) throw new Error(detail.map(show).join(' '));
}

function eachString(alphabet, max, visit, prefix = '', depth = 0) {
	if (depth === 0) visit('');
	if (depth === max) return;
	for (const symbol of alphabet) {
		visit(prefix + symbol);
		eachString(alphabet, max, visit, prefix + symbol, depth + 1);
	}
}

const utf8 = new TextEncoder();
const size = (text) => utf8.encode(text).length;

function xmlWellFormed(s) {
	const stack = [];
	const token =
		/<(\/?)([a-zA-Z][\w-]*)((?:\s+[a-zA-Z][\w:-]*="[^"<&]*")*)\s*(\/?)>|([^<]+)/y;
	let at = 0;
	while (at < s.length) {
		token.lastIndex = at;
		const m = token.exec(s);
		if (!m) return false;
		at = token.lastIndex;
		if (m[5] !== undefined) {
			if (/&(?!(?:amp|lt|gt|#x[0-9A-Fa-f]+);)/.test(m[5])) return false;
		} else if (m[1]) {
			if (stack.pop() !== m[2]) return false;
		} else if (!m[4]) stack.push(m[2]);
	}
	return stack.length === 0;
}

claim('signal flags: a flag and a semaphore are drawn for exactly the ASCII letters plus ı and ſ, all distinct and well formed', () => {
	const extra = [];
	let count = 0;
	for (let code = 0; code <= 0x10ffff; code++) {
		if (code >= 0xd800 && code <= 0xdfff) continue;
		const letter = String.fromCodePoint(code);
		const flag = flagSvg(letter);
		check(!!flag === !!semaphoreSvg(letter), code);
		const ascii = /^[A-Za-z]$/.test(letter);
		if (flag && !ascii) extra.push(code);
		check(ascii ? flag : true, code);
		count++;
	}
	// dotless i, long s
	check(show(extra) === show([0x131, 0x17f]), extra);
	const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
	check(new Set(letters.map(flagSvg)).size === 26);
	check(new Set(letters.map(semaphoreSvg)).size === 26);
	for (const l of letters)
		check(xmlWellFormed(flagSvg(l)) && xmlWellFormed(semaphoreSvg(l)), l);
	return `Unicode scalar values, ${count}`;
});

claim('parseRatePair takes exactly <digits>,<digits> naming two rates', () => {
	let count = 0;
	eachString([...'01789, -.ex+'], 5, (s) => {
		const want = /^(\d+),(\d+)$/.exec(s);
		const ok =
			want !== null &&
			Number(want[1]) < RATES.length &&
			Number(want[2]) < RATES.length;
		const got = parseRatePair(s);
		if (ok)
			check(
				got?.from === Number(want[1]) &&
					got.to === Number(want[2]) &&
					got.factor === RATES[got.from].fps / RATES[got.to].fps,
				s,
			);
		else check(got === undefined, s, got);
		count++;
	});
	return `strings 0..5 over 0 1 7 8 9 , space - . e x +, ${count}`;
});

claim('scaleCues by any rate pair lands within half a millisecond of the exact time and keeps order', () => {
	const cues = Array.from({ length: 100_001 }, (_, ms) => ({
		start: ms,
		end: ms,
		text: '',
	}));
	let count = 0;
	for (let a = 0; a < RATES.length; a++)
		for (let b = 0; b < RATES.length; b++) {
			const { factor } = parseRatePair(`${a},${b}`);
			const scaled = scaleCues(cues, factor);
			for (let ms = 0; ms <= 100_000; ms++) {
				const s = scaled[ms];
				check(Math.abs(s.start - ms * factor) <= 0.5, a, b, ms);
				check(!ms || scaled[ms - 1].start <= s.start, a, b, ms);
				if (a === b) check(s.start === ms, a, b, ms);
				count++;
			}
		}
	return `64 rate pairs x every ms 0..100000, ${count}`;
});

claim('byteSize keeps its number under 1000 and never shrinks as the count grows', () => {
	const unit = { bytes: 1, KB: 1e3, MB: 1e6 };
	let last = -1;
	for (let n = 0; n <= 20_000_000; n++) {
		const [number, name] = byteSize(n);
		const value = Number(number) * unit[name];
		check(Number(number) < 1000 && value >= last, n, number, name);
		last = value;
	}
	return 'byte counts 0..20000000, 20000001';
});

claim('wireLines: offsets add up and the lines rebuild the wire bytes', () => {
	let count = 0;
	eachString(['a', '\n', 'é', '\r'], 8, (message) => {
		const { lines, bytes } = wireLines(message);
		let offset = 0;
		for (const line of lines) {
			check(line.offset === offset, message);
			offset += size(line.text) + line.ending.length;
		}
		const split = message.indexOf('\n\n');
		const head = split >= 0 ? message.slice(0, split) : message.replace(/\n$/, '');
		const body = split >= 0 ? message.slice(split + 2) : '';
		check(offset === bytes.start + bytes.headers + bytes.body, message);
		check(
			lines.map((l) => l.text + l.ending).join('') ===
				`${head.split('\n').join('\r\n')}\r\n\r\n${body}`,
			message,
		);
		check(bytes.body === size(body), message);
		count++;
	});
	return `strings 0..8 over a, LF, é, CR, ${count}`;
});

claim('toCurl: /bin/sh splits the command into curl, the method, the URL, each header and the body', () => {
	const words = [];
	eachString(['a', "'", '\\', ' ', '$', '\n', '"'], 5, (s) => words.push(s));
	const specs = [];
	for (const method of ['GET', 'HEAD', 'POST', 'DELETE'])
		for (const url of ["https://h.test/a'b", 'https://h.test/$x y'])
			specs.push({ method, url, params: [], headers: [], body: '' });
	for (const w of words)
		specs.push({
			method: 'PUT',
			url: 'https://h.test/',
			params: [],
			headers: [{ key: 'X-A', value: w }],
			body: w,
		});
	const script = specs
		.map((spec) => `${toCurl(spec).replace(/^curl /, "printf '%s\\0' curl ")}; printf '\\1'`)
		.join('\n');
	const run = spawnSync('/bin/sh', ['-s'], { input: script, maxBuffer: 1 << 26 });
	check(run.status === 0, run.stderr.toString());
	const records = run.stdout.toString().split('\x01').slice(0, -1);
	check(records.length === specs.length, records.length);
	specs.forEach((spec, i) => {
		const argv = records[i].split('\0').slice(0, -1);
		const want = [
			'curl',
			...(spec.method === 'GET'
				? []
				: spec.method === 'HEAD'
					? ['-I']
					: ['-X', spec.method]),
			spec.url,
			...spec.headers.flatMap((h) => ['-H', `${h.key}: ${h.value}`]),
			...(spec.body ? ['--data', spec.body] : []),
		];
		check(show(argv) === show(want), spec, argv);
	});
	return `8 method and URL pairs + header values and bodies 0..5 over a ' \\ space $ LF ", ${specs.length}`;
});

claim('word counts are additive over a joining space, and reading and speaking time never shrink', () => {
	const texts = [];
	eachString(['a', ' ', '\n', '.'], 4, (s) => texts.push(s));
	const stats = new Map(texts.map((t) => [t, countText(t)]));
	let count = 0;
	for (const a of texts)
		for (const b of texts) {
			const [x, y] = [stats.get(a), stats.get(b)];
			const spaced = countText(`${a} ${b}`);
			check(spaced.words === x.words + y.words, a, b);
			check(spaced.charactersNoSpaces === x.charactersNoSpaces + y.charactersNoSpaces, a, b);
			check(countText(`${a}. ${b}`).sentences === x.sentences + y.sentences, a, b);
			if (a && b) check(countText(`${a}\n${b}`).lines === x.lines + y.lines, a, b);
			if (a.trim() && b.trim())
				check(countText(`${a}\n\n${b}`).paragraphs === x.paragraphs + y.paragraphs, a, b);
			count++;
		}
	const seconds = (pace) => {
		const [n, unit] = pace.split(' ');
		return Number(n) * (unit === 'min' ? 60 : 1);
	};
	let last = [0, 0];
	for (let words = 0; words <= 3000; words++) {
		const out = countText('a '.repeat(words));
		const [read, speak] = [seconds(out.readingTime), seconds(out.speakingTime)];
		check(out.words === words && read >= last[0] && speak >= last[1], words);
		last = [read, speak];
	}
	return `pairs of strings 0..4 over a, space, LF, . (${count}) + word counts 0..3000`;
});

claim('meta cut: identity within the limit, else at most limit + 2 characters ending in an ellipsis', () => {
	let count = 0;
	eachString(['a', ' ', '.', '😀'], 6, (t) => {
		for (let limit = 0; limit <= 7; limit++) {
			const out = cut(t, limit);
			if ([...t].length <= limit) check(out === t, t, limit);
			else check([...out].length <= limit + 2 && out.endsWith(' …'), t, limit, out);
			count++;
		}
	});
	return `strings 0..6 over a, space, ., 😀 x limits 0..7, ${count}`;
});

const sym = (symbol) => ({ kind: 'symbol', symbol });
const trig = ['sin', 'cos', 'tan', 'sec', 'csc', 'cot'];
const expressionKeys = [
	...new Set([
		...'πei∞789,456×±123−∓0.+=!≠<>≤≥≈≡≢∼≃≅∝≪≫∣∥⊥≔·∘∗⊕⊗∂∇′″°…⋯∈∉∋⊂⊆⊄⊃⊇∪∩∖∅ℕℤℚℝℂℙ∀∃∄¬∧∨⇒⇐⇔⊢⊨⊤→←↔↦∴∵ ',
		...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ',
		...alphabets.flatMap((a) => a.letters),
	]),
].map(sym);
expressionKeys.push(
	...[
		'fraction', 'divide', 'power', 'square', 'cube', 'inverse', 'root', 'cubeRoot', 'nthRoot',
		'logBase', 'scientific', 'open', 'close', 'derivative', 'limit', 'binomial', 'permutation',
		'subscript', 'partial', 'text', 'left', 'right', 'up', 'down', 'delete', 'clear',
	].map((kind) => ({ kind })),
	{ kind: 'exponential', base: 'e' },
	{ kind: 'exponential', base: '10' },
	...['abs', 'norm', 'floor', 'ceil', 'angle'].map((fence) => ({ kind: 'fence', fence })),
	...[
		...trig, ...trig.map((f) => `a${f}`), ...trig.map((f) => `${f}h`), 'asinh', 'acosh', 'atanh',
		'log', 'log10', 'exp', 'sgn', 'arg', 'Re', 'Im', 'erf', 'det', 'tr', 'dim', 'ker', 'sup', 'inf', 'round',
	].map((name) => ({ kind: 'function', name, arity: 1 })),
	...['mod', 'gcd', 'lcm', 'min', 'max'].map((name) => ({ kind: 'function', name, arity: 2 })),
	{ kind: 'series', product: false },
	{ kind: 'series', product: true },
	{ kind: 'integral', bounded: false },
	{ kind: 'integral', bounded: true },
	...['∮', '∬', '∭'].map((sign) => ({ kind: 'multiIntegral', sign })),
	...['sum', 'prod', 'bigcup', 'bigcap', 'max', 'min', 'sup', 'inf', 'limsup', 'liminf', 'argmax', 'argmin'].map(
		(name) => ({ kind: 'operator', name }),
	),
	...['bar', 'hat', 'dot', 'ddot', 'vec', 'tilde'].map((accent) => ({ kind: 'accent', accent })),
	{ kind: 'cases', count: 2 },
	{ kind: 'cases', count: 3 },
	...[1, 2, 3, 4].flatMap((rows) => [1, 2, 3, 4, 5, 6].map((columns) => ({ kind: 'matrix', rows, columns }))),
);

function latexBalanced(s) {
	let depth = 0;
	for (let i = 0; i < s.length; i++) {
		if (s[i] === '\\') i++;
		else if (s[i] === '{') depth++;
		else if (s[i] === '}' && --depth < 0) return false;
	}
	const n = (re) => s.match(re)?.length ?? 0;
	return depth === 0 && n(/\\left(?![a-z])/g) === n(/\\right(?![a-z])/g) && n(/\\begin\{/g) === n(/\\end\{/g);
}

function typstBalanced(s) {
	let depth = 0;
	let quoted = false;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === '\\') i++;
		else if (quoted) quoted = c !== '"';
		else if (c === '"') quoted = true;
		else if (c === '(') depth++;
		else if (c === ')' && --depth < 0) return false;
	}
	return depth === 0 && !quoted;
}

claim('expression formats: LaTeX braces, Typst parentheses and MathML tags balance after every key sequence of length 0..2', () => {
	let count = 0;
	const visit = (keys) => {
		const e = new Expression('', 'x');
		for (const key of keys) e.apply(key);
		const [latex, typst, mathml] = [toLatex(e.root, 'x'), toTypst(e.root, 'x'), toMathml(e.root, 'x')];
		check(latexBalanced(latex), keys, latex);
		check(typstBalanced(typst), keys, typst);
		check(xmlWellFormed(mathml), keys, mathml);
		count++;
	};
	visit([]);
	for (const a of expressionKeys) {
		visit([a]);
		for (const b of expressionKeys) visit([a, b]);
	}
	return `${expressionKeys.length} typeable keys, sequences 0..2, ${count}`;
});

claim('mosaic cover: inside the grid, centred, at least one cell on a non-empty grid', () => {
	let count = 0;
	const cells = [
		{ width: 7, height: 9 },
		{ width: 8, height: 8 },
		{ width: 5, height: 11 },
	];
	for (let columns = 0; columns <= 40; columns++)
		for (let rows = 0; rows <= 20; rows++)
			for (const cell of cells)
				for (let width = 1; width <= 24; width++)
					for (let height = 1; height <= 24; height++) {
						const c = cover(columns, rows, cell, { width, height });
						check(
							c.x >= 0 && c.y >= 0 &&
								c.x + c.columns <= columns && c.y + c.rows <= rows &&
								c.x === Math.floor((columns - c.columns) / 2) &&
								c.y === Math.floor((rows - c.rows) / 2) &&
								(columns < 1 || c.columns >= 1) && (rows < 1 || c.rows >= 1),
							columns, rows, cell, width, height, c,
						);
						count++;
					}
	return `grids 0..40 x 0..20, 3 cells, pictures 1..24 x 1..24, ${count}`;
});

const KNOWN = new Set([
	'Bad DER',
	'Bad DER length',
	'Bad OID',
	'Bad time',
	'Not a certificate',
	'Truncated DER',
	'Unsupported tag',
]);
const ders = [LEAF, ROOT, REQUEST, EXPIRED].map((pem) =>
	fromBase64(pem.replace(/-----[A-Z ]+-----/g, '')),
);
// pem frame: block's error
const FRAME = '-----BEGIN CERTIFICATE-----x-----END CERTIFICATE-----';

claim('cert-decoder: every one-byte change and truncation of the fixtures decodes with real dates or shows a known error', () => {
	let count = 0;
	const visit = (bytes) => {
		const [block] = readInput(FRAME, () => decodeDer(bytes));
		if (block.cert)
			for (const date of [block.cert.notBefore, block.cert.notAfter])
				check(date === undefined || !Number.isNaN(date.getTime()), bytes.length);
		else check(KNOWN.has(block.error), block.error);
		count++;
	};
	for (const der of ders) {
		for (let at = 0; at < der.length; at++)
			for (let v = 0; v < 256; v++) {
				const bytes = der.slice();
				bytes[at] = v;
				visit(bytes);
			}
		for (let length = 0; length < der.length; length++) visit(der.subarray(0, length));
	}
	return `4 fixtures x (each byte x 256 values + each truncation), ${count}`;
});

claim('cert-decoder: fileText never throws and a fixture DER file reads back as itself', () => {
	let count = 0;
	const visit = (bytes) => {
		check(typeof fileText(bytes) === 'string', bytes);
		count++;
	};
	visit(new Uint8Array());
	for (let a = 0; a < 256; a++) {
		visit(Uint8Array.of(a));
		for (let b = 0; b < 256; b++) {
			visit(Uint8Array.of(a, b));
			visit(Uint8Array.of(0x30, a, b));
		}
	}
	for (const der of ders) {
		const [block] = readInput(fileText(der));
		check(block.cert && block.cert.der.join() === der.join());
		count++;
	}
	return `byte strings 0..2 + 3 bytes led by 30 + 4 fixtures, ${count}`;
});

claim('jwt marks rebuild the text; segments count dots inside the trimmed token', () => {
	let count = 0;
	eachString([' ', '.', 'a', '\n'], 8, (t) => {
		const runs = jwtMarks(t);
		check(runs.map((m) => m.text).join('') === t, t);
		check(runs.every((m, i) => m.text && (!i || runs[i - 1].part !== m.part)), t);
		const start = t.length - t.trimStart().length;
		const end = Math.max(start, t.trimEnd().length);
		let at = 0;
		let dots = 0;
		for (const run of runs)
			for (const c of run.text) {
				const want = at < start || at >= end ? null : c === '.' ? 'dot' : dots < 3 ? dots : null;
				check(run.part === want, t, at);
				if (c === '.' && want === 'dot') dots++;
				at++;
			}
		count++;
	});
	return `strings 0..8 over space . a LF, ${count}`;
});

claim('jwt duration: the largest whole unit for every second up to 10 million', () => {
	const sizes = { y: 31_536_000, d: 86_400, h: 3_600, m: 60, s: 1 };
	for (let s = 0; s <= 10_000_000; s++) {
		const [n, unit] = duration(s + 0.5);
		const k = Number(n);
		const size = sizes[unit];
		const next = Math.min(...Object.values(sizes).filter((x) => x > size));
		check(k * size <= s && s < (k + 1) * size && s < next && (s < 1 || k >= 1), s, n, unit);
	}
	return 'seconds 0..10000000, 10000001';
});

claim('runRegex: matches equal matchAll, pieces rebuild the text, a list line per match and group', () => {
	const tokens = ['a', '.', '*', '?', '|', '(', ')', '^', '$', '[', ']', '\\', 'b', '{', '1', '}'];
	const flagSets = ['', 'g', 'i', 'm', 's', 'gi', 'gm', 'gs', 'im', 'is', 'ms', 'gim', 'gis', 'gms', 'ims', 'gims'];
	const texts = ['', 'ab', 'aab\nb', '😀a', 'b{1}'];
	let count = 0;
	eachString(tokens, 3, (p) => {
		for (const f of flagSets) {
			let valid = true;
			try {
				new RegExp(p, f);
			} catch {
				valid = false;
			}
			for (const t of texts) {
				const outcome = runRegex(p, f, t);
				count++;
				if (!p) {
					check(outcome.kind === 'empty', p);
					continue;
				}
				if (!valid) {
					check(outcome.kind === 'invalid', p, f);
					continue;
				}
				check(outcome.kind === 'matched', p, f, t);
				const ref = f.includes('g') ? [...t.matchAll(new RegExp(p, f))] : [new RegExp(p, f).exec(t)].filter(Boolean);
				check(outcome.matches.length === ref.length, p, f, t);
				ref.forEach((m, i) => {
					const got = outcome.matches[i];
					check(got.start === m.index && got.end === m.index + m[0].length && got.groups.length === m.length - 1, p, f, t, i);
				});
				check(pieces(t, outcome.matches).map((x) => x.text).join('') === t, p, f, t);
				check(
					matchLines(t, outcome.matches).length ===
						outcome.matches.slice(0, 100).reduce((n, m) => n + 1 + m.groups.length, 0),
					p, f, t,
				);
			}
		}
	});
	return `patterns 0..3 over 16 tokens x 16 flag sets x 5 texts, ${count}`;
});

claim('tokenRuns rebuild every short text with non-empty runs and no two gaps side by side', () => {
	let count = 0;
	eachString(['"', '\\', ':', '{', '-', '1', 'a', ' ', 'x'], 6, (t) => {
		const runs = tokenRuns(t);
		check(runs.map((r) => r.text).join('') === t, t);
		check(runs.every((r, i) => r.text && (r.kind !== null || !i || runs[i - 1].kind !== null)), t);
		count++;
	});
	return `strings 0..6 over " \\ : { - 1 a space x, ${count}`;
});

console.log(failures ? `FAILURES (${failures})` : 'ALL PASS');
process.exit(failures ? 1 : 0);
