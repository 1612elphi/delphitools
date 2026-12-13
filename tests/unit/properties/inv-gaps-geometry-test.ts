import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	band,
	batchDrop,
	batchGrid,
	compositeFrame,
	drop,
	exportSize,
	imageFrame as stitchImageFrame,
	layoutBatch,
	layoutTree,
	maxExportPixels,
	maxExportSide,
	splitterGrid,
	zone,
	SIDES,
	type Drop,
	type Fit,
	type Layout,
	type Rect,
	type Src,
	type TreeNode,
} from 'delphitools-v2/components/tools/image-stitcher/stitch';
import {
	layout as pdfLayout,
	sortedByName,
	type Layout as PdfLayout,
} from 'delphitools-v2/components/tools/image-to-pdf/layout';
import { paperSizeGroups, paperSizeFor } from 'delphitools-v2/lib/paper-sizes';
import {
	BLEED_MM,
	MM_TO_POINTS,
	PAPER_SIZES,
} from 'delphitools-v2/lib/imposition';
import type { FitMode, PageOrientation } from 'delphitools-v2/lib/pdf-pages';
import {
	activeMultiplier,
	customIndex,
	format as lhFormat,
	parseSize,
	presetFor,
	presets as lhPresets,
	resultLines,
	sizeRange,
	steppedSize,
} from 'delphitools-v2/components/tools/line-height-calc/line-height';
import {
	UNITS,
	UNIT_ORDER,
	formatValue,
	niceStep,
	nudged,
	span,
	step as unitStep,
	subdivisions,
	type Unit,
} from 'delphitools-v2/components/tools/typo-calc/units';
import { parseDecimal } from 'delphicanon/lib/number';
import {
	cell as typeCell,
	fit as typeFit,
	frames as typeFrames,
	longestWord,
	marqueeSize,
	sizes as typeSizes,
	wordCap,
	wrap,
} from 'delphitools-v2/components/tools/large-type/layout';
import { themes } from 'delphitools-v2/components/tools/large-type/themes';
import { contrastRatio } from 'delphitools-v2/lib/colour-maths';
import {
	allPicks,
	areaRatio,
	choiceFor,
	choiceId,
	closest,
	eighths,
	frames as paperFrames,
	pageQuery,
	parseQuery,
	reference,
	arrangements,
} from 'delphitools-v2/components/tools/paper-sizes/paper';
import {
	cover as matteCover,
	fit as matteFit,
	gradientLine,
	heightOf,
	longestSide,
	maxRatio,
	minWidth,
	shifted,
	widthLimit,
} from 'delphitools-v2/components/tools/matte-genny/matte';
import {
	clampZoom,
	covers,
	families,
	familyIndex,
	imageFrame as maskFrame,
	inFamily,
	side as maskSide,
	variantOf,
} from 'delphitools-v2/components/tools/image-masker/mask';
import {
	keptRect,
	margins,
	untrimmed,
} from 'delphitools-v2/components/tools/image-clipper/engine';
import {
	centred as favCentred,
	clamp as favClamp,
	fileName as favFile,
	icoSizes,
	minimumSide,
	role,
	sizes as favSizes,
	snippet,
} from 'delphitools-v2/components/tools/favicon-genny/favicon';
import {
	place,
	unitOf,
	zones,
} from 'delphitools-v2/components/tools/watermarker/watermark';
import {
	aspect as placeholderAspect,
	base64Utf8,
	escapeXml,
	placeholderSvg,
} from 'delphitools-v2/components/tools/placeholder-genny/placeholder';
import {
	geometry as scrollGeometry,
	slices,
} from 'delphitools-v2/components/tools/scroll-genny/scroll';
import {
	keptCodes,
	mergeRanges,
	parseRanges,
	selectedRanges,
	textCodes,
	unicodeRange,
	LAST_CODE,
	type Range,
} from 'delphitools-v2/components/tools/font-subsetter/selection';
import {
	faceStyle,
	glyphMap,
} from 'delphitools-v2/components/tools/font-subsetter/cmap';
import {
	chartRange,
	readFont,
	specimen,
} from 'delphitools-v2/components/tools/font-explorer/sfnt';
import {
	coveredCodes,
	inView,
	tableLayout,
} from 'delphitools-v2/components/tools/font-explorer/table';
import {
	CATEGORIES,
	categoryForCode,
	chart,
	codeLabel,
	codeText,
	describeGlyph,
	filterCodes,
	isVisible,
	utf8,
} from 'delphitools-v2/components/tools/glyph-browser/glyphs';

class Sweep {
	cases = 0;
	failure: string | null = null;

	check(ok: boolean, describe: () => string) {
		this.cases++;
		if (!ok && this.failure === null) this.failure = describe();
	}

	settle(assert: Assert, count: number) {
		assert.strictEqual(this.failure, null, 'no counterexample');
		assert.strictEqual(this.cases, count, 'domain size');
	}
}

const near = (a: number, b: number, eps = 1e-9) =>
	Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

const range = (from: number, to: number, step = 1) =>
	Array.from(
		{ length: Math.round((to - from) / step) + 1 },
		(_, i) => from + i * step,
	);

const show = (value: unknown) => JSON.stringify(value);

const src = (id: string, w: number, h: number): Src => ({
	id,
	name: id,
	el: {} as CanvasImageSource,
	url: '',
	w,
	h,
});

type Shape =
	{ leaf: true } | { leaf: false; dir: 'row' | 'col'; children: Shape[] };

const shapeMemo = new Map<number, Shape[]>();

function shapes(n: number): Shape[] {
	const known = shapeMemo.get(n);
	if (known) return known;
	const out: Shape[] = n === 1 ? [{ leaf: true }] : [];
	const compose = (left: number, parts: number[]) => {
		if (left === 0) {
			if (parts.length < 2) return;
			const choices = parts.map((p) => shapes(p));
			const pick = (i: number, picked: Shape[]) => {
				if (i === choices.length) {
					for (const dir of [
						'row',
						'col',
					] as const)
						out.push({
							leaf: false,
							dir,
							children: picked,
						});
					return;
				}
				for (const c of choices[i]!)
					pick(i + 1, [...picked, c]);
			};
			pick(0, []);
			return;
		}
		for (let p = 1; p <= left; p++)
			compose(left - p, [...parts, p]);
	};
	if (n > 1) compose(n, []);
	shapeMemo.set(n, out);
	return out;
}

let keySeq = 0;
function build(s: Shape, leaves: [string, Fit][], at = { i: 0 }): TreeNode {
	if (s.leaf) {
		const [srcId, fit] = leaves[at.i++]!;
		return { kind: 'img', key: `k${keySeq++}`, srcId, fit };
	}
	return {
		kind: 'split',
		key: `s${keySeq++}`,
		dir: s.dir,
		children: s.children.map((c) => build(c, leaves, at)),
	};
}

const splitsOf = (node: TreeNode): number =>
	node.kind === 'img'
		? 0
		: node.children.length -
			1 +
			node.children.reduce((a, c) => a + splitsOf(c), 0);

const stitchSrcs = [src('a', 800, 600), src('b', 300, 900), src('c', 500, 500)];
const stitchById = new Map(stitchSrcs.map((s) => [s.id, s]));
const leafOptions: [string, Fit][] = stitchSrcs.flatMap((s) =>
	(['match', 'cheese', 'matte'] as Fit[]).map((f): [string, Fit] => [
		s.id,
		f,
	]),
);

const overlap = (a: Rect, b: Rect) =>
	Math.max(
		0,
		Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
	) *
	Math.max(
		0,
		Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
	);

function stitchFault(
	root: TreeNode,
	layout: Layout | null,
	n: number,
): string | null {
	if (!layout) return 'no layout';
	const { width: W, height: H, ops } = layout;
	const eps = 1e-9 * Math.max(W, H);
	if (ops.length !== n) return `ops ${ops.length} of ${n}`;
	let area = 0;
	for (const [i, op] of ops.entries()) {
		const d = op.dest;
		if (
			d.x < -eps ||
			d.y < -eps ||
			d.x + d.width > W + eps ||
			d.y + d.height > H + eps
		)
			return `op ${i} outside ${show(d)}`;
		area += d.width * d.height;
		for (const other of ops.slice(i + 1))
			if (overlap(d, other.dest) > eps * Math.max(W, H))
				return `overlap ${show(d)} ${show(other.dest)}`;
		const aspect =
			op.fit === 'cheese' ? op.src.w / op.src.h : 800 / 600;
		if (!near(d.width / d.height, aspect, 1e-9))
			return `op ${i} aspect ${d.width / d.height} not ${aspect}`;
		if (op.fit === 'match') {
			const s = op.source;
			if (
				s.x < -1e-9 ||
				s.y < -1e-9 ||
				s.x + s.width > op.src.w + 1e-9 ||
				s.y + s.height > op.src.h + 1e-9
			)
				return `crop outside ${show(s)}`;
			if (!near(s.width / s.height, d.width / d.height, 1e-9))
				return `crop aspect ${show(s)}`;
		}
	}
	if (!near(area, W * H, 1e-9)) return `area ${area} of ${W * H}`;
	const base = ops.find((o) => o.isBase);
	if (
		base &&
		!(near(base.dest.width, 800) && near(base.dest.height, 600))
	)
		return `base at ${show(base.dest)}`;
	if (layout.seams.length !== splitsOf(root))
		return `seams ${layout.seams.length}`;
	for (const s of layout.seams)
		if (
			s.x < -eps ||
			s.y < -eps ||
			(s.vertical
				? s.y + s.length > H + eps
				: s.x + s.length > W + eps)
		)
			return `seam outside ${show(s)}`;
	return null;
}

function* stitchCases(maxLeaves: number) {
	for (let n = 1; n <= maxLeaves; n++)
		for (const shape of shapes(n)) {
			const total = leafOptions.length ** n;
			for (let code = 0; code < total; code++) {
				const leaves: [string, Fit][] = [];
				for (
					let i = 0, c = code;
					i < n;
					i++,
						c = Math.floor(
							c / leafOptions.length,
						)
				)
					leaves.push(
						leafOptions[
							c % leafOptions.length
						]!,
					);
				yield { n, root: build(shape, leaves) };
			}
		}
}

function stitchDomain(maxLeaves: number) {
	let count = 0;
	for (let n = 1; n <= maxLeaves; n++)
		count += shapes(n).length * leafOptions.length ** n;
	return count;
}

const catalogueIds = [
	...new Set(paperSizeGroups.flatMap((g) => g.sizes.map((s) => s.id))),
];

function pdfFault(
	l: PdfLayout,
	fit: FitMode,
	marginPt: number,
	bleedPt: number,
	match: boolean,
): string | null {
	const eps = 1e-9 * Math.max(l.page.width, l.page.height);
	const inside = (r: Rect, o: Rect) =>
		r.x >= o.x - eps &&
		r.y >= o.y - eps &&
		r.x + r.width <= o.x + o.width + eps &&
		r.y + r.height <= o.y + o.height + eps;
	const page = { x: 0, y: 0, ...l.page };
	if (
		!near(l.page.width, l.trim.width + 2 * bleedPt) ||
		!near(l.page.height, l.trim.height + 2 * bleedPt)
	)
		return 'page is not trim plus bleed';
	if (!inside(l.trim, page)) return 'trim off the page';
	if (!inside(l.area, page))
		return `area off the page ${show(l.area)} on ${show(l.page)}`;
	const inset = marginPt ? bleedPt + marginPt : 0;
	if (
		!near(l.area.x, inset) ||
		!near(l.area.width, l.page.width - 2 * inset)
	)
		return 'area is not the inset page';
	const mode = match
		? inset === 0 && bleedPt
			? 'cover'
			: 'contain'
		: fit;
	const p = l.placement;
	const a = l.area;
	if (mode === 'contain') {
		if (!inside(p, a))
			return `contained image off the area ${show(p)}`;
		if (!near(p.width, a.width) && !near(p.height, a.height))
			return 'contained image touches no side';
	} else if (mode === 'cover') {
		if (!inside(a, p)) return 'covered area not covered';
	} else if (!(
		near(p.x, a.x) &&
		near(p.width, a.width) &&
		near(p.height, a.height)
	))
		return 'stretch is not the area';
	return null;
}

const fits: FitMode[] = ['contain', 'cover', 'stretch'];
const orientations: PageOrientation[] = ['auto', 'portrait', 'landscape'];
const images: [number, number][] = [
	[100, 100],
	[300, 100],
	[100, 300],
];

const physical: Partial<Record<Unit, number>> = {
	in: 1,
	pt: 1 / 72,
	pc: 1 / 6,
	ag: 1 / 14,
	mm: 1 / 25.4,
	cm: 1 / 2.54,
	cc: 4.512 / 25.4,
};

const isNiceStep = (v: number) => {
	const power = 10 ** Math.floor(Math.log10(v));
	return [1, 2, 5, 10].some((m) => near(v, m * power, 1e-12));
};

module('Property | gaps geometry | stitcher, pdf and type', function () {
	test('stitcher: a tree layout tiles the composite once, each leaf in its aspect, the base at its own pixels', function (assert) {
		const sweep = new Sweep();
		for (const { n, root } of stitchCases(3)) {
			const fault = stitchFault(
				root,
				layoutTree(root, stitchById, 'a'),
				n,
			);
			sweep.check(
				fault === null,
				() => `${fault} for ${show(root)}`,
			);
		}
		sweep.settle(assert, stitchDomain(3));
	});

	test('stitcher: a batch grid holds every image once in first-image cells, in row-major order', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let n = 1; n <= 40; n++) {
			const srcs = range(1, n).map((i) =>
				src(
					`i${i}`,
					100 + ((i * 37) % 300),
					100 + ((i * 53) % 300),
				),
			);
			for (const columns of [undefined, ...range(1, n + 1)]) {
				count++;
				const l = layoutBatch(srcs, columns)!;
				const cell = srcs[0]!;
				const cols = Math.round(l.width / cell.w);
				const rows = Math.round(l.height / cell.h);
				const taken = new Set<string>();
				let fault: string | null = null;
				for (const op of l.ops) {
					const cx = op.dest.x / cell.w;
					const cy = op.dest.y / cell.h;
					if (
						!Number.isInteger(cx) ||
						!Number.isInteger(cy) ||
						cx >= cols ||
						cy >= rows
					)
						fault = `cell ${cx},${cy}`;
					else if (
						taken.has(`${cx},${cy}`) ||
						cy * cols + cx !==
							l.ops.indexOf(op)
					)
						fault = `cell ${cx},${cy} twice or out of order`;
					taken.add(`${cx},${cy}`);
					const s = op.source;
					if (
						s.x < 0 ||
						s.y < 0 ||
						s.x + s.width >
							op.src.w + 1e-9 ||
						s.y + s.height > op.src.h + 1e-9
					)
						fault = 'crop outside';
					if (
						!near(
							s.width / s.height,
							cell.w / cell.h,
						)
					)
						fault = 'crop aspect';
				}
				const grid = batchGrid(l);
				sweep.check(
					fault === null &&
						l.ops.length === n &&
						cols <= n &&
						(columns === undefined ||
							cols ===
								Math.min(
									columns,
									n,
								)) &&
						rows === Math.ceil(n / cols) &&
						grid.columns === cols &&
						grid.rows === rows,
					() =>
						`${fault} n=${n} columns=${columns}`,
				);
			}
		}
		sweep.settle(assert, count);
	});

	test('stitcher: a batch drop is a permutation; a swap trades two places and undoes itself, a place lands beside its target', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let n = 0; n <= 6; n++) {
			const ids = range(0, n - 1).map((i) => `t${i}`);
			const keys = [...ids, 'zz'];
			for (const key of keys)
				for (const target of keys)
					for (const d of [
						{ kind: 'swap', key: target },
						...SIDES.map((side) => ({
							kind: 'place',
							key: target,
							side,
						})),
					] as Drop[]) {
						count++;
						const out = batchDrop(
							ids,
							key,
							d,
						);
						const from = ids.indexOf(key);
						const to = ids.indexOf(target);
						let ok =
							[...out]
								.sort()
								.join() ===
							[...ids].sort().join();
						if (
							from < 0 ||
							to < 0 ||
							from === to
						)
							ok &&= out === ids;
						else if (d.kind === 'swap')
							ok &&=
								out[from] ===
									target &&
								out[to] ===
									key &&
								batchDrop(
									out,
									key,
									d,
								).join() ===
									ids.join();
						else {
							const after =
								d.side ===
									'right' ||
								d.side ===
									'bottom';
							ok &&=
								out
									.filter(
										(
											x,
										) =>
											x !==
											key,
									)
									.join() ===
									ids
										.filter(
											(
												x,
											) =>
												x !==
												key,
										)
										.join() &&
								out.indexOf(
									key,
								) ===
									out.indexOf(
										target,
									) +
										(after
											? 1
											: -1);
						}
						sweep.check(
							ok,
							() =>
								`${show(ids)} ${key} ${show(d)} -> ${show(out)}`,
						);
					}
		}
		sweep.settle(assert, count);
	});

	test('stitcher: splitter tile names in any order give back their grid in row-major order; a missing first tile or a doubled one gives none', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		const permutations = (xs: number[]): number[][] =>
			xs.length <= 1
				? [xs]
				: xs.flatMap((x, i) =>
						permutations([
							...xs.slice(0, i),
							...xs.slice(i + 1),
						]).map((p) => [x, ...p]),
					);
		for (let rows = 1; rows <= 6; rows++)
			for (let cols = 1; rows * cols <= 6; cols++) {
				const cells = range(0, rows * cols - 1);
				const name = (i: number) =>
					`pic-${Math.floor(i / cols) + 1}-${(i % cols) + 1}`;
				for (const perm of permutations(cells)) {
					count++;
					const names = perm.map(name);
					const grid = splitterGrid(names);
					const ok =
						!!grid &&
						grid.rows === rows &&
						grid.columns === cols &&
						grid.order.every(
							(index, i) =>
								names[index] ===
								name(i),
						) &&
						(names.length === 1 ||
							splitterGrid(
								names.filter(
									(x) =>
										x !==
										name(
											0,
										),
								),
							) === null) &&
						splitterGrid([
							...names,
							names[0]!,
						]) === null;
					sweep.check(
						ok,
						() =>
							`${rows}x${cols} ${show(names)} -> ${show(grid)}`,
					);
				}
			}
		sweep.settle(assert, count);
	});

	test('stitcher: an export never passes either cap, and leaves a size within the caps as it is', function (assert) {
		const sweep = new Sweep();
		const sides = [...range(1, 64), ...range(1000, 40000, 389)];
		for (const w of sides)
			for (const h of sides) {
				const s = exportSize(w, h);
				const within =
					Math.max(w, h) <= maxExportSide &&
					w * h <= maxExportPixels;
				sweep.check(
					s.width * s.height <= maxExportPixels &&
						Math.max(s.width, s.height) <=
							maxExportSide &&
						s.width >= 1 &&
						s.height >= 1 &&
						(!within ||
							(s.width === w &&
								s.height ===
									h)),
					() =>
						`${w}x${h} -> ${show(s)} = ${s.width * s.height} px`,
				);
			}
		sweep.settle(assert, sides.length ** 2);
	});

	test('stitcher: a drop on an edge band lies in that band, a swap in none', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const rect of [
			{ x: 0, y: 0, width: 100, height: 100 },
			{ x: 10, y: 5, width: 200, height: 60 },
			{ x: 0, y: 0, width: 20, height: 20 },
		])
			for (let x = rect.x; x < rect.x + rect.width; x += 0.5)
				for (
					let y = rect.y;
					y < rect.y + rect.height;
					y += 0.5
				) {
					count++;
					const d = drop(
						x,
						y,
						[{ key: 't', rect }],
						'',
					)!;
					const inBand = (
						side: (typeof SIDES)[number],
					) => {
						const z = zone(side, rect);
						return (
							x >= z.x &&
							x < z.x + z.width &&
							y >= z.y &&
							y < z.y + z.height
						);
					};
					const onInner =
						Math.abs(
							rect.x +
								rect.width -
								x -
								band(rect),
						) < 1e-9 ||
						Math.abs(
							rect.y +
								rect.height -
								y -
								band(rect),
						) < 1e-9;
					sweep.check(
						d.kind === 'place'
							? inBand(d.side)
							: onInner ||
									!SIDES.some(
										inBand,
									),
						() =>
							`(${x}, ${y}) in ${show(rect)} -> ${show(d)}`,
					);
				}
		sweep.settle(assert, count);
	});

	test('stitcher: the composite frame keeps the aspect and stays inside the area less gutters and dimension lines', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 5000 }),
				fc.integer({ min: 1, max: 5000 }),
				fc.integer({ min: 0, max: 2000 }),
				fc.integer({ min: 0, max: 2000 }),
				fc.boolean(),
				(w, h, aw, ah, gutters) => {
					const area = {
						x: 7,
						y: 3,
						width: aw,
						height: ah,
					};
					const f = compositeFrame(
						{ width: w, height: h },
						area,
						gutters,
					);
					if (f.width === 0) return true;
					const g = gutters ? 32 : 0;
					return (
						near(
							f.width / f.height,
							w / h,
						) &&
						f.x >= area.x + g + 38 - 1e-9 &&
						f.y >= area.y + g + 38 - 1e-9 &&
						f.x + f.width <=
							area.x +
								aw -
								g +
								1e-9 &&
						f.y + f.height <=
							area.y + ah - g + 1e-9
					);
				},
			),
			1000,
		);
	});

	test('stitcher: a match tile shows its crop over the whole tile, a matte tile sits inside it', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const s of stitchSrcs)
			for (let bw = 1; bw <= 40; bw++)
				for (let bh = 1; bh <= 40; bh++) {
					count++;
					const box = { width: bw, height: bh };
					const crop = {
						x: 0,
						y: 0,
						width: s.w,
						height: s.h,
					};
					const l = layoutTree(
						{
							kind: 'img',
							key: 'x',
							srcId: s.id,
							fit: 'match',
						},
						stitchById,
						s.id,
					)!;
					const match = {
						...l.ops[0]!,
						source: {
							...crop,
							...coverOf(s, bw / bh),
						},
					};
					const m = stitchImageFrame(match, box);
					const scale = m.width / s.w;
					const matte = stitchImageFrame(
						{ ...match, fit: 'matte' },
						box,
					);
					sweep.check(
						near(
							m.x +
								match.source.x *
									scale,
							0,
						) &&
							near(
								match.source
									.width *
									scale,
								bw,
							) &&
							near(
								match.source
									.height *
									scale,
								bh,
							) &&
							matte.x >= -1e-9 &&
							matte.y >= -1e-9 &&
							matte.x + matte.width <=
								bw + 1e-9 &&
							matte.y +
								matte.height <=
								bh + 1e-9,
						() => `${s.id} in ${bw}x${bh}`,
					);
				}
		sweep.settle(assert, count);
	});

	test('image to pdf: for every paper, orientation, fit, margin and bleed the area and a contained image stay on the page when the margin fits', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const sizeId of [...catalogueIds, 'match'])
			for (const orientation of orientations)
				for (const fit of fits)
					for (const marginMm of [0, 5, 30])
						for (const bleed of [
							false,
							true,
						])
							for (const [
								w,
								h,
							] of images) {
								const l =
									pdfLayout(
										w,
										h,
										{
											sizeId,
											orientation,
											fit,
											marginMm,
											bleed,
										},
									);
								const bleedPt =
									bleed
										? BLEED_MM *
											MM_TO_POINTS
										: 0;
								const marginPt =
									marginMm *
									MM_TO_POINTS;
								const inset =
									marginPt
										? bleedPt +
											marginPt
										: 0;
								if (
									2 *
										inset +
										1 >
									Math.min(
										l
											.page
											.width,
										l
											.page
											.height,
									)
								)
									continue;
								count++;
								const fault =
									pdfFault(
										l,
										fit,
										marginPt,
										bleedPt,
										sizeId ===
											'match',
									);
								sweep.check(
									fault ===
										null,
									() =>
										`${fault}: ${sizeId} ${orientation} ${fit} ${marginMm} mm bleed ${bleed} ${w}x${h}`,
								);
							}
		assert.ok(count > 9000, `${count} cases`);
		sweep.settle(assert, count);
	});

	test.todo(
		'image to pdf: the print area stays on the page for every paper and margin the controls allow (A10 with a 30 mm margin: area at 85 pt on a 74 pt page)',
		function (assert) {
			const l = pdfLayout(100, 100, {
				sizeId: 'a10',
				orientation: 'portrait',
				fit: 'contain',
				marginMm: 30,
				bleed: false,
			});
			assert.true(
				l.area.x + l.area.width <= l.page.width,
				show(l),
			);
		},
	);

	test('image to pdf: sorting by name is a permutation in collator order, descending the reverse of ascending up to ties', function (assert) {
		const collator = new Intl.Collator(undefined, {
			numeric: true,
			sensitivity: 'base',
		});
		holds(
			assert,
			fc.property(
				fc.array(
					fc.stringMatching(
						/^[a-cA-C0-9 ]{0,5}$/,
					),
					{ maxLength: 8 },
				),
				(names) => {
					const items = names.map((name, i) => ({
						name,
						i,
					}));
					const up = sortedByName(items, true);
					const down = sortedByName(items, false);
					const sorted = (
						xs: typeof items,
						sign: number,
					) =>
						xs.every(
							(x, j) =>
								j === 0 ||
								sign *
									collator.compare(
										xs[
											j -
												1
										]!
											.name,
										x.name,
									) <=
									0,
						);
					return (
						up
							.map((x) => x.i)
							.sort()
							.join() ===
							items
								.map((x) => x.i)
								.join() &&
						sorted(up, 1) &&
						sorted(down, -1) &&
						up
							.map((x) =>
								x.name.toLowerCase(),
							)
							.join('|') ===
							[...down]
								.reverse()
								.map((x) =>
									x.name.toLowerCase(),
								)
								.join('|')
					);
				},
			),
			500,
		);
	});

	test('line height: the shown line height and leading are monotone in the size and the ratio, and read back within 0.00005', function (assert) {
		const sweep = new Sweep();
		const multipliers = range(80, 300, 5).map((k) => k / 100);
		let count = 0;
		for (const m of multipliers) {
			let previous = -Infinity;
			for (
				let size = sizeRange.min;
				size <= sizeRange.max;
				size++
			) {
				count++;
				const [line, leading] = resultLines(size, m);
				const lh = parseDecimal(
					line!.value.replace('px', ''),
				)!;
				const ld = parseDecimal(
					leading!.value.replace('px', ''),
				)!;
				sweep.check(
					lh >= previous &&
						Math.abs(lh - size * m) <=
							5e-5 + 1e-12 * size &&
						Math.abs(
							ld - (size * m - size),
						) <=
							5e-5 + 1e-12 * size,
					() =>
						`size ${size} ratio ${m}: ${line!.value} after ${previous}`,
				);
				previous = lh;
			}
		}
		for (let size = sizeRange.min; size <= sizeRange.max; size++) {
			let previous = -Infinity;
			for (const m of multipliers) {
				count++;
				const lh = parseDecimal(
					resultLines(size, m)[0]!.value.replace(
						'px',
						'',
					),
				)!;
				sweep.check(
					lh >= previous,
					() => `ratio ${m} at ${size}`,
				);
				previous = lh;
			}
		}
		sweep.settle(assert, count);
	});

	test('line height: each preset ratio selects its preset, a typed size reads back clamped, a step lands on a whole pixel in range', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let i = 0; i < customIndex; i++) {
			count++;
			sweep.check(
				presetFor(activeMultiplier(i, 9)) ===
					(i === lhPresets.length - 1
						? customIndex
						: i),
				() => `preset ${i}`,
			);
		}
		for (let k = -100; k <= 25000; k++) {
			const size = k / 100;
			count++;
			const typed = parseSize(lhFormat(size));
			const clamped = Math.min(
				sizeRange.max,
				Math.max(sizeRange.min, size),
			);
			const up = steppedSize(size, 1);
			const down = steppedSize(size, -1);
			sweep.check(
				(size > 0
					? typed === clamped
					: typed === undefined) &&
					Number.isInteger(up) &&
					Number.isInteger(down) &&
					up >= sizeRange.min &&
					up <= sizeRange.max &&
					down >= sizeRange.min &&
					down <= sizeRange.max &&
					down <= up,
				() =>
					`size ${size}: typed ${typed} up ${up} down ${down}`,
			);
		}
		sweep.settle(assert, count);
	});

	test('typo units: every unit converts there and back, and physical units keep their ratios at every resolution', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const ppi of [72, 96, 150, 300, 600])
			for (const base of [10, 16, 20])
				for (let k = 0; k <= 400; k++) {
					const v = k / 8;
					for (const unit of UNIT_ORDER) {
						count++;
						const info = UNITS[unit];
						const px = info.toPx(
							v,
							base,
							ppi,
						);
						const back = info.fromPx(
							px,
							base,
							ppi,
						);
						const inches = physical[unit];
						const expected =
							inches !== undefined
								? v *
									inches *
									ppi
								: unit === 'px'
									? v
									: v *
										base;
						sweep.check(
							near(back, v, 1e-12) &&
								near(
									px,
									expected,
									1e-12,
								),
							() =>
								`${v} ${unit} at ${ppi} ppi base ${base}: ${px} px, back ${back}`,
						);
					}
				}
		sweep.settle(assert, count);
	});

	test('typo units: a value reads back from its text within half its last place', function (assert) {
		holds(
			assert,
			fc.property(
				fc.double({ min: -1e6, max: 1e6, noNaN: true }),
				(v) => {
					const text = formatValue(v);
					const m = Math.abs(v);
					if (m < 0.001) return text === '0';
					const places =
						m >= 1000
							? 2
							: m >= 100
								? 3
								: m >= 10
									? 4
									: m >= 1
										? 5
										: 6;
					return (
						Math.abs(
							parseDecimal(text)! - v,
						) <=
						0.5 * 10 ** -places + 1e-12 * m
					);
				},
			),
			2000,
		);
	});

	test('typo units: a nudge lands on the step grid, up strictly up, down strictly down or to 0, never below 0', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const unit of UNIT_ORDER)
			for (let k = 0; k <= 3000; k++) {
				const v = k / 100;
				const s = unitStep(unit);
				for (const d of [-1, 1] as const) {
					count++;
					const r = nudged(v, unit, d);
					const onGrid = near(
						r / s,
						Math.round(r / s),
						1e-9,
					);
					sweep.check(
						r >= 0 &&
							onGrid &&
							(d === 1
								? r > v &&
									r <=
										v +
											1.5 *
												s +
											1e-9
								: r === 0 ||
									(r <
										v &&
										r >=
											v -
												1.5 *
													s -
												1e-9)),
						() =>
							`${v} ${unit} ${d} -> ${r}`,
					);
				}
			}
		sweep.settle(assert, count);
	});

	test('typo units: niceStep is the least 1-2-5 step at least the minimum; its subdivisions are 4 for a 2 and 5 otherwise', function (assert) {
		const sweep = new Sweep();
		const ladder = range(-6, 8).flatMap((e) =>
			[1, 2, 5].map((m) => m * 10 ** e),
		);
		let count = 0;
		for (let k = 1; k <= 100000; k += 1) {
			const minimum = k / 1000;
			count++;
			const s = niceStep(minimum);
			const least = ladder.find(
				(v) => v >= minimum * (1 - 1e-9),
			)!;
			const mantissa = Math.round(
				s / 10 ** Math.floor(Math.log10(s)),
			);
			sweep.check(
				isNiceStep(s) &&
					near(s, least, 1e-12) &&
					subdivisions(s) ===
						(mantissa === 2 ? 4 : 5),
				() => `${minimum} -> ${s}, least ${least}`,
			);
		}
		sweep.settle(assert, count);
	});

	test('typo units: a gauge value of 1 px or more sits between 36 % and 90 % of the span', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let k = 100; k <= 100000; k++) {
			const px = k / 100;
			count++;
			const share = px / span(px);
			sweep.check(
				share >= 0.36 - 1e-12 && share <= 0.9 + 1e-12,
				() => `${px} px: ${share}`,
			);
		}
		sweep.settle(assert, count);
	});
});

const coverOf = (s: Src, aspect: number): Rect =>
	s.w / s.h > aspect
		? {
				x: (s.w - s.h * aspect) / 2,
				y: 0,
				width: s.h * aspect,
				height: s.h,
			}
		: {
				x: 0,
				y: (s.h - s.w / aspect) / 2,
				width: s.w,
				height: s.w / aspect,
			};

const wordStrings = (max: number) => {
	const out: string[][] = [];
	for (let n = 0; n <= max; n++)
		for (let bits = 0; bits < 2 ** n; bits++)
			out.push(
				range(0, n - 1).map((i) =>
					(bits >> i) & 1 ? ' ' : 'a',
				),
			);
	return out;
};

function wrapFault(
	glyphs: string[],
	perRow: number,
	rows: number[],
): string | null {
	if (rows.reduce((a, b) => a + b, 0) !== glyphs.length)
		return 'rows do not sum to the glyphs';
	if (rows.some((r) => r < 1 || r > perRow))
		return 'a row outside 1..perRow';
	const rowOf: number[] = [];
	rows.forEach((r, i) =>
		rowOf.push(...Array.from({ length: r }, () => i)),
	);
	for (let s = 0; s < glyphs.length; s++) {
		if (glyphs[s] === ' ' || (s > 0 && glyphs[s - 1] !== ' '))
			continue;
		let e = s;
		while (e < glyphs.length && glyphs[e] !== ' ') e++;
		if (e - s <= perRow && rowOf[s] !== rowOf[e - 1])
			return `word at ${s} split`;
	}
	let at = 0;
	for (const [i, r] of rows.entries()) {
		at += r;
		if (i === rows.length - 1 || r === perRow) continue;
		if (!(glyphs[at - 1] === ' ' && glyphs[at] !== ' '))
			return `row ${i} short at ${at}`;
	}
	return null;
}

const cssHex = (colour: string) =>
	colour === 'white'
		? '#ffffff'
		: colour === 'black'
			? '#000000'
			: `#${colour
					.match(/\d+/g)!
					.map((n) =>
						Number(n)
							.toString(16)
							.padStart(2, '0'),
					)
					.join('')}`;

const fractionGlyphs = ['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'];

const readEighths = (text: string) => {
	const glyph = fractionGlyphs.findIndex(
		(g, i) => i > 0 && text.endsWith(g),
	);
	const whole = glyph > 0 ? text.slice(0, -1) : text;
	return (whole === '' ? 0 : Number(whole)) + Math.max(glyph, 0) / 8;
};

module('Property | gaps geometry | layout tools', function () {
	test('large type: a wrap keeps every glyph, rows within the width, no word that fits a row split, a short row only before a word', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const glyphs of wordStrings(10))
			for (let perRow = 1; perRow <= 11; perRow++) {
				count++;
				const rows = wrap(glyphs, perRow);
				const fault = wrapFault(glyphs, perRow, rows);
				sweep.check(
					fault === null,
					() =>
						`${fault}: "${glyphs.join('')}" at ${perRow} -> ${show(rows)}`,
				);
			}
		sweep.settle(assert, count);
	});

	test('large type: frames are one a glyph, disjoint, centred rows, inside the width when a cell fits', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const glyphs of wordStrings(8))
			for (const width of range(1, 300, 7))
				for (const positions of [false, true]) {
					count++;
					const size = 28;
					const box = typeCell(
						size,
						0.6,
						positions,
					);
					const fs = typeFrames(
						glyphs,
						size,
						0.6,
						width,
						positions,
					);
					let fault: string | null =
						fs.length === glyphs.length
							? null
							: 'count';
					for (const [i, f] of fs.entries()) {
						if (
							box.width <= width &&
							(f.x < -1e-9 ||
								f.x + f.width >
									width +
										1e-9)
						)
							fault = `frame ${i} outside`;
						const next = fs[i + 1];
						if (
							next &&
							next.y === f.y &&
							next.x <
								f.x +
									f.width -
									1e-9
						)
							fault = `frames ${i} overlap`;
						if (
							next &&
							next.y !== f.y &&
							next.y < f.y + f.height
						)
							fault = `rows ${i} overlap`;
					}
					for (const y of new Set(
						fs.map((f) => f.y),
					)) {
						const row = fs.filter(
							(f) => f.y === y,
						);
						const left = row[0]!.x;
						const right =
							width -
							(row.at(-1)!.x +
								row.at(-1)!
									.width);
						if (!near(left, right))
							fault = `row at ${y} off centre`;
					}
					sweep.check(
						fault === null,
						() =>
							`${fault}: "${glyphs.join('')}" width ${width}`,
					);
				}
		sweep.settle(assert, count);
	});

	test('large type: the fitted size is 1 to 360, within the word cap, keeps the longest word on a row, and puts every row on screen when the cap did not cut it', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(fc.constantFrom('a', 'b', ' ', '7'), {
					minLength: 1,
					maxLength: 40,
				}),
				fc.double({ min: 0.4, max: 1.2, noNaN: true }),
				fc.integer({ min: 1, max: 2000 }),
				fc.integer({ min: 1, max: 1500 }),
				fc.boolean(),
				(glyphs, widest, width, height, positions) => {
					const size = typeFit(
						glyphs,
						widest,
						width,
						height,
						positions,
					);
					const cap = wordCap(
						glyphs,
						widest,
						width,
					);
					const longest = longestWord(glyphs);
					const fs = typeFrames(
						glyphs,
						size,
						widest,
						width,
						positions,
					);
					return (
						size >= 1 &&
						size <= typeSizes.max &&
						size <= cap &&
						(cap === Infinity ||
							Math.floor(
								width /
									typeCell(
										size,
										widest,
										false,
									).width,
							) >= longest) &&
						(size <= typeSizes.min ||
							size === cap ||
							fs.every(
								(f) =>
									f.y +
										f.height <=
									height,
							))
					);
				},
			),
			500,
		);
	});

	test.todo(
		'large type: the fitted size scrolls only when no step size at or above the least keeps words whole on screen ("  aa a  aaaaaa ", widest 0.762, 717 x 609: fit 140 reaches 720 px, size 116 fits)',
		function (assert) {
			const glyphs = Array.from('  aa a  aaaaaa ');
			const size = typeFit(glyphs, 0.762, 717, 609, false);
			const bottom = Math.max(
				...typeFrames(
					glyphs,
					size,
					0.762,
					717,
					false,
				).map((f) => f.y + f.height),
			);
			assert.true(
				bottom <= 609,
				`size ${size} reaches ${bottom}`,
			);
		},
	);

	test('large type: the marquee size is at least 1, no more than asked, and fits the band at three characters when the band allows 1', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const w of range(1, 400, 9))
			for (const h of range(1, 400, 9))
				for (const advance of [0.5, 0.6, 1])
					for (const size of [
						undefined,
						1,
						50,
						1000,
					]) {
						count++;
						const m = marqueeSize(
							{ width: w, height: h },
							advance,
							size,
						);
						const fitted = Math.floor(
							Math.min(
								h / 1.2,
								w /
									(3 *
										advance),
							),
						);
						sweep.check(
							m >= 1 &&
								Number.isInteger(
									m,
								) &&
								(size ===
									undefined ||
									m <=
										Math.max(
											1,
											size,
										)) &&
								(fitted < 1 ||
									(m *
										1.2 <=
										h &&
										3 *
											advance *
											m <=
											w)),
							() =>
								`${w}x${h} advance ${advance} size ${size} -> ${m}`,
						);
					}
		sweep.settle(assert, count);
	});

	test('large type: every fixed theme sets text at 4.5:1 and digits and symbols at 3:1 against its background', function (assert) {
		const sweep = new Sweep();
		const fixed = themes.filter((t) => !t.text.startsWith('var('));
		for (const t of fixed)
			for (const [key, least] of [
				['text', 4.5],
				['digit', 3],
				['special', 3],
			] as const) {
				const ratio = contrastRatio(
					cssHex(t[key]),
					cssHex(t.background),
				)!;
				sweep.check(
					ratio >= least,
					() => `${t.name} ${key} ${ratio}`,
				);
			}
		sweep.settle(assert, fixed.length * 3);
		assert.strictEqual(
			fixed.length,
			themes.length - 1,
			'only Default follows the app colours',
		);
	});

	test('paper sizes: the closest sizes are the nearest by corner distance either way up, in order, with the turn that is nearer', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const w of range(10, 1300, 30))
			for (const h of range(10, 1300, 30)) {
				count++;
				const found = closest(w, h);
				const distances = allPicks.map(({ size: s }) =>
					Math.min(
						Math.hypot(
							s.widthMM - w,
							s.heightMM - h,
						),
						Math.hypot(
							s.widthMM - h,
							s.heightMM - w,
						),
					),
				);
				const best = Math.min(...distances);
				let fault: string | null =
					found.length ===
					Math.min(5, allPicks.length)
						? null
						: 'count';
				let previous = -Infinity;
				for (const c of found) {
					const s = c.pick.size;
					const upright = Math.hypot(
						s.widthMM - w,
						s.heightMM - h,
					);
					const turned = Math.hypot(
						s.widthMM - h,
						s.heightMM - w,
					);
					const d = Math.hypot(c.dw, c.dh);
					const asUpright =
						c.dw === s.widthMM - w &&
						c.dh === s.heightMM - h;
					const asTurned =
						c.dw === s.widthMM - h &&
						c.dh === s.heightMM - w;
					if (!(asUpright || asTurned))
						fault =
							'dw, dh not a placement';
					if (
						!near(
							d,
							Math.min(
								upright,
								turned,
							),
							1e-12,
						)
					)
						fault = `${c.pick.key} not the nearer turn`;
					if (d < previous - 1e-9)
						fault = 'out of order';
					previous = d;
				}
				if (
					!near(
						previous === -Infinity
							? best
							: Math.hypot(
									found[0]!
										.dw,
									found[0]!
										.dh,
								),
						best,
						1e-12,
					)
				)
					fault = 'first is not the argmin';
				sweep.check(
					fault === null,
					() => `${fault} at ${w}x${h}`,
				);
			}
		sweep.settle(assert, count);
	});

	test('paper sizes: any query text parses without throwing, sizes finite and not negative', function (assert) {
		holds(
			assert,
			fc.property(
				fc.oneof(
					fc.string(),
					fc.stringMatching(
						/^[0-9.,]{0,6} ?[x×] ?[0-9.,]{0,6} ?(mm|in|"|″|@?[0-9]{0,4}dpi)?$/,
					),
				),
				(text) => {
					const q = parseQuery(text);
					return (
						q.kind === 'none' ||
						q.kind === 'name' ||
						(Number.isFinite(q.width) &&
							Number.isFinite(
								q.height,
							) &&
							q.width >= 0 &&
							q.height >= 0)
					);
				},
			),
			2000,
		);
	});

	test('paper sizes: a PDF page query parses back to the page in whole millimetres', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let pw = 0; pw <= 3000; pw++)
			for (const ph of [0, 1, 595, pw]) {
				count++;
				const q = parseQuery(pageQuery([pw, ph]));
				const mm = (p: number) =>
					Math.round((p / 72) * 25.4);
				sweep.check(
					q.kind === 'size' &&
						q.width === mm(pw) &&
						q.height === mm(ph) &&
						Math.abs(
							q.width -
								(pw / 72) *
									25.4,
						) <= 0.5,
					() => `${pw}x${ph} pt -> ${show(q)}`,
				);
			}
		sweep.settle(assert, count);
	});

	test('paper sizes: every eighth of an inch to 200 shows exactly and reads back; any length is within a sixteenth of what it shows', function (assert) {
		const sweep = new Sweep();
		for (let k = 0; k <= 1600; k++) {
			const e = eighths(k / 8);
			sweep.check(
				e.exact && readEighths(e.text) === k / 8,
				() => `${k}/8 -> ${e.text}`,
			);
		}
		for (let k = 0; k <= 20000; k++) {
			const inches = k / 100;
			const e = eighths(inches);
			const shown = readEighths(e.text);
			sweep.check(
				Math.abs(shown - inches) <= 1 / 16 + 1e-12 &&
					e.exact ===
						Math.abs(shown - inches) < 0.01,
				() => `${inches} -> ${e.text}`,
			);
		}
		sweep.settle(assert, 1601 + 20001);
	});

	test('paper sizes: sheets drawn together share one scale no larger than A4 fills, stay inside the area and stand apart as arranged', function (assert) {
		const sweep = new Sweep();
		const area = { x: 10, y: 20, width: 800, height: 600 };
		const sizes = allPicks.map((p) => ({
			width: p.size.widthMM,
			height: p.size.heightMM,
		}));
		const groups = [
			...sizes.map((s) => [s]),
			...sizes.flatMap((a, i) =>
				sizes
					.filter((_, j) => j % 3 === i % 3)
					.map((b) => [a, b]),
			),
			...sizes
				.slice(0, 20)
				.map((s, i) => [
					s,
					sizes[(i * 7) % sizes.length]!,
					sizes[(i * 11) % sizes.length]!,
				]),
		];
		for (const group of groups)
			for (const arrangement of arrangements) {
				const fs = paperFrames(
					group,
					arrangement,
					area,
				);
				const scale = fs[0]!.width / group[0]!.width;
				const apart =
					group.length === 2
						? arrangement
						: 'stacked';
				let fault: string | null = null;
				for (const [i, f] of fs.entries()) {
					if (
						!near(
							f.width /
								group[i]!.width,
							scale,
						) ||
						!near(
							f.height /
								group[i]!
									.height,
							scale,
						)
					)
						fault = 'scales differ';
					if (
						f.x < area.x - 1e-9 ||
						f.y < area.y - 1e-9 ||
						f.x + f.width >
							area.x +
								area.width +
								1e-9 ||
						f.y + f.height >
							area.y +
								area.height +
								1e-9
					)
						fault = `sheet ${i} outside`;
				}
				if (
					scale >
					Math.min(
						area.width / reference.width,
						area.height / reference.height,
					) +
						1e-12
				)
					fault = 'past A4';
				if (
					apart === 'sideBySide' &&
					!near(
						fs[1]!.x -
							(fs[0]!.x +
								fs[0]!.width),
						20,
					)
				)
					fault = 'side by side gap';
				if (
					apart === 'aboveBelow' &&
					!near(
						fs[1]!.y -
							(fs[0]!.y +
								fs[0]!.height),
						20,
					)
				)
					fault = 'above and below gap';
				if (
					apart !== 'aboveBelow' &&
					fs.some(
						(f) =>
							!near(
								f.y + f.height,
								fs[0]!.y +
									fs[0]!
										.height,
							),
					)
				)
					fault = 'not on one line';
				sweep.check(
					fault === null,
					() =>
						`${fault}: ${show(group)} ${arrangement}`,
				);
			}
		sweep.settle(assert, groups.length * 3);
	});

	test('paper sizes: the area ratio is symmetric and at least 1; every catalogue id is its own choice and back', function (assert) {
		const sweep = new Sweep();
		for (const a of allPicks)
			for (const b of allPicks) {
				const r = areaRatio(a.size, b.size);
				sweep.check(
					r >= 1 &&
						r === areaRatio(b.size, a.size),
					() => `${a.key} ${b.key}`,
				);
			}
		for (const p of allPicks) {
			const choice = choiceFor(p.size.id);
			sweep.check(
				choice?.kind === 'paper' &&
					choice.id === p.size.id &&
					choiceId(choice) === p.size.id,
				() => `${p.size.id} -> ${show(choice)}`,
			);
		}
		sweep.settle(assert, allPicks.length ** 2 + allPicks.length);
	});

	test.todo(
		'paper sizes: every imposition sheet id resolves to its own sheet (?zinePaper=12x18 is read as a 12 by 18 mm custom sheet, not 12 by 18 in)',
		function (assert) {
			for (const sheet of PAPER_SIZES) {
				const found = paperSizeFor(sheet.id);
				assert.true(
					!!found &&
						near(
							found.widthMm,
							sheet.widthMm,
						) &&
						near(
							found.heightMm,
							sheet.heightMm,
						),
					`${sheet.id}: ${found?.widthMm} x ${found?.heightMm}`,
				);
			}
		},
	);

	test('matte: the photo fits inside the padding, centred, touching a padded side, in its own aspect; the backdrop covers the box', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let iw = 1; iw <= 12; iw++)
			for (let ih = 1; ih <= 12; ih++)
				for (let bw = 1; bw <= 12; bw++)
					for (let bh = 1; bh <= 12; bh++)
						for (const padding of [
							0, 1, 2,
						]) {
							count++;
							const image = {
								width: iw,
								height: ih,
							};
							const box = {
								width: bw,
								height: bh,
							};
							const f = matteFit(
								image,
								box,
								padding,
							);
							const c = matteCover(
								image,
								box,
								1,
							);
							const roomW =
								bw -
								2 * padding;
							const roomH =
								bh -
								2 * padding;
							const fits =
								roomW <= 0 ||
								roomH <= 0
									? f.width ===
											0 &&
										f.height ===
											0
									: f.x >=
											padding -
												1e-9 &&
										f.y >=
											padding -
												1e-9 &&
										f.x +
											f.width <=
											bw -
												padding +
												1e-9 &&
										f.y +
											f.height <=
											bh -
												padding +
												1e-9 &&
										(near(
											f.width,
											roomW,
										) ||
											near(
												f.height,
												roomH,
											)) &&
										near(
											f.width *
												ih,
											f.height *
												iw,
										);
							sweep.check(
								fits &&
									near(
										f.x *
											2 +
											f.width,
										bw,
									) &&
									c.x <=
										1e-9 &&
									c.y <=
										1e-9 &&
									c.x +
										c.width >=
										bw -
											1e-9 &&
									c.y +
										c.height >=
										bh -
											1e-9,
								() =>
									`${iw}x${ih} in ${bw}x${bh} pad ${padding}: ${show(f)} ${show(c)}`,
							);
						}
		sweep.settle(assert, count);
	});

	test('matte: the widest width of every ratio up to 32 keeps the long side within 8192 and is at least the least width', function (assert) {
		const sweep = new Sweep();
		for (let rw = 1; rw <= maxRatio; rw++)
			for (let rh = 1; rh <= maxRatio; rh++) {
				const limit = widthLimit(rw, rh);
				sweep.check(
					limit >= minWidth &&
						Math.max(
							limit,
							heightOf(limit, rw, rh),
						) <= longestSide,
					() => `${rw}:${rh} limit ${limit}`,
				);
			}
		sweep.settle(assert, maxRatio ** 2);
	});

	test.todo(
		'matte: the width limit is the widest width whose long side stays within 8192 (3:7: limit 3510, but 3511 x 8192 also fits)',
		function (assert) {
			const limit = widthLimit(3, 7);
			assert.true(
				heightOf(limit + 1, 3, 7) > longestSide,
				`${limit + 1} x ${heightOf(limit + 1, 3, 7)}`,
			);
		},
	);

	test('matte: the gradient line runs through the centre and its ends project onto the farthest corners, as CSS lays it', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let angle = 0; angle < 360; angle += 5)
			for (let w = 1; w <= 12; w++)
				for (let h = 1; h <= 12; h++) {
					count++;
					const g = gradientLine(
						{ width: w, height: h },
						angle,
					);
					const length = Math.hypot(
						g.x1 - g.x0,
						g.y1 - g.y0,
					);
					const along = (x: number, y: number) =>
						length === 0
							? 0
							: ((x - g.x0) *
									(g.x1 -
										g.x0) +
									(y -
										g.y0) *
										(g.y1 -
											g.y0)) /
								length;
					const ts = [
						[0, 0],
						[w, 0],
						[0, h],
						[w, h],
					].map(([x, y]) => along(x!, y!));
					sweep.check(
						near(
							(g.x0 + g.x1) / 2,
							w / 2,
						) &&
							near(
								(g.y0 + g.y1) /
									2,
								h / 2,
							) &&
							Math.abs(
								Math.min(...ts),
							) < 1e-9 &&
							Math.abs(
								Math.max(
									...ts,
								) - length,
							) < 1e-9,
						() =>
							`${angle} deg on ${w}x${h}: ${show(g)}`,
					);
				}
		sweep.settle(assert, count);
	});

	test('matte: a shift keeps every channel a byte and undoes itself when nothing clips', function (assert) {
		const sweep = new Sweep();
		for (let v = 0; v <= 255; v++)
			for (let amount = -300; amount <= 300; amount++) {
				const [r] = shifted([v, v, v], amount);
				const clipped =
					v + amount < 0 || v + amount > 255;
				sweep.check(
					r >= 0 &&
						r <= 255 &&
						(clipped ||
							shifted(
								[r, r, r],
								-amount,
							)[0] === v),
					() => `${v} by ${amount}`,
				);
			}
		sweep.settle(assert, 256 * 601);
	});

	test('image masker: the default view covers the square for every image shape, a zoom under 1 never does; the export side stays in 16..8192', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let w = 1; w <= 60; w++)
			for (let h = 1; h <= 60; h++)
				for (const length of [
					100, 256, 333, 1000, 1024,
				]) {
					count++;
					const pixels = { width: w, height: h };
					const full = maskFrame(pixels, length, {
						zoom: 1,
						x: 0,
						y: 0,
					});
					const zoomed = maskFrame(
						pixels,
						length,
						{ zoom: 2, x: 0.25, y: -0.25 },
					);
					const small = maskFrame(
						pixels,
						length,
						{ zoom: 0.99, x: 0, y: 0 },
					);
					const s = maskSide(
						pixels,
						clampZoom(w / 7),
						[0.5, 1, 2, 3][w % 4]!,
					);
					sweep.check(
						covers(full, length) &&
							covers(
								zoomed,
								length,
							) &&
							!covers(
								small,
								length,
							) &&
							Number.isInteger(s) &&
							s >= 16 &&
							s <= 8192,
						() =>
							`${w}x${h} in ${length}: ${show(full)}`,
					);
				}
		sweep.settle(assert, count);
	});

	test('image masker: moving a shape to another family keeps its variant and moving back returns it', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const family of families)
			for (const shape of family.shapes)
				for (
					let index = 0;
					index < families.length;
					index++
				) {
					count++;
					const moved = inFamily(shape, index);
					sweep.check(
						familyIndex(moved) === index &&
							variantOf(moved) ===
								variantOf(
									shape,
								) &&
							inFamily(
								moved,
								familyIndex(
									shape,
								),
							) === shape,
						() =>
							`${shape.id} to family ${index} -> ${moved.id}`,
					);
				}
		sweep.settle(assert, count);
	});

	test('image clipper: the kept rect is the bounding box of the pixels with alpha, null for none, and the margins add up', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const [w, h] of [
			[4, 4],
			[3, 5],
			[5, 3],
			[1, 7],
		] as const)
			for (let mask = 0; mask < 2 ** (w * h); mask++) {
				count++;
				const data = new Uint8ClampedArray(w * h * 4);
				let box: {
					l: number;
					t: number;
					r: number;
					b: number;
				} | null = null;
				for (let i = 0; i < w * h; i++) {
					if (!((mask >> i) & 1)) continue;
					data[i * 4 + 3] = 1 + (i % 255);
					const x = i % w;
					const y = Math.floor(i / w);
					box = box
						? {
								l: Math.min(
									box.l,
									x,
								),
								t: Math.min(
									box.t,
									y,
								),
								r: Math.max(
									box.r,
									x,
								),
								b: Math.max(
									box.b,
									y,
								),
							}
						: { l: x, t: y, r: x, b: y };
				}
				const kept = keptRect(data, w, h);
				const m =
					kept &&
					margins(kept, { width: w, height: h });
				sweep.check(
					box === null
						? kept === null
						: !!kept &&
								!!m &&
								kept.x ===
									box.l &&
								kept.y ===
									box.t &&
								kept.width ===
									box.r -
										box.l +
										1 &&
								kept.height ===
									box.b -
										box.t +
										1 &&
								m.left +
									kept.width +
									m.right ===
									w &&
								m.top +
									kept.height +
									m.bottom ===
									h &&
								m.savedPercent >=
									0 &&
								m.savedPercent <=
									100 &&
								untrimmed(m) ===
									(kept.width ===
										w &&
										kept.height ===
											h),
					() =>
						`${w}x${h} mask ${mask}: ${show(kept)}`,
				);
			}
		sweep.settle(assert, count);
	});

	test('favicon: a clamped square is whole, inside the image, at least the least side and no bigger than the short side, and clamps to itself', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let w = 1; w <= 24; w++)
			for (let h = 1; h <= 24; h++)
				for (const x of [-5, -0.4, 0, 3.5, 20, 50])
					for (const y of [-5, 0, 7])
						for (const side of [
							-1, 0, 5, 16.5, 30, 100,
						]) {
							count++;
							const s = favClamp(
								{ x, y, side },
								w,
								h,
							);
							const full = Math.min(
								w,
								h,
							);
							sweep.check(
								Number.isInteger(
									s.x,
								) &&
									Number.isInteger(
										s.y,
									) &&
									Number.isInteger(
										s.side,
									) &&
									s.x >=
										0 &&
									s.y >=
										0 &&
									s.x +
										s.side <=
										w &&
									s.y +
										s.side <=
										h &&
									s.side >=
										Math.min(
											minimumSide(
												w,
												h,
											),
											full,
										) &&
									s.side <=
										full &&
									show(
										favClamp(
											s,
											w,
											h,
										),
									) ===
										show(
											s,
										),
								() =>
									`${show({ x, y, side })} in ${w}x${h} -> ${show(s)}`,
							);
						}
		for (let w = 1; w <= 60; w++)
			for (let h = 1; h <= 60; h++) {
				count++;
				const c = favCentred(w, h);
				sweep.check(
					c.side === Math.min(w, h) &&
						Math.abs(
							c.x -
								(w -
									c.x -
									c.side),
						) <= 1 &&
						Math.abs(
							c.y -
								(h -
									c.y -
									c.side),
						) <= 1,
					() =>
						`centred in ${w}x${h} -> ${show(c)}`,
				);
			}
		sweep.settle(assert, count);
	});

	test('favicon: every size the snippet links is rendered under its file name, and every ICO size is rendered', function (assert) {
		const links = [
			...snippet.matchAll(
				/sizes="(\d+)x\1" href="\/([^"]+)"/g,
			),
		];
		assert.ok(links.length > 0);
		for (const [, size, href] of links) {
			assert.true(favSizes.includes(Number(size)), href);
			assert.strictEqual(href, favFile(Number(size)));
		}
		for (const size of icoSizes) {
			assert.true(favSizes.includes(size), `ico ${size}`);
			assert.strictEqual(role(size), 'ICO');
		}
	});

	test('watermark: a mark that fits sits inside the padded image at every anchor and random spot, mirrored across the centre', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		const mirror: Record<string, string> = {
			l: 'r',
			c: 'c',
			r: 'l',
			t: 'b',
			m: 'm',
			b: 't',
		};
		for (let bw = 1; bw <= 10; bw++)
			for (let bh = 1; bh <= 10; bh++)
				for (let mw = 1; mw <= bw; mw++)
					for (let mh = 1; mh <= bh; mh++)
						for (const padding of [
							0, 10, 25,
						])
							for (const position of [
								...zones,
								'random' as const,
							])
								for (const random of position ===
								'random'
									? [
											{
												x: 0,
												y: 1,
											},
											{
												x: 0.5,
												y: 0.5,
											},
											{
												x: 1,
												y: 0,
											},
										]
									: [
											{
												x: 0,
												y: 0,
											},
										]) {
									const base =
										{
											width: bw,
											height: bh,
										};
									const padX =
										(bw *
											padding) /
										100;
									const padY =
										(bh *
											padding) /
										100;
									if (
										mw +
											2 *
												padX >
											bw ||
										mh +
											2 *
												padY >
											bh
									)
										continue;
									count++;
									const r =
										place(
											base,
											{
												width: mw,
												height: mh,
											},
											position,
											padding,
											random,
										);
									let ok =
										r.x >=
											padX -
												1e-9 &&
										r.y >=
											padY -
												1e-9 &&
										r.x +
											mw <=
											bw -
												padX +
												1e-9 &&
										r.y +
											mh <=
											bh -
												padY +
												1e-9;
									if (
										position !==
										'random'
									) {
										const across =
											place(
												base,
												{
													width: mw,
													height: mh,
												},
												`${position[0]}${mirror[position[1]!]}` as typeof position,
												padding,
												random,
											);
										const down =
											place(
												base,
												{
													width: mw,
													height: mh,
												},
												`${mirror[position[0]!]}${position[1]}` as typeof position,
												padding,
												random,
											);
										ok &&=
											near(
												r.x +
													across.x +
													mw,
												bw,
											) &&
											near(
												r.y +
													down.y +
													mh,
												bh,
											);
									}
									sweep.check(
										ok,
										() =>
											`${mw}x${mh} on ${bw}x${bh} pad ${padding} ${position}: ${show(r)}`,
									);
								}
		assert.strictEqual(unitOf({ width: 1, height: 1 }), 1);
		assert.strictEqual(unitOf({ width: 6144, height: 10 }), 2);
		sweep.settle(assert, count);
	});

	test('placeholder: escaped text unescapes to itself and holds no markup character; the svg label is the escaped label', function (assert) {
		const unescape = (s: string) =>
			s.replace(
				/&(amp|lt|gt|quot|apos);/g,
				(_, e: string) =>
					({
						amp: '&',
						lt: '<',
						gt: '>',
						quot: '"',
						apos: "'",
					})[e]!,
			);
		holds(
			assert,
			fc.property(fc.string({ unit: 'binary' }), (text) => {
				const e = escapeXml(text);
				const svg = placeholderSvg({
					width: 10,
					height: 20,
					background: '#000000',
					foreground: '#ffffff',
					text,
				});
				return (
					unescape(e) === text &&
					!/[<>"']/.test(e) &&
					!/&(?!(amp|lt|gt|quot|apos);)/.test(
						e,
					) &&
					svg.includes(
						`>${e || '10 × 20'}</text>`,
					)
				);
			}),
			1000,
		);
	});

	test('placeholder: the aspect is the ratio in lowest terms up to 64, else width over height to two places', function (assert) {
		const sweep = new Sweep();
		const gcd = (a: number, b: number): number =>
			b === 0 ? a : gcd(b, a % b);
		for (let w = 1; w <= 200; w++)
			for (let h = 1; h <= 200; h++) {
				const a = placeholderAspect(w, h);
				const terms = /^(\d+):(\d+)$/.exec(a);
				const ok = terms
					? Number(terms[1]) * h ===
							Number(terms[2]) * w &&
						gcd(
							Number(terms[1]),
							Number(terms[2]),
						) === 1 &&
						Math.max(
							Number(terms[1]),
							Number(terms[2]),
						) <= 64
					: a === `${(w / h).toFixed(2)}:1` &&
						Math.max(w, h) / gcd(w, h) > 64;
				sweep.check(ok, () => `${w}x${h} -> ${a}`);
			}
		sweep.settle(assert, 40000);
	});

	test('placeholder: the base64 of any well-formed text decodes back to it', function (assert) {
		holds(
			assert,
			fc.property(fc.string({ unit: 'grapheme' }), (text) => {
				const bytes = Uint8Array.from(
					atob(base64Utf8(text)),
					(c) => c.charCodeAt(0),
				);
				return new TextDecoder().decode(bytes) === text;
			}),
			1000,
		);
	});

	test('scroll: slices place every image column once, in order, inside their tiles, with the fill split evenly and no spare slide', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let width = 1; width <= 120; width++)
			for (let height = 1; height <= 40; height++)
				for (const ratio of [
					4 / 5,
					1,
					1 / 32,
					32,
					16 / 9,
				]) {
					count++;
					const g = scrollGeometry(
						width,
						height,
						ratio,
					)!;
					const ss = slices(g);
					let next = 0;
					let fault: string | null =
						ss.length === g.slideCount
							? null
							: 'count';
					for (const [i, s] of ss.entries()) {
						if (s.sourceWidth === 0)
							continue;
						if (s.sourceX !== next)
							fault = `slice ${i} starts at ${s.sourceX}, not ${next}`;
						if (
							s.drawX < 0 ||
							s.drawX +
								s.sourceWidth >
								g.tileWidth
						)
							fault = `slice ${i} outside its tile`;
						if (
							i * g.tileWidth +
								s.drawX -
								g.imageStart !==
							s.sourceX
						)
							fault = `slice ${i} misplaced`;
						next =
							s.sourceX +
							s.sourceWidth;
					}
					const fill =
						g.tileWidth * g.slideCount -
						width;
					sweep.check(
						fault === null &&
							next === width &&
							(g.slideCount - 1) *
								g.tileWidth <
								width &&
							Math.abs(
								g.imageStart -
									(fill -
										g.imageStart),
							) <= 1 &&
							g.needsFill ===
								fill > 0,
						() =>
							`${fault} ${width}x${height} at ${ratio}`,
					);
				}
		sweep.settle(assert, count);
	});
});

type Pairs = [number, number][];

function bytesOf(size: number, write: (view: DataView) => void) {
	const out = new Uint8Array(size);
	write(new DataView(out.buffer));
	return out;
}

// sorted tags, 4-byte aligned
function sfnt(tables: Record<string, Uint8Array>): ArrayBuffer {
	const tags = Object.keys(tables).sort();
	const pad = (n: number) => (n + 3) & ~3;
	let at = 12 + 16 * tags.length;
	const placed = tags.map((tag) => {
		const offset = at;
		at += pad(tables[tag]!.length);
		return { tag, offset, data: tables[tag]! };
	});
	const out = new Uint8Array(at);
	const view = new DataView(out.buffer);
	view.setUint32(0, 0x10000);
	view.setUint16(4, tags.length);
	placed.forEach(({ tag, offset, data }, i) => {
		const record = 12 + i * 16;
		for (let c = 0; c < 4; c++)
			view.setUint8(record + c, tag.charCodeAt(c));
		view.setUint32(record + 8, offset);
		view.setUint32(record + 12, data.length);
		out.set(data, offset);
	});
	return out.buffer;
}

const headTable = () => bytesOf(54, (v) => v.setUint16(18, 1000));
const hheaTable = () =>
	bytesOf(36, (v) => {
		v.setInt16(4, 800);
		v.setInt16(6, -200);
	});

function cmapTable(encoding: number, subtable: Uint8Array) {
	const out = new Uint8Array(12 + subtable.length);
	const view = new DataView(out.buffer);
	view.setUint16(2, 1);
	view.setUint16(4, 3);
	view.setUint16(6, encoding);
	view.setUint32(8, 12);
	out.set(subtable, 12);
	return out;
}

function format12(pairs: Pairs) {
	const groups: [number, number, number][] = [];
	for (const [code, glyph] of pairs) {
		const last = groups.at(-1);
		if (
			last &&
			code === last[1] + 1 &&
			glyph === last[2] + code - last[0]
		)
			last[1] = code;
		else groups.push([code, code, glyph]);
	}
	return bytesOf(16 + groups.length * 12, (v) => {
		v.setUint16(0, 12);
		v.setUint32(4, 16 + groups.length * 12);
		v.setUint32(12, groups.length);
		groups.forEach(([first, last, glyph], i) => {
			v.setUint32(16 + i * 12, first);
			v.setUint32(20 + i * 12, last);
			v.setUint32(24 + i * 12, glyph);
		});
	});
}

function format4(pairs: Pairs, bridge = 0) {
	const segments: {
		start: number;
		end: number;
		glyphs: Map<number, number>;
	}[] = [];
	for (const [code, glyph] of pairs) {
		const last = segments.at(-1);
		if (last && code - last.end - 1 <= bridge) {
			last.end = code;
			last.glyphs.set(code, glyph);
		} else
			segments.push({
				start: code,
				end: code,
				glyphs: new Map([[code, glyph]]),
			});
	}
	const count = segments.length + 1;
	const array: number[] = [];
	const rows = segments.map(({ start, end, glyphs }) => {
		const delta = glyphs.get(start)! - start;
		const runs = range(start, end).every(
			(c) => glyphs.get(c) === c + delta,
		);
		if (runs)
			return { start, end, delta: delta & 0xffff, index: -1 };
		const index = array.length;
		for (let c = start; c <= end; c++)
			array.push(glyphs.get(c) ?? 0);
		return { start, end, delta: 0, index };
	});
	rows.push({ start: 0xffff, end: 0xffff, delta: 1, index: -1 });
	const size = 16 + count * 8 + array.length * 2;
	return bytesOf(size, (v) => {
		v.setUint16(0, 4);
		v.setUint16(2, size);
		v.setUint16(6, count * 2);
		const ends = 14;
		const starts = ends + count * 2 + 2;
		const deltas = starts + count * 2;
		const offsets = deltas + count * 2;
		const glyphArray = offsets + count * 2;
		rows.forEach((row, i) => {
			v.setUint16(ends + i * 2, row.end);
			v.setUint16(starts + i * 2, row.start);
			v.setUint16(deltas + i * 2, row.delta);
			v.setUint16(
				offsets + i * 2,
				row.index < 0
					? 0
					: glyphArray +
							row.index * 2 -
							(offsets + i * 2),
			);
		});
		array.forEach((g, i) => v.setUint16(glyphArray + i * 2, g));
	});
}

const fontOf = (pairs: Pairs, kind: 4 | 12, bridge = 0) =>
	sfnt({
		head: headTable(),
		hhea: hheaTable(),
		maxp: bytesOf(6, (v) => v.setUint16(4, 500)),
		cmap: cmapTable(
			kind === 4 ? 1 : 10,
			kind === 4 ? format4(pairs, bridge) : format12(pairs),
		),
	});

const pairsArb = (max: number) =>
	fc
		.array(
			fc.tuple(
				fc.integer({ min: 0, max }),
				fc.integer({ min: 1, max: 12 }),
				fc.integer({ min: 1, max: 900 }),
				fc.boolean(),
			),
			{ maxLength: 12 },
		)
		.map((runs) => {
			const map = new Map<number, number>();
			for (const [start, length, glyph, onward] of runs)
				for (
					let i = 0;
					i < length && start + i <= max;
					i++
				)
					map.set(
						start + i,
						onward
							? glyph + i
							: 1 +
									((glyph *
										7 +
										i *
											13) %
										900),
					);
			return [...map].sort((a, b) => a[0] - b[0]);
		});

const totalOrRange = (run: () => unknown) => {
	try {
		run();
		return true;
	} catch (e) {
		return e instanceof RangeError;
	}
};

const rangeLists = (top: number, most: number) => {
	const one: Range[] = [];
	for (let a = 0; a <= top; a++)
		for (let b = a; b <= top; b++) one.push([a, b]);
	let lists: Range[][] = [[]];
	const all: Range[][] = [[]];
	for (let k = 1; k <= most; k++) {
		lists = lists.flatMap((l) => one.map((r) => [...l, r]));
		all.push(...lists);
	}
	return all;
};

const union = (ranges: Range[]) => {
	const set = new Set<number>();
	for (const [a, b] of ranges) for (let c = a; c <= b; c++) set.add(c);
	return set;
};

module('Property | gaps geometry | fonts and glyphs', function () {
	test('font subsetter: merged ranges are sorted, apart by a gap, and cover exactly the input', function (assert) {
		const sweep = new Sweep();
		const lists = rangeLists(5, 3);
		for (const list of lists) {
			const merged = mergeRanges(list);
			const ok =
				merged.every(
					([a, b], i) =>
						a <= b &&
						(i === 0 ||
							a >
								merged[
									i - 1
								]![1] +
									1),
				) &&
				[...union(merged)].sort().join() ===
					[...union(list)].sort().join();
			sweep.check(
				ok,
				() => `${show(list)} -> ${show(merged)}`,
			);
		}
		sweep.settle(assert, lists.length);
	});

	test('font subsetter: kept codes are exactly the selected code points the cmap maps to a glyph, ascending', function (assert) {
		const sweep = new Sweep();
		const lists = rangeLists(4, 2);
		let count = 0;
		for (const list of lists)
			for (let m = 0; m < 3 ** 5; m++) {
				count++;
				const cmap = new Map<number, number>();
				for (
					let c = 0, k = m;
					c < 5;
					c++, k = Math.floor(k / 3)
				)
					if (k % 3)
						cmap.set(
							c,
							k % 3 === 1 ? 0 : c + 1,
						);
				const selected = union(list);
				const expected = range(0, 4).filter(
					(c) => selected.has(c) && !!cmap.get(c),
				);
				const kept = keptCodes(list, cmap);
				sweep.check(
					kept.join() === expected.join(),
					() =>
						`${show(list)} map ${show([...cmap])} -> ${show(kept)}`,
				);
			}
		sweep.settle(assert, count);
	});

	test('font subsetter: a unicode-range prints and parses back to the merged ranges, nothing invalid', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(
					fc
						.tuple(
							fc.integer({
								min: 0,
								max: LAST_CODE,
							}),
							fc.integer({
								min: 0,
								max: 300,
							}),
						)
						.map(([a, n]): Range => [
							a,
							Math.min(
								LAST_CODE,
								a + n,
							),
						]),
					{ maxLength: 10 },
				),
				(ranges) => {
					const parsed = parseRanges(
						unicodeRange(ranges),
					);
					return (
						parsed.invalid.length === 0 &&
						show(parsed.ranges) ===
							show(
								mergeRanges(
									ranges,
								),
							)
					);
				},
			),
			1000,
		);
	});

	test('font subsetter: any text parses into valid ranges or invalid tokens, one or the other a token; a wildcard is its whole block', function (assert) {
		holds(
			assert,
			fc.property(
				fc.oneof(
					fc.string(),
					fc.stringMatching(
						/^((U\+)?[0-9A-Fa-f?]{0,7}(-(U\+)?[0-9A-F]{0,7})?[ ,]{1,2}){0,4}$/,
					),
				),
				(text) => {
					const { ranges, invalid } =
						parseRanges(text);
					const tokens = text
						.split(/[\s,]+/)
						.filter(Boolean);
					return (
						ranges.length +
							invalid.length ===
							tokens.length &&
						ranges.every(
							([a, b]) =>
								Number.isInteger(
									a,
								) &&
								a >= 0 &&
								a <= b &&
								b <= LAST_CODE,
						)
					);
				},
			),
			2000,
		);
		holds(
			assert,
			fc.property(
				fc.integer({ min: 0, max: 0x10ff }),
				fc.integer({ min: 1, max: 2 }),
				(prefix, wild) => {
					const token = `U+${prefix.toString(16)}${'?'.repeat(wild)}`;
					const start = prefix * 16 ** wild;
					const end = start + 16 ** wild - 1;
					const { ranges } = parseRanges(token);
					return token.length - 2 > 6 ||
						end > LAST_CODE
						? ranges.length === 0
						: show(ranges) ===
								show([
									[
										start,
										end,
									],
								]);
				},
			),
			1000,
		);
	});

	test('font subsetter: the selection of a text is exactly its code points less the controls', function (assert) {
		holds(
			assert,
			fc.property(fc.string({ unit: 'binary' }), (text) => {
				const wanted = [...text]
					.filter((ch) => !/\p{Cc}/u.test(ch))
					.map((ch) => ch.codePointAt(0)!);
				return (
					[...union(selectedRanges(text, [], []))]
						.sort((a, b) => a - b)
						.join() ===
						[...new Set(wanted)]
							.sort((a, b) => a - b)
							.join() &&
					textCodes(text).join() === wanted.join()
				);
			}),
			1000,
		);
	});

	test('fonts: a cmap in format 4 or 12 reads back as its map; the explorer covers exactly those code points; a selection keeps the mapped ones', function (assert) {
		holds(
			assert,
			fc.property(
				pairsArb(0xfffe),
				fc.constantFrom<4 | 12>(4, 12),
				fc.array(
					fc.tuple(
						fc.integer({
							min: 0,
							max: 0xffff,
						}),
						fc.integer({
							min: 0,
							max: 2000,
						}),
					),
					{ maxLength: 4 },
				),
				(pairs, kind, picks) => {
					const font = fontOf(pairs, kind);
					const map = glyphMap(font);
					const facts = readFont(font)!;
					const selection = picks.map(
						([a, n]): Range => [a, a + n],
					);
					const selected = union(selection);
					const mapped = new Set(
						pairs.map(([c]) => c),
					);
					const probe = [
						...mapped,
						...pairs.map(([c]) => c + 1),
						...pairs.map(([c]) => c - 1),
						0,
						0xfffe,
					];
					return (
						show(
							[...map].sort(
								(a, b) =>
									a[0] -
									b[0],
							),
						) === show(pairs) &&
						probe.every(
							(c) =>
								facts.covers(
									c,
								) ===
								mapped.has(c),
						) &&
						keptCodes(
							selection,
							map,
						).join() ===
							pairs
								.map(([c]) => c)
								.filter((c) =>
									selected.has(
										c,
									),
								)
								.join() &&
						coveredCodes(
							facts.ranges,
						).join() ===
							pairs
								.map(([c]) => c)
								.filter(
									isVisible,
								)
								.join() &&
						facts.unitsPerEm === 1000 &&
						facts.ascent === 800 &&
						facts.descent === 200 &&
						facts.glyphCount === 500
					);
				},
			),
			300,
		);
		holds(
			assert,
			fc.property(pairsArb(LAST_CODE), (pairs) => {
				const font = fontOf(pairs, 12);
				const facts = readFont(font)!;
				return (
					show(
						[...glyphMap(font)].sort(
							(a, b) => a[0] - b[0],
						),
					) === show(pairs) &&
					pairs.every(([c]) => facts.covers(c))
				);
			}),
			300,
		);
	});

	test.todo(
		'fonts: the explorer covers only code points the cmap maps to a glyph (format 4 segment A..C with B mapped to glyph 0: covers(B) is true)',
		function (assert) {
			const font = fontOf(
				[
					[0x41, 5],
					[0x43, 9],
				],
				4,
				1,
			);
			assert.deepEqual(
				[...glyphMap(font).keys()],
				[0x41, 0x43],
				'the subsetter reads the map',
			);
			assert.false(
				readFont(font)!.covers(0x42),
				'the explorer covers B',
			);
		},
	);

	test('fonts: the readers return or throw a RangeError on any bytes and on any damaged font, never another error', function (assert) {
		const base = fontOf(
			[
				[0x20, 3],
				[0x41, 4],
				[0x42, 5],
				[0x3a9, 9],
			],
			4,
		);
		holds(
			assert,
			fc.property(
				fc.oneof(
					fc
						.uint8Array({ maxLength: 200 })
						.map((b) => b.buffer),
					fc
						.array(
							fc.tuple(
								fc.nat(),
								fc.integer({
									min: 0,
									max: 255,
								}),
							),
							{
								minLength: 1,
								maxLength: 4,
							},
						)
						.map((edits) => {
							const copy =
								new Uint8Array(
									base.slice(
										0,
									),
								);
							for (const [
								at,
								value,
							] of edits)
								copy[
									at %
										copy.length
								] = value;
							return copy.buffer;
						}),
					fc
						.nat()
						.map((n) =>
							base.slice(
								0,
								n %
									base.byteLength,
							),
						),
				),
				(buffer) =>
					totalOrRange(() => readFont(buffer)) &&
					totalOrRange(() => glyphMap(buffer)) &&
					totalOrRange(() => faceStyle(buffer)),
			),
			1000,
		);
	});

	test('font explorer: covered codes are the visible code points of the ranges, sorted once each', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(
					fc
						.tuple(
							fc.constantFrom(
								0,
								0x7f,
								0xd7f0,
								0xfff0,
								0x1f600,
								0x10fff0,
							),
							fc.integer({
								min: 0,
								max: 64,
							}),
							fc.integer({
								min: 0,
								max: 80,
							}),
						)
						.map(
							([at, a, n]): [
								number,
								number,
							] => [
								at + a,
								at + a + n,
							],
						),
					{ maxLength: 6 },
				),
				(ranges) => {
					const expected = [
						...union(
							ranges.map(
								([a, b]) =>
									[
										a,
										Math.min(
											b,
											LAST_CODE,
										),
									] as Range,
							),
						),
					]
						.filter(
							(c) =>
								c <=
									LAST_CODE &&
								isVisible(c),
						)
						.sort((a, b) => a - b);
					return (
						coveredCodes(ranges).join() ===
						expected.join()
					);
				},
			),
			500,
		);
	});

	test('font explorer: the table stacks headings and rows from zero without gaps, holds every code once in order, and the view finds exactly the items it overlaps', function (assert) {
		holds(
			assert,
			fc.property(
				fc
					.uniqueArray(
						fc.oneof(
							fc.integer({
								min: 0x20,
								max: 0x2ff,
							}),
							fc.integer({
								min: 0x2000,
								max: 0x2100,
							}),
						),
						{ maxLength: 120 },
					)
					.map((xs) => xs.sort((a, b) => a - b)),
				fc.integer({ min: 1, max: 20 }),
				(codes, columns) => {
					const { items, height } = tableLayout(
						codes,
						columns,
						30,
						22,
					);
					let top = 0;
					const listed: number[] = [];
					for (const item of items) {
						if (item.top !== top)
							return false;
						top += item.height;
						if (item.name === undefined) {
							if (
								item.codes
									.length <
									1 ||
								item.codes
									.length >
									columns
							)
								return false;
							listed.push(
								...item.codes,
							);
						}
					}
					if (
						top !== height ||
						listed.join() !==
							codes.join() ||
						new Set(items.map((i) => i.key))
							.size !== items.length
					)
						return false;
					for (
						let from = -10;
						from <= height + 10;
						from += 7
					)
						for (const length of [
							0, 1, 25, 200,
						]) {
							const to =
								from + length;
							const brute =
								items.filter(
									(i) =>
										i.top <
											to &&
										i.top +
											i.height >
											from,
								);
							if (
								inView(
									items,
									from,
									to,
								)
									.map(
										(
											i,
										) =>
											i.key,
									)
									.join() !==
								brute
									.map(
										(
											i,
										) =>
											i.key,
									)
									.join()
							)
								return false;
						}
					return true;
				},
			),
			300,
		);
	});

	test("font explorer: the chart range holds the specimen's first letter", function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(
					fc.tuple(
						fc.integer({
							min: 0,
							max: 0x1ffff,
						}),
						fc.integer({
							min: 0,
							max: 300,
						}),
					),
					{ maxLength: 4 },
				),
				(ranges) => {
					const covers = (code: number) =>
						ranges.some(
							([a, n]) =>
								code >= a &&
								code <= a + n,
						);
					const first =
						specimen(covers).codePointAt(
							0,
						)!;
					const [start, end] = chartRange(covers);
					return (
						start <=
							Math.max(first, 0x20) &&
						(first <= 0x17f
							? end === 0x17f
							: first <= end &&
								end - start ===
									0x7f)
					);
				},
			),
			100,
		);
	});

	test('glyph browser: categories never overlap and a code point names the one holding it', function (assert) {
		const sweep = new Sweep();
		for (let code = 0; code <= 0x1ffff; code++) {
			const holding = CATEGORIES.filter((c) =>
				c.ranges.some(
					([a, b]) => code >= a && code <= b,
				),
			);
			sweep.check(
				holding.length <= 1 &&
					categoryForCode(code) ===
						(holding[0]?.name ?? null),
				() => `U+${code.toString(16)}`,
			);
		}
		sweep.settle(assert, 0x20000);
	});

	test('glyph browser: every BMP code point copies as text, HTML, CSS and JS that read back to it, its label finds it and describes it, and its UTF-8 decodes to it', function (assert) {
		const sweep = new Sweep();
		const decoder = new TextDecoder('utf-8', {
			fatal: true,
			ignoreBOM: true,
		});
		for (let code = 0; code <= 0xffff; code++) {
			const ch = String.fromCodePoint(code);
			const html = /^&#x([0-9a-f]+);$/.exec(
				codeText(code, 'html'),
			);
			const css = /^\\([0-9a-f]{1,6})$/.exec(
				codeText(code, 'css'),
			);
			const js = codeText(code, 'js');
			const surrogate = code >= 0xd800 && code <= 0xdfff;
			const label = codeLabel(code);
			const described = describeGlyph(label);
			const ok =
				codeText(code, 'char') === ch &&
				!!html &&
				parseInt(html[1]!, 16) === code &&
				!!css &&
				parseInt(css[1]!, 16) === code &&
				JSON.parse(`"${js}"`) === ch &&
				filterCodes([code], label).length === 1 &&
				described?.char === ch &&
				described.label === label &&
				(surrogate ||
					decoder.decode(
						Uint8Array.from(
							utf8(code).split(' '),
							(b) => parseInt(b, 16),
						),
					) === ch);
			sweep.check(ok, () => `U+${code.toString(16)}`);
		}
		sweep.settle(assert, 0x10000);
	});

	test('glyph browser: a chart at 8 or 16 columns shows every visible match once, in its aligned row and column', function (assert) {
		const sweep = new Sweep();
		const searches = [
			'',
			...'0123456789abcdef',
			...CATEGORIES.map((c) => c.name.toLowerCase()),
			'u+20',
			'U+0041',
			'€',
			'zz',
		];
		for (const columns of [8, 16])
			for (const search of searches) {
				const sections = chart(columns, search);
				let fault: string | null = null;
				for (const section of sections) {
					const seen = new Set<number>();
					for (const row of section.rows) {
						if (
							row.start % columns ||
							row.cells.length !==
								columns
						)
							fault =
								'row misaligned';
						row.cells.forEach((cell, i) => {
							if (cell === undefined)
								return;
							if (
								cell !==
									row.start +
										i ||
								seen.has(
									cell,
								) ||
								!isVisible(
									cell,
								) ||
								categoryForCode(
									cell,
								) !==
									section.name
							)
								fault = `cell ${cell}`;
							seen.add(cell);
						});
					}
					if (seen.size !== section.count)
						fault = `${section.name} counts ${section.count}, shows ${seen.size}`;
				}
				sweep.check(
					fault === null,
					() =>
						`${fault} at ${columns} for "${search}"`,
				);
			}
		sweep.settle(assert, 2 * searches.length);
	});

	test('frame extractor: the sheet grid holds every thumb with no spare row, at most 4 across, and the times are the span midpoints, rising and symmetric', async function (assert) {
		let sheet: typeof import('delphitools-v2/components/tools/frame-extractor/sheet');
		try {
			sheet =
				await import('delphitools-v2/components/tools/frame-extractor/sheet');
		} catch {
			// lib/video fails under bun
			assert.strictEqual(
				typeof document,
				'undefined',
				'skipped only outside the browser',
			);
			return;
		}
		const sweep = new Sweep();
		for (let count = 1; count <= 400; count++) {
			const [columns, rows] = sheet.sheetGrid(count);
			sweep.check(
				columns >= 1 &&
					columns <= 4 &&
					columns * rows >= count &&
					(rows - 1) * columns < count,
				() => `grid ${count}`,
			);
			for (const duration of [1, 2.5, 60, 3600]) {
				const times = sheet.sheetTimes(duration, count);
				sweep.check(
					times.length === count &&
						times.every(
							(t, i) =>
								t > 0 &&
								t < duration &&
								(i === 0 ||
									t >
										times[
											i -
												1
										]!) &&
								near(
									t +
										times[
											count -
												1 -
												i
										]!,
									duration,
								),
						),
					() => `times ${count} over ${duration}`,
				);
			}
		}
		sweep.settle(assert, 400 * 5);
	});
});
