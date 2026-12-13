// usage: bun scripts/verify/proofs/errata-schemata.mjs
import { readFileSync } from 'node:fs';
// fast claims: inv-errata-schemata-test
const app = (path) => import(`../../../app/lib/${path}.ts`);
const { tokenise, fmt } = await app('errata/content/tokens');
const { readPageContent } = await app('errata/content/interpret');
const { rewriteStream } = await app('errata/content/rewrite');
const { buildHyphenator } = await app('errata/write/hyphenate');
const { layoutDoc } = await app('errata/write/layout');
const { rtfToDoc, RtfError } = await app('errata/write/rtf');
const text = await app('schemata/data-text');
const { PDFDocument, StandardFonts } = await import('pdf-lib');

let failed = 0;
async function claim(name, domain, run) {
	const started = performance.now();
	try {
		const count = await run();
		console.log(`ok ${name}: exhaustive(${domain}, ${count}) ${Math.round(performance.now() - started)} ms`);
	} catch (error) {
		failed++;
		console.log(`FAIL ${name}: ${error.message}`);
	}
}
const check = (condition, message) => {
	if (!condition) throw new Error(typeof message === 'function' ? message() : message);
};
const show = (value) => JSON.stringify(value, (_, v) => (v instanceof Set ? [...v] : v instanceof Uint8Array ? [...v] : v));
const same = (a, b) => Bun.deepEquals(a, b, true);
const bytesOf = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

function* strings(alphabet, max) {
	yield '';
	let level = [''];
	for (let n = 1; n <= max; n++) {
		const next = [];
		for (const s of level)
			for (const c of alphabet) {
				next.push(s + c);
				yield s + c;
			}
		level = next;
	}
}

const ranged = (bytes) => {
	let at = 0;
	for (const op of tokenise(bytes)) {
		check(op.start >= at && op.end > op.start && op.end <= bytes.length, () => `${show(bytes)} op ${op.op} ${op.start}..${op.end} after ${at}`);
		check(typeof op.op === 'string' && op.op.length > 0, 'operator');
		at = op.end;
	}
};

const TOKEN_ALPHABET = '()<>[]/\\ BIDE1.%';
await claim('tokenise ends on every input and gives ops with ascending, disjoint byte ranges inside the stream (delimiters)', `every string of length 0..5 over "${TOKEN_ALPHABET}"`, () => {
	let count = 0;
	for (const s of strings(TOKEN_ALPHABET, 5)) {
		ranged(bytesOf(s));
		count++;
	}
	return count;
});

await claim('a number written by fmt reads back as the same number', 'k/10000 for k in -2000000..2000000', () => {
	let count = 0;
	for (let k = -2_000_000; k <= 2_000_000; k++) {
		const v = k / 10000;
		const ops = tokenise(bytesOf(`${fmt(v)} w`));
		if (!(ops.length === 1 && ops[0].args.length === 1 && ops[0].args[0].t === 'num' && ops[0].args[0].v === v)) check(false, `${v} wrote ${fmt(v)}`);
		count++;
	}
	return count;
});

const pdf = await PDFDocument.create();
const helvetica = await pdf.embedFont(StandardFonts.Helvetica);
pdf.addPage([400, 300]).drawText('x', { x: 1, y: 1, size: 12, font: helvetica });
const contentPage = (await PDFDocument.load(await pdf.save())).getPage(0);
const FONT = readPageContent(contentPage).items[0].fontRes;
const readStream = (bytes) => readPageContent(contentPage, new Map([['', bytes]]));
const near = (a, b) => Math.abs(a - b) <= 0.01;
const boxNear = (a, b, dx = 0, dy = 0) => near(a.x0 + dx, b.x0) && near(a.y0 + dy, b.y0) && near(a.x1 + dx, b.x1) && near(a.y1 + dy, b.y1);
const TEXT_OPS = ['(ab) Tj', '[(a) -200 (b c)] TJ', "(a b) '", '2 1 (a b) "', '7 -9 Td', '3 -14 TD', '2 0 0 2 30 40 Tm', '0 1 -1 0 50 60 Tm', 'T*', '3 Tc', '2 Tw', '150 Tz', '4 Ts', `/${FONT} 9 Tf`];

await claim('rewriteStream: moving an item shifts only it, deleting an item removes only it, retyping a run leaves the others in place', `every BT block of 1..4 ops over ${TEXT_OPS.length} text operators, after a path, x every item`, () => {
	let count = 0;
	const sequences = [[]];
	for (let at = 0; at < sequences.length; at++) {
		const s = sequences[at];
		if (s.length) {
			const source = `1 0 0 1 5 5 cm 0 0 9 9 re f BT /${FONT} 12 Tf ${s.join(' ')} ET`;
			const before = readStream(bytesOf(source));
			before.items.forEach((item, k) => {
				const edit = { stream: '', from: item.from, to: item.to };
				const moved = readStream(rewriteStream(before, before.items, { ...edit, kind: 'move', dx: 11, dy: -7 }));
				check(moved.items.length === before.items.length && moved.items.every((a, i) => boxNear(before.items[i].bbox, a.bbox, i === k ? 11 : 0, i === k ? -7 : 0)), `move item ${k} of ${source}`);
				const rest = before.items.filter((_, i) => i !== k);
				const deleted = readStream(rewriteStream(before, before.items, { ...edit, kind: 'delete' }));
				check(deleted.items.length === rest.length && deleted.items.every((a, i) => boxNear(rest[i].bbox, a.bbox)), `delete item ${k} of ${source}`);
				if (item.kind === 'text') {
					const retyped = readStream(rewriteStream(before, before.items, { ...edit, kind: 'text', text: 'zz', codes: [0x7a, 0x7a] }));
					check(retyped.items.length === before.items.length && retyped.items.every((a, i) => (i === k ? a.text === 'zz' : a.text === before.items[i].text && boxNear(before.items[i].bbox, a.bbox))), `retype item ${k} of ${source}`);
				}
				count++;
			});
		}
		if (s.length < 4) for (const op of TEXT_OPS) sequences.push([...s, op]);
	}
	return count;
});

for (const [lang, patterns, exceptions] of [['en', 'hyph-en-us.pat.txt', 'hyph-en-us.hyp.txt'], ['de', 'hyph-de-1996.pat.txt', null]]) {
	const read = (file) => readFileSync(new URL(`../../../public/hyphenation/${file}`, import.meta.url), 'utf8');
	const hyphenate = buildHyphenator(read(patterns), exceptions ? read(exceptions) : '');
	const letters = lang === 'en' ? 'etaoinsr' : 'enisrtäß';
	const listed = exceptions ? read(exceptions).split(/\s+/).filter(Boolean).map((w) => w.replaceAll('-', '')) : [];
	await claim(`hyphenation (${lang}): break offsets ascend, leave 2 letters before and 3 after, and words under 5 letters never break`, `every word of 1..6 letters over "${letters}" in lower and upper case, and the ${listed.length} exception words`, () => {
		let count = 0;
		const one = (word) => {
			const points = hyphenate(word);
			check(points.every((p, i) => Number.isInteger(p) && p >= 2 && p <= word.length - 3 && (i === 0 || p > points[i - 1])), `${word} ${show(points)}`);
			check(word.length >= 5 || points.length === 0, word);
			check(same(hyphenate(word), points), `${word} differs on the second call`);
			count++;
		};
		for (const word of strings(letters, 6)) {
			one(word);
			one(word.toUpperCase());
		}
		listed.forEach(one);
		return count;
	});
}

const metrics = { pick: () => ({ file: 'f', advance: 0.5 }) };
const resolver = {
	char: (_p, run) => ({ font: 'inter', size: 10, bold: false, italic: false, underline: false, strike: false, colour: '#000000', ...run.props }),
	para: (p) => ({ align: 'left', lineSpacing: 1, spaceBefore: 0, spaceAfter: 0, indent: 0, firstLine: 0, widow: false, ...p.props }),
};
const paragraph = (id, content, props = {}) => ({ kind: 'para', id, style: 'body', props, runs: [{ text: content, props: {} }], dir: 'ltr' });
const setup = { width: 100, height: 56, margins: { top: 10, right: 10, bottom: 10, left: 10 } };

function placedOnce(doc, layout, label) {
	const at = new Map();
	layout.pages.forEach((page, index) => {
		check(page.index === index, `${label}: page index`);
		const { left, top, width, height } = page.content;
		for (const line of page.lines) {
			const block = doc.blocks[line.block];
			if (block.kind !== 'para') continue;
			const whole = block.runs.map((r) => r.text).join('');
			check(line.start === (at.get(line.block) ?? 0), `${label}: block ${line.block} line starts at ${line.start}, expected ${at.get(line.block) ?? 0}`);
			check(line.end > line.start || whole.length === 0, `${label}: empty line`);
			at.set(line.block, line.end);
			let offset = line.start;
			for (const span of line.spans) {
				check(span.start === offset && span.text === whole.slice(span.start, span.start + span.text.length), `${label}: span at ${span.start}`);
				check(span.xs.length === span.text.length + 1 && span.xs.every((x, i) => i === 0 || x >= span.xs[i - 1]), `${label}: xs`);
				offset += span.text.length;
			}
			check(offset === line.end, `${label}: spans end at ${offset}, line at ${line.end}`);
			check(line.top >= top - 1e-9 && line.top + line.height <= top + height + 1e-9, `${label}: line at ${line.top}+${line.height} outside ${top}..${top + height}`);
			const kept = whole.slice(line.start, line.end).trimEnd().length;
			const xs = line.spans.flatMap((s) => s.xs.slice(0, Math.max(0, Math.min(s.text.length, line.start + kept - s.start) + 1)));
			check(xs.every((x) => x >= left - 1e-9 && x <= left + width + 1e-9), `${label}: x ${show(xs)} outside ${left}..${left + width}`);
		}
	});
	doc.blocks.forEach((block, i) => {
		if (block.kind === 'para') check((at.get(i) ?? -1) === block.runs.map((r) => r.text).join('').length, `${label}: block ${i} ends at ${at.get(i)}`);
	});
}

const LAYOUT_ALPHABET = 'a -\t😀';
await claim('layout places every character of a paragraph in exactly one line, in order, inside the content box', `every text of 0..6 symbols over ["a"," ","-",tab,"😀"] x 4 alignments, box 8 em wide, 3 lines per page, after a full line`, () => {
	let count = 0;
	for (const s of strings([...LAYOUT_ALPHABET], 6))
		for (const align of ['left', 'centre', 'right', 'justify']) {
			const doc = { version: 1, name: 't', setup: { ...setup, width: 60 }, blocks: [paragraph('p0', 'aaaaaaaa', { align }), paragraph('p1', s.repeat(3), { align })] };
			placedOnce(doc, layoutDoc(doc, metrics, resolver), `${show(s)} ${align}`);
			count++;
		}
	return count;
});

await claim('rtfToDoc ends on every input, throws only RtfError, and gives a document with at least one block whose paragraphs hold runs', 'every string of length 0..5 over "{}\\\\ a1;\'-*u" after "{\\\\rtf1"', () => {
	let count = 0;
	for (const s of strings("{}\\ a1;'-*u", 5)) {
		let doc;
		try {
			doc = rtfToDoc(`{\\rtf1${s}`, 'x');
		} catch (error) {
			check(error instanceof RtfError, `${show(s)} threw ${error}`);
			count++;
			continue;
		}
		check(doc.blocks.length >= 1 && doc.blocks.every((b) => b.kind !== 'para' || b.runs.length >= 1), show(s));
		count++;
	}
	return count;
});

await claim('writeCsv then parseCsv with the same delimiter gives the same cells', 'rows of 1 or 2 cells, every cell of 0..3 characters over [a " , ; tab CR LF space], 3 delimiters', () => {
	let count = 0;
	const cells = [...strings(['a', '"', ',', ';', '\t', '\r', '\n', ' '], 3)];
	for (const delimiter of [',', ';', '\t']) {
		for (const a of cells) {
			if (!same(text.parseCsv(text.writeCsv([[a], [a]], delimiter), delimiter), [[a], [a]])) check(false, show({ delimiter, a }));
			count++;
		}
		for (const a of cells)
			for (const b of cells) {
				const rows = [[a, b]];
				const back = text.parseCsv(text.writeCsv(rows, delimiter), delimiter);
				if (!(back.length === 1 && back[0].length === 2 && back[0][0] === a && back[0][1] === b)) check(false, show({ delimiter, rows, back }));
				count++;
			}
	}
	return count;
});

await claim('printableRuns gives the same lines and carried run however the bytes are cut into calls, and they are the printable runs of at least min bytes', 'every byte string of 0..7 over [a, tab, NUL, 0x7f] x every cut x min 1..3', () => {
	let count = 0;
	for (const s of strings(['a', '\t', '\0', '\x7f'], 7)) {
		const bytes = bytesOf(s);
		const runs = s.split(/[\0\x7f]/);
		const carried = runs.pop();
		for (let min = 1; min <= 3; min++) {
			const want = runs.filter((r) => r.length >= min).map((r) => `${r}\n`).join('');
			for (let cut = 0; cut <= bytes.length; cut++) {
				const state = { run: '' };
				const out = text.printableRuns(bytes.subarray(0, cut), min, state) + text.printableRuns(bytes.subarray(cut), min, state);
				if (out !== want || state.run !== carried) check(false, show({ s, min, cut, out, run: state.run }));
				count++;
			}
		}
	}
	return count;
});

await claim('writeAss then parseAss keeps every cue time', 'every centisecond start in the first 12 hours', () => {
	let count = 0;
	const HOUR = 3_600_000;
	for (let hour = 0; hour < 12; hour++) {
		const cues = [];
		for (let ms = hour * HOUR; ms < (hour + 1) * HOUR; ms += 10) cues.push({ start: ms, end: ms + 10, text: 'a' });
		const back = text.parseAss(text.writeAss(cues));
		check(back.length === cues.length, `hour ${hour}: ${back.length} cues`);
		for (let i = 0; i < cues.length; i++)
			if (back[i].start !== cues[i].start || back[i].end !== cues[i].end) check(false, `${cues[i].start} came back as ${back[i].start}`);
		count += cues.length;
	}
	return count;
});

console.log(failed ? `FAILURES (${failed})` : 'ALL PASS');
process.exit(failed ? 1 : 0);
