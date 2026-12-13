// usage: bun scripts/verify/proofs/gaps-geometry.mjs
// too slow for qunit
import {
	exportSize,
	layoutTree,
	maxExportPixels,
	maxExportSide,
} from '../../../app/components/tools/image-stitcher/stitch.ts';
import { layout as pdfLayout } from '../../../app/components/tools/image-to-pdf/layout.ts';
import { BLEED_MM, MM_TO_POINTS } from '../../../app/lib/imposition.ts';
import { paperSizeGroups } from '../../../app/lib/paper-sizes.ts';
import { resultLines } from '../../../app/components/tools/line-height-calc/line-height.ts';
import { span } from '../../../app/components/tools/typo-calc/units.ts';
import {
	geometry as scrollGeometry,
	slices,
} from '../../../app/components/tools/scroll-genny/scroll.ts';
import {
	codeLabel,
	codeText,
	describeGlyph,
	filterCodes,
	utf8,
} from '../../../app/components/tools/glyph-browser/glyphs.ts';

let failures = 0;

function claim(name, domain, run) {
	const started = performance.now();
	let count = 0;
	let bad = null;
	try {
		count = run();
	} catch (e) {
		bad = e instanceof Error ? e.message : String(e);
	}
	const ms = Math.round(performance.now() - started);
	if (bad) {
		failures++;
		console.log(`FAIL ${name}: ${domain}\n  counterexample: ${bad}`);
	} else {
		console.log(`ok ${name}: exhaustive(${domain}, ${count}) ${ms} ms`);
	}
}

function must(cond, ...what) {
	if (!cond)
		throw new Error(
			what
				.map((w) => (typeof w === 'string' ? w : JSON.stringify(w)))
				.join(' '),
		);
}

const near = (a, b, eps = 1e-9) =>
	Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

const range = (from, to, step = 1) =>
	Array.from(
		{ length: Math.round((to - from) / step) + 1 },
		(_, i) => from + i * step,
	);

const src = (id, w, h) => ({ id, name: id, el: {}, url: '', w, h });
const srcs = [src('a', 800, 600), src('b', 300, 900), src('c', 500, 500)];
const byId = new Map(srcs.map((s) => [s.id, s]));
const leafOptions = srcs.flatMap((s) =>
	['match', 'cheese', 'matte'].map((f) => [s.id, f]),
);

const memo = new Map();
function shapes(n) {
	if (memo.has(n)) return memo.get(n);
	const out = n === 1 ? [{ leaf: true }] : [];
	const compose = (left, parts) => {
		if (left === 0) {
			if (parts.length < 2) return;
			const choices = parts.map(shapes);
			const pick = (i, picked) => {
				if (i === choices.length) {
					for (const dir of ['row', 'col'])
						out.push({ leaf: false, dir, children: picked });
					return;
				}
				for (const c of choices[i]) pick(i + 1, [...picked, c]);
			};
			pick(0, []);
			return;
		}
		for (let p = 1; p <= left; p++) compose(left - p, [...parts, p]);
	};
	if (n > 1) compose(n, []);
	memo.set(n, out);
	return out;
}

let keySeq = 0;
function build(s, leaves, at = { i: 0 }) {
	if (s.leaf) {
		const [srcId, fit] = leaves[at.i++];
		return { kind: 'img', key: `k${keySeq++}`, srcId, fit };
	}
	return {
		kind: 'split',
		key: `s${keySeq++}`,
		dir: s.dir,
		children: s.children.map((c) => build(c, leaves, at)),
	};
}

const splitsOf = (node) =>
	node.kind === 'img'
		? 0
		: node.children.length -
			1 +
			node.children.reduce((a, c) => a + splitsOf(c), 0);

const overlap = (a, b) =>
	Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
	Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

claim(
	'stitcher tree layouts tile the composite once, leaves in aspect, base at its pixels',
	'every ordered tree of 1..4 leaves with row/col splits x 3 images x 3 fits a leaf',
	() => {
		let count = 0;
		let expected = 0;
		for (let n = 1; n <= 4; n++) {
			expected += shapes(n).length * leafOptions.length ** n;
			for (const shape of shapes(n))
				for (let code = 0; code < leafOptions.length ** n; code++) {
					const leaves = [];
					for (let i = 0, c = code; i < n; i++, c = Math.floor(c / 9))
						leaves.push(leafOptions[c % 9]);
					const root = build(shape, leaves);
					const l = layoutTree(root, byId, 'a');
					count++;
					must(!!l && l.ops.length === n, 'ops', root);
					const { width: W, height: H, ops } = l;
					const eps = 1e-9 * Math.max(W, H);
					let area = 0;
					for (const [i, op] of ops.entries()) {
						const d = op.dest;
						must(
							d.x >= -eps &&
								d.y >= -eps &&
								d.x + d.width <= W + eps &&
								d.y + d.height <= H + eps,
							'outside',
							root,
						);
						area += d.width * d.height;
						for (const other of ops.slice(i + 1))
							must(
								overlap(d, other.dest) <= eps * Math.max(W, H),
								'overlap',
								root,
							);
						const aspect =
							op.fit === 'cheese' ? op.src.w / op.src.h : 800 / 600;
						must(near(d.width / d.height, aspect), 'aspect', root);
						if (op.fit === 'match') {
							const s = op.source;
							must(
								s.x >= -1e-9 &&
									s.y >= -1e-9 &&
									s.x + s.width <= op.src.w + 1e-9 &&
									s.y + s.height <= op.src.h + 1e-9 &&
									near(s.width / s.height, aspect),
								'crop',
								root,
							);
						}
					}
					must(near(area, W * H), 'area', root);
					const base = ops.find((o) => o.isBase);
					must(
						!base ||
							(near(base.dest.width, 800) && near(base.dest.height, 600)),
						'base',
						root,
					);
					must(l.seams.length === splitsOf(root), 'seams', root);
				}
		}
		must(count === expected, 'domain size', count, expected);
		return count;
	},
);

claim(
	'stitcher export never passes 16384 a side or 64 MP, sizes within the caps unchanged',
	'w, h in 1..64 and 1000..40000 step 7',
	() => {
		const sides = [...range(1, 64), ...range(1000, 40000, 7)];
		let count = 0;
		for (const w of sides)
			for (const h of sides) {
				const s = exportSize(w, h);
				const within = Math.max(w, h) <= maxExportSide && w * h <= maxExportPixels;
				must(
					s.width * s.height <= maxExportPixels &&
						Math.max(s.width, s.height) <= maxExportSide &&
						s.width >= 1 &&
						s.height >= 1 &&
						(!within || (s.width === w && s.height === h)),
					{ w, h, s },
				);
				count++;
			}
		must(count === sides.length ** 2, 'domain size');
		return count;
	},
);

const catalogueIds = [
	...new Set(paperSizeGroups.flatMap((g) => g.sizes.map((s) => s.id))),
];

claim(
	'image to pdf layouts: area = inset page, contain inside and touching, cover covers, stretch fills, when the margin fits',
	'every catalogue id and match x 3 orientations x 3 fits x margin 0..30 mm x bleed x 3 image shapes',
	() => {
		let count = 0;
		let all = 0;
		const offPage = new Set();
		for (const sizeId of [...catalogueIds, 'match'])
			for (const orientation of ['auto', 'portrait', 'landscape'])
				for (const fit of ['contain', 'cover', 'stretch'])
					for (let marginMm = 0; marginMm <= 30; marginMm++)
						for (const bleed of [false, true])
							for (const [w, h] of [
								[100, 100],
								[300, 100],
								[100, 300],
							]) {
								all++;
								const l = pdfLayout(w, h, {
									sizeId,
									orientation,
									fit,
									marginMm,
									bleed,
								});
								const bleedPt = bleed ? BLEED_MM * MM_TO_POINTS : 0;
								const marginPt = marginMm * MM_TO_POINTS;
								const inset = marginPt ? bleedPt + marginPt : 0;
								if (2 * inset + 1 > Math.min(l.page.width, l.page.height)) {
									offPage.add(`${sizeId}@${marginMm}${bleed ? '+bleed' : ''}`);
									continue;
								}
								count++;
								const at = { sizeId, orientation, fit, marginMm, bleed, w, h };
								const eps = 1e-9 * Math.max(l.page.width, l.page.height);
								const inside = (r, o) =>
									r.x >= o.x - eps &&
									r.y >= o.y - eps &&
									r.x + r.width <= o.x + o.width + eps &&
									r.y + r.height <= o.y + o.height + eps;
								const page = { x: 0, y: 0, ...l.page };
								must(
									near(l.page.width, l.trim.width + 2 * bleedPt) &&
										inside(l.trim, page) &&
										inside(l.area, page) &&
										near(l.area.x, inset) &&
										near(l.area.width, l.page.width - 2 * inset),
									'page',
									at,
								);
								const mode =
									sizeId === 'match'
										? inset === 0 && bleedPt
											? 'cover'
											: 'contain'
										: fit;
								const p = l.placement;
								const a = l.area;
								if (mode === 'contain')
									must(
										inside(p, a) &&
											(near(p.width, a.width) || near(p.height, a.height)),
										'contain',
										at,
									);
								else if (mode === 'cover') must(inside(a, p), 'cover', at);
								else
									must(
										near(p.x, a.x) &&
											near(p.width, a.width) &&
											near(p.height, a.height),
										'stretch',
										at,
									);
							}
		console.log(
			`  margin too wide for the page (the todo counterexample): ${offPage.size} paper/margin/bleed settings of ${all / 27}, e.g. ${[...offPage].slice(0, 4).join(', ')}`,
		);
		must(count + [...offPage].length * 27 === all, 'domain size', count, all);
		return count;
	},
);

claim(
	'line height shown value monotone in size for every ratio, reads back within 0.00005',
	'size 1.00..200.00 every 0.01 x ratio 0.80..3.00 every 0.05',
	() => {
		let count = 0;
		for (let r = 80; r <= 300; r += 5) {
			const m = r / 100;
			let previous = -Infinity;
			for (let k = 100; k <= 20000; k++) {
				const size = k / 100;
				const lh = Number(resultLines(size, m)[0].value.replace('px', ''));
				must(lh >= previous && Math.abs(lh - size * m) <= 5e-5 + 1e-12 * size, {
					size,
					m,
					lh,
					previous,
				});
				previous = lh;
				count++;
			}
		}
		must(count === 45 * 19901, 'domain size');
		return count;
	},
);

claim(
	'typo gauge value of 1 px or more sits between 36 % and 90 % of the span',
	'px 1.000..10000.000 every 0.001',
	() => {
		let count = 0;
		for (let k = 1000; k <= 10_000_000; k++) {
			const px = k / 1000;
			const share = px / span(px);
			must(share >= 0.36 - 1e-12 && share <= 0.9 + 1e-12, { px, share });
			count++;
		}
		must(count === 9_999_001, 'domain size');
		return count;
	},
);

claim(
	'scroll slices place every image column once, in order, inside their tiles, fill split within 1 px, no spare slide',
	'width 1..1000 x height 1..200 x 5 ratios',
	() => {
		let count = 0;
		for (let width = 1; width <= 1000; width++)
			for (let height = 1; height <= 200; height++)
				for (const ratio of [4 / 5, 1, 1 / 32, 32, 16 / 9]) {
					const g = scrollGeometry(width, height, ratio);
					const ss = slices(g);
					must(ss.length === g.slideCount, 'count', { width, height, ratio });
					let next = 0;
					for (const [i, s] of ss.entries()) {
						if (s.sourceWidth === 0) continue;
						must(
							s.sourceX === next &&
								s.drawX >= 0 &&
								s.drawX + s.sourceWidth <= g.tileWidth &&
								i * g.tileWidth + s.drawX - g.imageStart === s.sourceX,
							{ width, height, ratio, i },
						);
						next = s.sourceX + s.sourceWidth;
					}
					const fill = g.tileWidth * g.slideCount - width;
					must(
						next === width &&
							(g.slideCount - 1) * g.tileWidth < width &&
							Math.abs(g.imageStart - (fill - g.imageStart)) <= 1 &&
							g.needsFill === fill > 0,
						{ width, height, ratio },
					);
					count++;
				}
		must(count === 1000 * 200 * 5, 'domain size');
		return count;
	},
);

const jsReads = (js, code, ch) => {
	const astral = /^\\u\{([0-9a-f]+)\}$/.exec(js);
	return code > 0xffff
		? !!astral && parseInt(astral[1], 16) === code
		: JSON.parse(`"${js}"`) === ch;
};

claim(
	'glyph copies read back (text, HTML, CSS, JS), the label finds and describes the code point, UTF-8 decodes to it',
	'every code point 0..0x10FFFF',
	() => {
		const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
		let count = 0;
		for (let code = 0; code <= 0x10ffff; code++) {
			const ch = String.fromCodePoint(code);
			const html = /^&#x([0-9a-f]+);$/.exec(codeText(code, 'html'));
			const css = /^\\([0-9a-f]{1,6})$/.exec(codeText(code, 'css'));
			const label = codeLabel(code);
			const described = describeGlyph(label);
			const surrogate = code >= 0xd800 && code <= 0xdfff;
			must(
				codeText(code, 'char') === ch &&
					html &&
					parseInt(html[1], 16) === code &&
					css &&
					parseInt(css[1], 16) === code &&
					jsReads(codeText(code, 'js'), code, ch) &&
					filterCodes([code], label).length === 1 &&
					described?.char === ch &&
					described.label === label &&
					(surrogate ||
						decoder.decode(
							Uint8Array.from(utf8(code).split(' '), (b) => parseInt(b, 16)),
						) === ch),
				label,
			);
			count++;
		}
		must(count === 0x110000, 'domain size');
		return count;
	},
);

console.log(failures ? `FAILURES (${failures})` : 'ALL PASS');
process.exit(failures ? 1 : 0);
