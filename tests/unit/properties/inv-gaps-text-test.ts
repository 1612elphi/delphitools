import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { Expression, type Key } from 'delphicanon/lib/math/expression';
import {
	flagSvg,
	semaphoreSvg,
	SEMAPHORE,
} from 'delphitools-v2/lib/signal-flags';
import { pastedHtml } from 'delphitools-v2/lib/pasted-html';
import {
	fullUrl,
	toHttp,
	type Pair,
	type RequestSpec,
} from 'delphitools-v2/lib/request-builder';
import {
	parseSubtitles,
	scaleCues,
	shiftCues,
	writeSrt,
	writeVtt,
	type Cue,
} from 'delphitools-v2/lib/subtitles';
import { formatBytes } from 'delphitools-v2/lib/image-compress';
import {
	countText,
	topWords,
} from 'delphitools-v2/components/tools/word-counter/count';
import {
	cut,
	generateMetaTags,
	host,
	imageLabel,
	trail,
	type MetaFields,
} from 'delphitools-v2/components/tools/meta-tag-genny/tags';
import {
	byteSize,
	wireLines,
} from 'delphitools-v2/components/tools/request-builder/wire';
import {
	RATES,
	downloadName,
	parseRatePair,
} from 'delphitools-v2/components/tools/subtitle-converter/rates';
import {
	toLatex,
	toMathml,
	toTypst,
} from 'delphitools-v2/components/tools/expression-builder/formats';
import { alphabets } from 'delphitools-v2/components/tools/expression-builder/alphabets';
import {
	cover,
	figure,
} from 'delphitools-v2/components/tools/base64-image-encoder/mosaic';
import {
	fromBase64,
	toPem,
} from 'delphitools-v2/components/tools/cert-decoder/der';
import {
	fileText,
	readInput,
} from 'delphitools-v2/components/tools/cert-decoder/x509';
import {
	marks as certMarks,
	validity,
} from 'delphitools-v2/components/tools/cert-decoder/view';
import { cards } from 'delphitools-v2/components/tools/cert-decoder/card';
import {
	duration,
	jwtState,
	marks as jwtMarks,
	timeline,
} from 'delphitools-v2/components/tools/jwt-decoder/anatomy';
import type { JwtTimeClaim } from 'delphitools-v2/lib/jwt';
import {
	matchLines,
	pieces,
	runRegex,
} from 'delphitools-v2/components/tools/regex-tester/regex';
import {
	errorExcerpt,
	shapeOf,
	tokenRuns,
} from 'delphitools-v2/components/tools/json-formatter/shape';
import { EXPIRED, LEAF, REQUEST, ROOT } from '../tools/cert-decoder-fixtures';

// bun qunit lacks document
const domTest = typeof document === 'undefined' ? test.skip : test;
const domTodo = typeof document === 'undefined' ? test.skip : test.todo;

function allStrings(alphabet: string[], max: number): string[] {
	const out = [''];
	let layer = [''];
	for (let n = 0; n < max; n++) {
		layer = layer.flatMap((s) => alphabet.map((c) => s + c));
		out.push(...layer);
	}
	return out;
}

const sym = (symbol: string): Key => ({ kind: 'symbol', symbol });
const fn = (name: string, arity = 1): Key => ({
	kind: 'function',
	name,
	arity,
});
const glyphs = [
	...'πei∞789,456×±123−∓0.+=!≠<>≤≥≈≡≢∼≃≅∝≪≫∣∥⊥≔·∘∗⊕⊗∂∇′″°…⋯∈∉∋⊂⊆⊄⊃⊇∪∩∖∅ℕℤℚℝℂℙ∀∃∄¬∧∨⇒⇐⇔⊢⊨⊤→←↔↦∴∵ ',
	...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ',
	...alphabets.flatMap((a) => a.letters),
];
const trig = ['sin', 'cos', 'tan', 'sec', 'csc', 'cot'];
const expressionKeys: Key[] = [
	...[...new Set(glyphs)].map(sym),
	...(
		[
			'fraction',
			'divide',
			'power',
			'square',
			'cube',
			'inverse',
			'root',
			'cubeRoot',
			'nthRoot',
			'logBase',
			'scientific',
			'open',
			'close',
			'derivative',
			'limit',
			'binomial',
			'permutation',
			'subscript',
			'partial',
			'text',
			'left',
			'right',
			'up',
			'down',
			'delete',
			'clear',
		] as const
	).map((kind): Key => ({ kind })),
	{ kind: 'exponential', base: 'e' },
	{ kind: 'exponential', base: '10' },
	...(['abs', 'norm', 'floor', 'ceil', 'angle'] as const).map(
		(fence): Key => ({ kind: 'fence', fence }),
	),
	...[
		...trig,
		...trig.map((f) => `a${f}`),
		...trig.map((f) => `${f}h`),
		'asinh',
		'acosh',
		'atanh',
		'log',
		'log10',
		'exp',
		'sgn',
		'arg',
		'Re',
		'Im',
		'erf',
		'det',
		'tr',
		'dim',
		'ker',
		'sup',
		'inf',
		'round',
	].map((name) => fn(name)),
	...['mod', 'gcd', 'lcm', 'min', 'max'].map((name) => fn(name, 2)),
	{ kind: 'series', product: false },
	{ kind: 'series', product: true },
	{ kind: 'integral', bounded: false },
	{ kind: 'integral', bounded: true },
	...(['∮', '∬', '∭'] as const).map((sign): Key => ({
		kind: 'multiIntegral',
		sign,
	})),
	...[
		'sum',
		'prod',
		'bigcup',
		'bigcap',
		'max',
		'min',
		'sup',
		'inf',
		'limsup',
		'liminf',
		'argmax',
		'argmin',
	].map((name): Key => ({ kind: 'operator', name })),
	...(['bar', 'hat', 'dot', 'ddot', 'vec', 'tilde'] as const).map(
		(accent): Key => ({ kind: 'accent', accent }),
	),
	{ kind: 'cases', count: 2 },
	{ kind: 'cases', count: 3 },
	...[1, 2, 3, 4].flatMap((rows) =>
		[1, 2, 3, 4, 5, 6].map((columns): Key => ({
			kind: 'matrix',
			rows,
			columns,
		})),
	),
];

function latexBalanced(s: string): boolean {
	let depth = 0;
	for (let i = 0; i < s.length; i++) {
		if (s[i] === '\\') i++;
		else if (s[i] === '{') depth++;
		else if (s[i] === '}' && --depth < 0) return false;
	}
	const count = (re: RegExp) => s.match(re)?.length ?? 0;
	return (
		depth === 0 &&
		count(/\\left(?![a-z])/g) === count(/\\right(?![a-z])/g) &&
		count(/\\begin\{/g) === count(/\\end\{/g)
	);
}

function typstBalanced(s: string): boolean {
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

function xmlWellFormed(s: string): boolean {
	const stack: string[] = [];
	const token =
		/<(\/?)([a-zA-Z][\w-]*)((?:\s+[a-zA-Z][\w:-]*="[^"<&]*")*)\s*(\/?)>|([^<]+)/y;
	let at = 0;
	while (at < s.length) {
		token.lastIndex = at;
		const m = token.exec(s);
		if (!m) return false;
		at = token.lastIndex;
		if (m[5] !== undefined) {
			if (/&(?!(?:amp|lt|gt|#x[0-9A-Fa-f]+);)/.test(m[5]))
				return false;
		} else if (m[1]) {
			if (stack.pop() !== m[2]) return false;
		} else if (!m[4]) stack.push(m[2]!);
	}
	return stack.length === 0;
}

const formatsHold = (keys: Key[]) => {
	const e = new Expression('', 'x');
	for (const key of keys) e.apply(key);
	return (
		latexBalanced(toLatex(e.root, 'x')) &&
		typstBalanced(toTypst(e.root, 'x')) &&
		xmlWellFormed(toMathml(e.root, 'x'))
	);
};

const derOf = (pem: string) =>
	fromBase64(pem.replace(/-----[A-Z ]+-----/g, ''));

const leaves = (v: unknown): number =>
	v !== null && typeof v === 'object'
		? Object.values(v).reduce<number>((n, x) => n + leaves(x), 0)
		: 1;
const keyCount = (v: unknown): number =>
	v !== null && typeof v === 'object'
		? (Array.isArray(v) ? 0 : Object.keys(v).length) +
			Object.values(v).reduce<number>(
				(n, x) => n + keyCount(x),
				0,
			)
		: 0;
const nesting = (v: unknown): number =>
	v !== null && typeof v === 'object'
		? 1 + Math.max(0, ...Object.values(v).map(nesting))
		: 0;

module('Property | gaps text', function () {
	test('exhaustive: flagSvg and semaphoreSvg draw the ASCII letters, and also ı and ſ', function (assert) {
		const drawn: number[] = [];
		for (let c = 0; c < 0x10000; c++) {
			const letter = String.fromCharCode(c);
			const flag = flagSvg(letter);
			if (!!flag !== !!semaphoreSvg(letter)) drawn.push(-c);
			if (flag && !/^[A-Za-z]$/.test(letter)) drawn.push(c);
			if (!flag && /^[A-Za-z]$/.test(letter)) drawn.push(-c);
		}
		// dotless i, long s
		assert.deepEqual(drawn, [0x131, 0x17f]);
		const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
		assert.strictEqual(new Set(letters.map(flagSvg)).size, 26);
		assert.strictEqual(
			new Set(
				letters.map((l) =>
					[...SEMAPHORE[l]!]
						.sort((a, b) => a - b)
						.join(),
				),
			).size,
			26,
		);
		assert.true(
			letters.every(
				(l) =>
					xmlWellFormed(flagSvg(l)) &&
					xmlWellFormed(semaphoreSvg(l)),
			),
		);
	});

	test('exhaustive: parseRatePair takes exactly <digits>,<digits> naming two rates', function (assert) {
		const alphabet = [...'0178, -.ex'];
		const wrong = allStrings(alphabet, 4).filter((s) => {
			const want = /^(\d+),(\d+)$/.exec(s);
			const ok =
				want !== null &&
				Number(want[1]) < RATES.length &&
				Number(want[2]) < RATES.length;
			const got = parseRatePair(s);
			return ok
				? got?.from !== Number(want[1]) ||
						got.to !== Number(want[2])
				: got !== undefined;
		});
		assert.deepEqual(wrong, []);
		for (let a = 0; a < RATES.length; a++)
			for (let b = 0; b < RATES.length; b++) {
				const ab = parseRatePair(`${a},${b}`)!.factor;
				const ba = parseRatePair(`${b},${a}`)!.factor;
				assert.true(
					Math.abs(ab * ba - 1) < 1e-15,
					`${a},${b}`,
				);
			}
		for (let a = 0; a < RATES.length; a++)
			assert.strictEqual(
				parseRatePair(`${a},${a}`)!.factor,
				1,
				`${a},${a}`,
			);
	});

	test('exhaustive: byteSize keeps its number under 1000 and grows with the count near each unit edge', function (assert) {
		const bad: number[] = [];
		let last = 0;
		for (const [from, to] of [
			[0, 2000],
			[990_000, 1_010_000],
		] as const)
			for (let n = from; n <= to; n++) {
				const size = byteSize(n);
				const value =
					Number(size[0]) *
					{ bytes: 1, KB: 1e3, MB: 1e6 }[
						size[1]
					]!;
				if (
					Number(size[0]) >= 1000 ||
					(n > from && value < last)
				)
					bad.push(n);
				last = value;
			}
		assert.deepEqual(bad, []);
	});

	test('downloadName ends in the target and drops one subtitle extension', function (assert) {
		holds(
			assert,
			fc.property(
				fc.string({
					unit: fc.constantFrom(
						'a',
						'.',
						'srt',
						'VTT',
						'x',
					),
					maxLength: 5,
				}),
				fc.constantFrom('srt', 'vtt'),
				fc.constantFrom('srt', 'vtt'),
				(name, a, b) =>
					downloadName(name, a).endsWith(
						`.${a}`,
					) &&
					downloadName(
						downloadName(name, a),
						b,
					) === downloadName(name, b),
			),
		);
	});

	test('word counts are additive over a joining separator', function (assert) {
		const text = fc.string({
			unit: fc.constantFrom(
				'a',
				'Bé',
				'.',
				'!',
				'?',
				' ',
				'\n',
				'\t',
				'\u00a0',
				'😀',
			),
			maxLength: 12,
		});
		holds(
			assert,
			fc.property(text, text, (a, b) => {
				const [x, y] = [countText(a), countText(b)];
				const spaced = countText(`${a} ${b}`);
				const counts = (t: string) =>
					new Map(
						topWords(t, Infinity).map(
							(w) => [
								w.word,
								w.count,
							],
						),
					);
				const joined = counts(`${a} ${b}`);
				const [ca, cb] = [counts(a), counts(b)];
				return (
					spaced.words === x.words + y.words &&
					spaced.characters ===
						x.characters +
							y.characters +
							1 &&
					spaced.charactersNoSpaces ===
						x.charactersNoSpaces +
							y.charactersNoSpaces &&
					countText(`${a}. ${b}`).sentences ===
						x.sentences + y.sentences &&
					(!a ||
						!b ||
						countText(`${a}\n${b}`)
							.lines ===
							x.lines + y.lines) &&
					(!a.trim() ||
						!b.trim() ||
						countText(`${a}\n\n${b}`)
							.paragraphs ===
							x.paragraphs +
								y.paragraphs) &&
					[
						...new Set([
							...joined.keys(),
							...ca.keys(),
							...cb.keys(),
						]),
					].every(
						(w) =>
							(joined.get(w) ?? 0) ===
							(ca.get(w) ?? 0) +
								(cb.get(w) ??
									0),
					)
				);
			}),
		);
	});

	test('meta tags: every attribute and the title read back as the field', function (assert) {
		const unescape = (s: string) =>
			s
				.replaceAll('&quot;', '"')
				.replaceAll('&gt;', '>')
				.replaceAll('&lt;', '<')
				.replaceAll('&amp;', '&');
		holds(
			assert,
			fc.property(
				fc.string({ minLength: 1, unit: 'binary' }),
				(v) => {
					const fields = Object.fromEntries(
						[
							'title',
							'description',
							'keywords',
							'author',
							'url',
							'image',
							'siteName',
							'twitterHandle',
							'ogType',
							'twitterCard',
						].map((k) => [k, v]),
					) as unknown as MetaFields;
					const out = generateMetaTags(fields);
					const values = [
						...out.matchAll(
							/(?:content|href)="([^"]*)"|<title>([^<]*)<\/title>/g,
						),
					].map((m) => unescape(m[1] ?? m[2]!));
					return (
						values.length === 18 &&
						values.every((x) => x === v)
					);
				},
			),
		);
	});

	test('meta preview helpers never throw and cut stays within its limit', function (assert) {
		holds(
			assert,
			fc.property(
				fc.oneof(fc.string(), fc.webUrl()),
				fc.nat(80),
				fc.boolean(),
				(t, limit, large) => {
					host(t);
					trail(t);
					imageLabel(t, large);
					return (
						[...cut(t, limit)].length <=
						limit + 2
					);
				},
			),
		);
	});

	domTest(
		'exhaustive: the HTML parser reads back every escaped UTF-16 code unit but CR and NUL',
		function (assert) {
			const lines: string[] = [];
			for (let c = 0; c < 0x10000; c++)
				lines.push(
					// lf is content here
					/<meta name="description" content="[^"]*">/.exec(
						generateMetaTags({
							title: '',
							description:
								String.fromCharCode(
									c,
								),
							keywords: '',
							author: '',
							url: '',
							image: '',
							siteName: '',
							twitterHandle: '',
							ogType: 'website',
							twitterCard: 'summary',
						}),
					)![0],
				);
			const doc = new DOMParser().parseFromString(
				lines.join(''),
				'text/html',
			);
			const wrong: number[] = [];
			doc.querySelectorAll(
				'meta[name="description"]',
			).forEach((m, c) => {
				if (
					m.getAttribute('content') !==
					String.fromCharCode(c)
				)
					wrong.push(c);
			});
			// spec maps nul, cr
			assert.deepEqual(wrong, [0x0, 0xd]);
			const titles = new DOMParser().parseFromString(
				lines
					.join('')
					.replace(
						/<meta name="description" content="([^"]*)">/g,
						'<title>$1</title>',
					),
				'text/html',
			);
			const wrongTitles: number[] = [];
			titles.querySelectorAll('title').forEach((t, c) => {
				if (t.textContent !== String.fromCharCode(c))
					wrongTitles.push(c);
			});
			assert.deepEqual(wrongTitles, [0x0, 0xd]);
		},
	);

	test("fullUrl: the URL parser reads back the URL's own params, then the live params, fragment kept", function (assert) {
		const word = fc.string({ maxLength: 6, unit: 'binary' });
		holds(
			assert,
			fc.property(
				fc.constantFrom(
					'https://x.test/p',
					'https://x.test/p?a=1',
					'https://x.test/p#f',
					'https://x.test/p?q#f?g',
					'https://x.test/?',
				),
				fc.array(
					fc.record({ key: word, value: word }),
					{
						maxLength: 3,
					},
				),
				(url, params) => {
					const full = new URL(
						fullUrl({
							method: 'GET',
							url,
							params,
							headers: [],
							body: '',
						}),
					);
					const own = new URL(url);
					const want = [
						...own.searchParams,
						...params
							.filter((p) =>
								p.key.trim(),
							)
							.map((p) => [
								p.key.trim(),
								p.value,
							]),
					];
					return (
						JSON.stringify([
							...full.searchParams,
						]) === JSON.stringify(want) &&
						full.hash === own.hash
					);
				},
			),
		);
	});

	test.todo(
		'fullUrl takes a param with a lone surrogate',
		function (assert) {
			// lone surrogate throws urierror
			const spec: RequestSpec = {
				method: 'GET',
				url: 'https://x.test/',
				params: [{ key: 'a', value: '\ud800' }],
				headers: [],
				body: '',
			};
			assert.strictEqual(
				fullUrl(spec),
				'https://x.test/?a=%EF%BF%BD',
			);
		},
	);

	test('toHttp: the message parses back to the method, target, headers and body', function (assert) {
		const token = fc.string({
			unit: fc.constantFrom(
				'a',
				'B',
				'-',
				' ',
				'é',
				'/',
				'?',
				'😀',
			),
			maxLength: 6,
		});
		const pair = fc.record({ key: token, value: token });
		holds(
			assert,
			fc.property(
				fc.constantFrom(
					...['GET', 'POST', 'HEAD', 'DELETE'],
				),
				fc.constantFrom(
					'https://h.test/p',
					'https://h.test:8080/a b?x=1#f',
					'http://[::1]/',
				),
				fc.array(pair, { maxLength: 3 }),
				fc.string({ maxLength: 8 }),
				(method, url, headers, body) => {
					const message = toHttp({
						method,
						url,
						params: [],
						headers,
						body,
					});
					const split = message.indexOf('\n\n');
					const head = (
						split >= 0
							? message.slice(
									0,
									split,
								)
							: message.slice(0, -1)
					).split('\n');
					const own = new URL(url);
					const has = (name: string) =>
						headers.some(
							(h) =>
								h.key
									.trim()
									.toLowerCase() ===
								name,
						);
					const want = [
						`${method} ${own.pathname}${own.search} HTTP/1.1`,
						...(has('host')
							? []
							: [`host:${own.host}`]),
						...headers
							.filter((h) =>
								h.key.trim(),
							)
							.map(
								(h) =>
									`${h.key.trim().toLowerCase()}:${h.value.trim()}`,
							),
						...(body &&
						!has('content-length')
							? [
									`content-length:${new TextEncoder().encode(body).length}`,
								]
							: []),
					];
					const got = [
						head[0],
						...head.slice(1).map((line) => {
							const colon =
								line.indexOf(
									':',
								);
							return `${line.slice(0, colon).toLowerCase()}:${line.slice(colon + 1).trim()}`;
						}),
					];
					return (
						JSON.stringify(got) ===
							JSON.stringify(want) &&
						(split >= 0
							? message.slice(
									split +
										2,
								)
							: '') === body
					);
				},
			),
		);
	});

	test.todo(
		'toHttp keeps a header name that holds a colon',
		function (assert) {
			// key ':' breaks roundtrip
			const headers: Pair[] = [{ key: 'a:b', value: 'c' }];
			const line = toHttp({
				method: 'GET',
				url: 'https://h.test/',
				params: [],
				headers,
				body: '',
			}).split('\n')[2]!;
			assert.strictEqual(
				line.slice(0, line.indexOf(':')),
				'a:b',
			);
		},
	);

	test('wireLines: offsets add up, the lines rebuild the wire bytes', function (assert) {
		holds(
			assert,
			fc.property(
				fc.string({
					unit: fc.constantFrom(
						'a',
						'\n',
						'é',
						'\r',
						'😀',
					),
					maxLength: 12,
				}),
				(message) => {
					const { lines, bytes } =
						wireLines(message);
					const size = (t: string) =>
						new TextEncoder().encode(t)
							.length;
					let offset = 0;
					for (const line of lines) {
						if (line.offset !== offset)
							return false;
						offset +=
							size(line.text) +
							line.ending.length;
					}
					const split = message.indexOf('\n\n');
					const head =
						split >= 0
							? message.slice(
									0,
									split,
								)
							: message.replace(
									/\n$/,
									'',
								);
					const body =
						split >= 0
							? message.slice(
									split +
										2,
								)
							: '';
					return (
						offset ===
							bytes.start +
								bytes.headers +
								bytes.body &&
						lines
							.map(
								(l) =>
									l.text +
									l.ending,
							)
							.join('') ===
							`${head.split('\n').join('\r\n')}\r\n\r\n${body}` &&
						bytes.body === size(body)
					);
				},
			),
		);
	});

	test('subtitles: written cues parse back unchanged in both formats', function (assert) {
		const two = fc.nat(99).map((n) => String(n).padStart(2, '0'));
		const stamp = fc
			.tuple(
				fc.option(fc.nat(120)),
				two,
				two,
				fc.constantFrom(',', '.'),
				fc.stringMatching(/^\d{1,3}$/),
			)
			.map(
				([h, m, s, sep, ms]) =>
					`${h === null ? '' : `${h}:`}${m}:${s}${sep}${ms}`,
			);
		const block = fc
			.tuple(
				fc.constantFrom('', '1\n', 'x\n'),
				stamp,
				stamp,
				fc.constantFrom('', ' align:start'),
				fc.array(
					fc.string({
						unit: fc.constantFrom(
							'a',
							' ',
							'-->',
							'WEBVTT',
							',',
						),
						maxLength: 4,
					}),
					{ maxLength: 3 },
				),
			)
			.map(
				([id, a, b, set, body]) =>
					`${id}${a} --> ${b}${set}\n${body.join('\n')}`,
			);
		holds(
			assert,
			fc.property(
				fc.array(block, { maxLength: 4 }),
				fc.constantFrom('\n\n', '\r\n\r\n', '\n\n\n'),
				(blocks, gap) => {
					const cues = parseSubtitles(
						blocks.join(gap),
					);
					const same = (c: Cue[]) =>
						JSON.stringify(c) ===
						JSON.stringify(cues);
					return (
						same(
							parseSubtitles(
								writeSrt(cues),
							),
						) &&
						same(
							parseSubtitles(
								writeVtt(cues),
							),
						) &&
						same(
							parseSubtitles(
								writeVtt(
									parseSubtitles(
										writeSrt(
											cues,
										),
									),
								),
							),
						)
					);
				},
			),
		);
	});

	test('subtitles: shifting keeps 0 <= start <= end and order, and composes forward; scaling keeps order', function (assert) {
		const cue = fc
			.tuple(fc.nat(1e7), fc.nat(1e7))
			.map(([start, end]): Cue => ({ start, end, text: '' }));
		holds(
			assert,
			fc.property(
				fc.array(cue, { maxLength: 6 }),
				fc.integer({ min: -2e7, max: 2e7 }),
				fc.nat(1e6),
				fc.nat(1e6),
				fc.constantFrom(...RATES.map((r) => r.fps)),
				fc.constantFrom(...RATES.map((r) => r.fps)),
				(raw, d, a, b, from, to) => {
					const cues = [...raw].sort(
						(x, y) => x.start - y.start,
					);
					const shifted = shiftCues(cues, d);
					const scaled = scaleCues(
						cues,
						from / to,
					);
					const sorted = (c: Cue[]) =>
						c.every(
							(x, i) =>
								!i ||
								c[i - 1]!
									.start <=
									x.start,
						);
					return (
						shifted.every(
							(c) =>
								0 <= c.start &&
								c.start <=
									c.end,
						) &&
						sorted(shifted) &&
						sorted(scaled) &&
						JSON.stringify(
							shiftCues(
								shiftCues(
									cues,
									a,
								),
								b,
							),
						) ===
							JSON.stringify(
								shiftCues(
									cues,
									a + b,
								),
							)
					);
				},
			),
		);
	});

	test('expression formats: LaTeX braces, Typst parentheses and MathML tags balance after any typing', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(fc.constantFrom(...expressionKeys), {
					maxLength: 30,
				}),
				formatsHold,
			),
		);
	});

	domTest(
		'expression formats: MathML parses as XML after any typing',
		function (assert) {
			holds(
				assert,
				fc.property(
					fc.array(
						fc.constantFrom(
							...expressionKeys,
						),
						{ maxLength: 30 },
					),
					(keys) => {
						const e = new Expression(
							'',
							'x',
						);
						for (const key of keys)
							e.apply(key);
						const mathml = toMathml(
							e.root,
							'x',
						);
						return (
							!mathml ||
							!new DOMParser()
								.parseFromString(
									mathml,
									'application/xml',
								)
								.querySelector(
									'parsererror',
								)
						);
					},
				),
			);
		},
	);

	test('mosaic: the cover sits centred inside the grid; figure splits formatBytes', function (assert) {
		const side = fc.integer({ min: 1, max: 4000 });
		holds(
			assert,
			fc.property(
				fc.nat(60),
				fc.nat(30),
				fc.record({ width: side, height: side }),
				fc.record({ width: side, height: side }),
				fc.nat(1e10),
				(columns, rows, cell, picture, bytes) => {
					const c = cover(
						columns,
						rows,
						cell,
						picture,
					);
					const f = figure(bytes);
					return (
						c.x >= 0 &&
						c.y >= 0 &&
						c.x + c.columns <= columns &&
						c.y + c.rows <= rows &&
						c.x ===
							Math.floor(
								(columns -
									c.columns) /
									2,
							) &&
						c.y ===
							Math.floor(
								(rows -
									c.rows) /
									2,
							) &&
						(columns < 1 ||
							c.columns >= 1) &&
						(rows < 1 || c.rows >= 1) &&
						`${f.value} ${f.unit}` ===
							formatBytes(bytes)
					);
				},
			),
		);
	});

	test('exhaustive: a UniversalString above U+10FFFF reads as Bad DER, not an engine message', function (assert) {
		const der = derOf(LEAF);
		const errors = new Set<string>();
		// tag from mutation proof
		for (let v = 0; v < 256; v++) {
			const bytes = der.slice();
			bytes[60] = v;
			const [block] = readInput(toPem(bytes, 'CERTIFICATE'));
			if (block?.error) errors.add(block.error);
		}
		assert.deepEqual(
			[...errors].filter(
				(e) =>
					![
						'Bad DER',
						'Bad DER length',
						'Bad OID',
						'Bad time',
						'Not a certificate',
						'Truncated DER',
						'Unsupported tag',
					].includes(e),
			),
			[],
		);
	});

	test('cert-decoder: blocks are ordered inside the text, marks rebuild it, cards follow the blocks', function (assert) {
		const piece = fc.constantFrom(
			LEAF,
			ROOT,
			REQUEST,
			EXPIRED,
			'-----BEGIN CERTIFICATE-----\nAA\n-----END CERTIFICATE-----',
			'-----BEGIN CERTIFICATE-----',
			'MIIB',
			'\n',
			' x ',
		);
		holds(
			assert,
			fc.property(
				fc.array(piece, { maxLength: 5 }),
				fc.date({ noInvalidDate: true }),
				(parts, now) => {
					const text = parts.join('');
					const blocks = readInput(text);
					const shown = cards(blocks, now);
					return (
						blocks.every(
							(b, i) =>
								b.start <=
									b.end &&
								b.end <=
									text.length &&
								b.start >=
									(i
										? blocks[
												i -
													1
											]!
												.end
										: 0),
						) &&
						certMarks(text, blocks)
							.map((m) => m.text)
							.join('') === text &&
						shown.length ===
							blocks.length &&
						shown.every(
							(c) =>
								!!c.error ===
								!c.role,
						) &&
						shown.every((c) => {
							const v = c.validity;
							return (
								!v ||
								(v.used >= 0 &&
									v.used <=
										1 &&
									v.seconds >=
										0)
							);
						})
					);
				},
			),
			100,
		);
	});

	test('cert-decoder: validity is a clamped share and agrees with its state', function (assert) {
		const at = fc.integer({ min: -8.64e15, max: 8.64e15 });
		holds(
			assert,
			fc.property(at, at, at, (from, to, now) => {
				const cert = derOf(LEAF);
				const [block] = readInput(
					toPem(cert, 'CERTIFICATE'),
				);
				const v = validity(
					{
						...block!.cert!,
						notBefore: new Date(from),
						notAfter: new Date(to),
					},
					new Date(now),
				)!;
				const want =
					now >= to
						? 'expired'
						: now < from
							? 'early'
							: 'valid';
				return (
					v.state === want &&
					v.used >= 0 &&
					v.used <= 1 &&
					v.seconds >= 0
				);
			}),
		);
	});

	test('cert-decoder: fileText never throws, and a DER file reads back as the same certificate', function (assert) {
		holds(
			assert,
			fc.property(
				fc.uint8Array({ maxLength: 40 }),
				(bytes) => {
					fileText(bytes);
					return true;
				},
			),
		);
		for (const pem of [LEAF, ROOT, REQUEST, EXPIRED]) {
			const der = derOf(pem);
			const [block] = readInput(fileText(der));
			assert.strictEqual(block?.cert?.der.join(), der.join());
		}
	});

	test('exhaustive: jwt marks rebuild every short token text', function (assert) {
		const wrong = allStrings([' ', '.', 'a', '\n'], 6).filter(
			(t) => {
				const runs = jwtMarks(t);
				return (
					runs.map((m) => m.text).join('') !==
						t ||
					runs.some(
						(m, i) =>
							!m.text ||
							(i > 0 &&
								runs[i - 1]!
									.part ===
									m.part),
					)
				);
			},
		);
		assert.deepEqual(wrong, []);
	});

	test('exhaustive: duration gives the largest whole unit, 0 to 400 days by the second', function (assert) {
		const sizes: Record<string, number> = {
			y: 31_536_000,
			d: 86_400,
			h: 3_600,
			m: 60,
			s: 1,
		};
		const wrong: number[] = [];
		for (let s = 0; s < 400 * 86_400; s += s < 200_000 ? 1 : 997) {
			const [n, unit] = duration(s + 0.5);
			const size = sizes[unit]!;
			const k = Number(n);
			const next = Math.min(
				...Object.values(sizes).filter((x) => x > size),
			);
			if (
				k * size > s ||
				(k + 1) * size <= s ||
				s >= next ||
				(s >= 1 && k < 1)
			)
				wrong.push(s);
		}
		assert.deepEqual(wrong, []);
	});

	test('exhaustive: jwtState only moves early, valid, expired as time passes', function (assert) {
		const rank = { early: 0, valid: 1, expired: 2 };
		const claim = (key: 'exp' | 'nbf', seconds: number) =>
			({ key, seconds }) as JwtTimeClaim;
		let checked = 0;
		for (let exp = -1; exp < 7; exp++)
			for (let nbf = -1; nbf <= Math.max(exp, 6); nbf++) {
				if (exp >= 0 && nbf > exp) continue;
				const timeClaims = [
					...(exp >= 0
						? [claim('exp', exp)]
						: []),
					...(nbf >= 0
						? [claim('nbf', nbf)]
						: []),
				];
				let last = -1;
				for (let now = 0; now <= 8; now += 0.5) {
					const state = jwtState(
						{ timeClaims } as never,
						new Date(now * 1000),
					);
					const r = state ? rank[state] : 1;
					const stated =
						state !== null || exp < 0;
					assert.true(
						r >= last,
						`${exp} ${nbf} ${now}`,
					);
					assert.true(
						stated,
						`${exp} ${nbf} ${now}`,
					);
					last = r;
					checked++;
				}
			}
		assert.strictEqual(checked, 731);
	});

	test('jwt timeline: ticks, now and band sit on the axis, ticks strictly ascend', function (assert) {
		const claim = fc.record({
			key: fc.constantFrom(
				'exp' as const,
				'nbf' as const,
				'iat' as const,
			),
			seconds: fc.integer({ min: 0, max: 4e9 }),
			label: fc.constant('Issued' as const),
			absolute: fc.constant('1 Jan 2000, 00:00:00'),
			past: fc.boolean(),
		});
		const on = (x: number) => x >= 0 && x <= 1;
		holds(
			assert,
			fc.property(
				fc.array(claim, { maxLength: 4 }),
				fc.integer({ min: 0, max: 4e9 }),
				(claims, now) => {
					const t = timeline(
						claims,
						new Date(now * 1000),
					);
					return (
						t.ticks.every(
							(k, i) =>
								on(k.at) &&
								(!i ||
									t.ticks[
										i -
											1
									]!.at <
										k.at),
						) &&
						on(t.now) &&
						(!t.band ||
							(on(t.band.from) &&
								on(t.band.to)))
					);
				},
			),
		);
	});

	test('exhaustive: runRegex never throws for any flag string the tool can hold', function (assert) {
		const flags = allStrings([...'gims'], 4);
		let invalid = 0;
		for (const f of flags)
			for (const p of [
				'a',
				'(b)|c',
				'(?:)',
				'\\b',
				'a**',
				'(',
			]) {
				const outcome = runRegex(p, f, 'ab\nba');
				if (outcome.kind === 'invalid') invalid++;
			}
		// repeated flags: all invalid
		assert.strictEqual(invalid, (flags.length - 65) * 6 + 65 * 2);
	});

	test('runRegex: matches equal matchAll, pieces rebuild the text, the list has a line per match and group', function (assert) {
		const pattern = fc.string({
			unit: fc.constantFrom(
				'a',
				'b',
				'.',
				'*',
				'?',
				'|',
				'(',
				')',
				'^',
				'$',
				'\\b',
				'[ab]',
				'+',
				'(?:',
				'x{0,2}',
				'(?<n>a)',
			),
			maxLength: 6,
		});
		const flags = fc.subarray([...'gims']).map((f) => f.join(''));
		const text = fc.string({
			unit: fc.constantFrom('a', 'b', 'A', '\n', ' ', '😀'),
			maxLength: 8,
		});
		holds(
			assert,
			fc.property(pattern, flags, text, (p, f, t) => {
				const outcome = runRegex(p, f, t);
				let valid = true;
				try {
					new RegExp(p, f);
				} catch {
					valid = false;
				}
				if (!p) return outcome.kind === 'empty';
				if (!valid) return outcome.kind === 'invalid';
				if (outcome.kind !== 'matched') return false;
				const ref = f.includes('g')
					? [...t.matchAll(new RegExp(p, f))]
					: [new RegExp(p, f).exec(t)].filter(
							(m) => m !== null,
						);
				const lines = matchLines(t, outcome.matches);
				return (
					outcome.matches.length === ref.length &&
					ref.every((m, i) => {
						const got = outcome.matches[i]!;
						return (
							got.start === m.index &&
							got.end ===
								m.index +
									m[0]
										.length &&
							got.groups.length ===
								m.length - 1 &&
							outcome.groups ===
								m.length - 1
						);
					}) &&
					pieces(t, outcome.matches)
						.map((x) => x.text)
						.join('') === t &&
					lines.length ===
						outcome.matches
							.slice(0, 100)
							.reduce(
								(n, m) =>
									n +
									1 +
									m.groups
										.length,
								0,
							)
				);
			}),
		);
	});

	test('json shape: tokenRuns rebuild any text; on formatted JSON gaps are space and keys are counted', function (assert) {
		holds(
			assert,
			fc.property(fc.string(), (t) => {
				const runs = tokenRuns(t);
				return (
					runs.map((r) => r.text).join('') ===
						t &&
					runs.every(
						(r, i) =>
							r.text &&
							(r.kind !== null ||
								runs[i - 1]
									?.kind !==
									null),
					)
				);
			}),
		);
		holds(
			assert,
			fc.property(fc.jsonValue({ maxDepth: 4 }), (v) => {
				const runs = tokenRuns(
					JSON.stringify(v, null, 2),
				);
				return (
					runs.every(
						(r) =>
							r.kind !== null ||
							/^\s+$/.test(r.text),
					) &&
					runs.filter((r) => r.kind === 'key')
						.length === keyCount(v)
				);
			}),
		);
	});

	test('json shape: counts match the value, cells nest in their parents, focus and lines land', function (assert) {
		holds(
			assert,
			fc.property(
				fc.jsonValue({ maxDepth: 4 }),
				fc.array(fc.nat(4), { maxLength: 4 }),
				(v, steps) => {
					const shape = shapeOf(
						v,
						['root', ...steps].join('.'),
					);
					const lines = JSON.stringify(
						v,
						null,
						2,
					).split('\n');
					const byPath = new Map(
						shape.cells.map((c) => [
							c.path,
							c,
						]),
					);
					const valueAt = (path: string) =>
						path
							.split('.')
							.slice(1)
							.reduce<unknown>(
								(at, step) =>
									Object.values(
										at as object,
									)[
										Number(
											step,
										)
									],
								v,
							);
					return (
						shape.values === leaves(v) &&
						shape.keys === keyCount(v) &&
						shape.depth === nesting(v) &&
						byPath.has(shape.focus) &&
						shape.cells.every((c) => {
							const value = valueAt(
								c.path,
							);
							const parentPath =
								c.path
									.split(
										'.',
									)
									.slice(
										0,
										-1,
									)
									.join(
										'.',
									);
							const parent =
								byPath.get(
									parentPath,
								);
							const holder =
								parentPath
									? valueAt(
											parentPath,
										)
									: undefined;
							const key =
								holder &&
								!Array.isArray(
									holder,
								)
									? Object.keys(
											holder,
										)[
											Number(
												c.path
													.split(
														'.',
													)
													.at(
														-1,
													),
											)
										]
									: undefined;
							const head =
								key ===
								undefined
									? ''
									: `${JSON.stringify(key)}: `;
							const line =
								lines[
									c.line
								]!.trimStart();
							return (
								(c.path ===
									'root' ||
									(!!parent &&
										c.depth ===
											parent.depth +
												1 &&
										c.start >=
											parent.start -
												1e-12 &&
										c.end <=
											parent.end +
												1e-12)) &&
								c.start <=
									c.end &&
								line.startsWith(
									head,
								) &&
								line
									.slice(
										head.length,
									)
									.startsWith(
										JSON.stringify(
											value,
										)[0]!,
									)
							);
						})
					);
				},
			),
		);
	});

	test('json shape: errorExcerpt windows the error line around the column', function (assert) {
		holds(
			assert,
			fc.property(
				fc.string(),
				fc.integer({ min: -3, max: 40 }),
				fc.integer({ min: -3, max: 60 }),
				(t, line, column) => {
					const e = errorExcerpt(t, line, column);
					const text =
						t.split('\n')[line - 1] ?? '';
					return (
						text.includes(
							e.before +
								e.at +
								e.after,
						) &&
						e.before.length <= 24 &&
						e.after.length <= 24 &&
						[...e.at].length <= 1
					);
				},
			),
		);
	});

	domTest(
		'pastedHtml: output holds no script-capable element or handler',
		function (assert) {
			const piece = fc.constantFrom(
				'<p>',
				'</p>',
				'<b>',
				'</b>',
				'<h1>',
				'<li>',
				'<table>',
				'<td>',
				'<template>',
				'</template>',
				'<script>',
				'</script>',
				'<style>',
				'</style>',
				'<!--',
				'-->',
				'<svg>',
				'</svg>',
				'<math><mi>',
				'<noscript>',
				'<textarea>',
				'<select>',
				'<form>',
				'<iframe>',
				'<xmp>',
				'<img src=x onerror=1>',
				'<p onclick="1">',
				'<div title="<p>">',
				'<a href="x">',
				'</a>',
				'x',
				' ',
				'&lt;',
				'<![CDATA[',
				']]>',
			);
			const banned =
				'script, style, img, picture, svg, iframe, object, embed, meta, link, template';
			holds(
				assert,
				fc.property(
					fc.array(piece, { maxLength: 10 }),
					(parts) => {
						const out = pastedHtml(
							parts.join(''),
						);
						if (out === null) return true;
						const doc =
							new DOMParser().parseFromString(
								out,
								'text/html',
							);
						return (
							!doc.querySelector(
								banned,
							) &&
							[
								...doc.querySelectorAll(
									'*',
								),
							].every((el) =>
								[
									...el.attributes,
								].every(
									(a) =>
										!/^on/i.test(
											a.name,
										),
								),
							)
						);
					},
				),
			);
		},
	);

	domTodo('pastedHtml is idempotent', function (assert) {
		// noscript reparses into head
		const out = pastedHtml('<td><noscript>--><p>');
		assert.strictEqual(out, '<noscript>--&gt;<p></p></noscript>');
		assert.strictEqual(pastedHtml(out!), out);
	});

	domTodo('pastedHtml drops javascript: URLs', function (assert) {
		// javascript: href kept, sandboxed
		assert.false(
			(
				pastedHtml(
					'<a href="javascript:alert(1)">a</a>',
				) ?? ''
			).includes('javascript:'),
		);
	});
});
