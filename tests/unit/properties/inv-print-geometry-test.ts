import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	DEFAULT_IMPOSITION_CONFIG,
	DIRECTION_AWARE_LAYOUTS,
	GANG_RUN_GRIDS,
	MM_TO_POINTS,
	PAPER_SIZES,
	cropMarks,
	effectiveSheetH,
	effectiveSheetW,
	getLayoutById,
	normaliseRotation,
	placeInCell,
	turnsTopOverBottom,
	type ImpositionConfig,
	type ImpositionResult,
	type PagePlacement,
} from 'delphitools-v2/lib/imposition';
import {
	creases,
	signatures,
} from 'delphitools-v2/components/tools/imposer/sheet';
import { buildFoldLayout } from 'delphitools-v2/lib/zine-folds';
import {
	cropFromInsets,
	cropToPaper,
	displaySize,
	insetsOf,
	intersectBox,
	toDisplay,
	toPage,
	type CropBox,
} from 'delphitools-v2/lib/pdf-crop';
import {
	dragEdges,
	edgesAt,
	moved as movedCrop,
	nudged,
	reach,
	type Edges,
} from 'delphitools-v2/lib/crop-rect';
import {
	ASPECTS,
	fitAspect,
	homography,
	insetQuad,
	outputSize,
	type Quad,
} from 'delphitools-v2/lib/deskew';
import {
	capped,
	isConvex,
	moveGrab,
	project,
	type Grab,
} from 'delphitools-v2/components/tools/image-deskewer/geometry';
import {
	ANCHORS,
	formatNumeral,
	placeText,
	resolvePageNumbers,
} from 'delphitools-v2/lib/pdf-stamp';
import {
	MATCH_IMAGE_SIZE,
	PX_TO_POINTS,
	everyPageAlone,
	fitPlacement,
	pageSetupPt,
	parsePageRanges,
} from 'delphitools-v2/lib/pdf-pages';
import {
	MM_TO_POINTS as PAPER_MM_TO_POINTS,
	customSizeId,
	findPaperSize,
	formatFraction,
	matchPaperSize,
	paperSizeFor,
	paperSizeGroups,
	parseCustomSize,
	type PaperSize,
} from 'delphitools-v2/lib/paper-sizes';
import {
	moved as movedItem,
	partNames,
	turned,
} from 'delphitools-v2/components/tools/pdf-organiser/plan';
import {
	clampStart,
	section,
	sectionAt,
	splitAt,
	type Section,
} from 'delphitools-v2/components/tools/pdf-page-numberer/sections';
import {
	cellRect,
	cells as splitCells,
	frames as splitFrames,
	seamFor,
	tileSize,
	trimmed,
} from 'delphitools-v2/components/tools/image-splitter/split';
import {
	crop as socialCrop,
	platforms,
} from 'delphitools-v2/components/tools/social-cropper/crop';
import {
	fitRect as fitPixels,
	pixelAt,
	place,
} from 'delphitools-v2/components/tools/pixel-picker/geometry';
import {
	convert,
	format as formatRem,
	nudged as nudgedRem,
	parse as parseRem,
} from 'delphitools-v2/components/tools/px-to-rem/rem';
import {
	DEFAULT_MASK,
	MASK_COLUMNS,
	MASK_FAMILIES,
	MASK_SHAPES,
	VARIANTS,
} from 'delphitools-v2/lib/mask-shapes';
import { pinSvgSize } from 'delphitools-v2/lib/svg-size';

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
		{ length: Math.floor((to - from) / step) + 1 },
		(_, i) => from + i * step,
	);

const leastMultiple = (unit: number, n: number) =>
	Math.max(1, Math.ceil(n / unit)) * unit;

interface Variant {
	id: string;
	/** cells per sheet, duplex */
	unit: number;
	rows: number;
	cols: number;
	config: Partial<ImpositionConfig>;
}

const saddle: Variant = {
	id: 'saddle-stitch',
	unit: 4,
	rows: 1,
	cols: 2,
	config: {},
};
const fourUp: Variant = {
	id: 'four-up-booklet',
	unit: 8,
	rows: 2,
	cols: 2,
	config: {},
};
const perfect = (signaturePages: number): Variant => ({
	id: 'perfect-bind',
	unit: signaturePages,
	rows: 1,
	cols: 2,
	config: { signaturePages },
});
const custom = (rows: number, cols: number): Variant => ({
	id: 'custom-nup',
	unit: rows * cols * 2,
	rows,
	cols,
	config: { customGrid: [rows, cols] },
});
const gang = (nUp: number): Variant => ({
	id: 'gang-run',
	unit: nUp * 2,
	rows: GANG_RUN_GRIDS[nUp]![0],
	cols: GANG_RUN_GRIDS[nUp]![1],
	config: { nUp },
});
const stepRepeat: Variant = {
	id: 'step-and-repeat',
	unit: 4,
	rows: 1,
	cols: 2,
	config: {},
};

function impose(
	variant: Variant,
	pages: number,
	config: Partial<ImpositionConfig> = {},
): ImpositionResult {
	return getLayoutById(variant.id)!.calculate(pages, {
		...DEFAULT_IMPOSITION_CONFIG,
		layoutId: variant.id,
		...variant.config,
		...config,
	});
}

const sides = (result: ImpositionResult) =>
	result.sheets.flatMap((sheet) => [sheet.front, sheet.back]);

const orientations = ['portrait', 'landscape'] as const;
const flips = [undefined, 'long-edge', 'short-edge'] as const;

module('Property | print geometry | imposition', function () {
	test('folded and n-up layouts place every source page exactly once, padding with the fewest blanks', function (assert) {
		const variants = [
			saddle,
			fourUp,
			...range(4, 32, 4).map(perfect),
			...range(1, 4).flatMap((rows) =>
				range(1, 4).map((cols) => custom(rows, cols)),
			),
		];
		const sweep = new Sweep();
		for (const variant of variants)
			for (let n = 0; n <= 200; n++) {
				const result = impose(variant, n);
				const seen = new Uint16Array(n + 1);
				let cells = 0;
				let stray = 0;
				for (const side of sides(result))
					for (const p of side) {
						cells++;
						if (
							Number.isInteger(
								p.pageNumber,
							) &&
							p.pageNumber >= 0 &&
							p.pageNumber <= n
						)
							seen[p.pageNumber]!++;
						else stray++;
					}
				const padded = leastMultiple(variant.unit, n);
				sweep.check(
					stray === 0 &&
						seen
							.subarray(1)
							.every(
								(c) => c === 1,
							) &&
						cells === padded &&
						seen[0] === padded - n &&
						result.totalPages === padded &&
						result.pagesUsed === n &&
						result.blanksAdded ===
							padded - n &&
						result.totalSheets ===
							result.sheets.length &&
						result.sheets.every(
							(sheet, i) =>
								sheet.sheetNumber ===
									i + 1 &&
								sheet.front
									.length *
									2 ===
									variant.unit /
										(variant.id ===
										'perfect-bind'
											? variant.unit /
												4
											: 1) &&
								sheet.back
									.length ===
									sheet
										.front
										.length,
						),
					() =>
						`${variant.id} ${JSON.stringify(variant.config)} n=${n}`,
				);
			}
		sweep.settle(assert, 26 * 201);
	});

	test('a short document is the full one with the missing pages blanked', function (assert) {
		const variants = [
			saddle,
			fourUp,
			perfect(8),
			perfect(16),
			custom(3, 2),
		];
		const sweep = new Sweep();
		for (const variant of variants)
			for (let n = 1; n <= 128; n++) {
				const full = impose(
					variant,
					leastMultiple(variant.unit, n),
				);
				const blanked = full.sheets.map((sheet) => ({
					...sheet,
					front: sheet.front.map(blank(n)),
					back: sheet.back.map(blank(n)),
				}));
				sweep.check(
					JSON.stringify(
						impose(variant, n).sheets,
					) === JSON.stringify(blanked),
					() => `${variant.id} n=${n}`,
				);
			}
		sweep.settle(assert, 5 * 128);
	});

	test('a folded leaf carries consecutive pages, heads together, and spreads sum across the spine', function (assert) {
		const runs: [Variant, number[]][] = [
			[saddle, range(4, 64, 4)],
			[fourUp, range(8, 64, 8)],
			[perfect(4), range(4, 64, 4)],
			[perfect(8), range(8, 64, 8)],
			[perfect(16), range(16, 64, 16)],
		];
		const sweep = new Sweep();
		for (const [variant, counts] of runs)
			for (const n of counts)
				for (const paperSize of PAPER_SIZES)
					for (const orientation of orientations)
						for (const duplexFlip of flips)
							for (const rtl of [
								false,
								true,
							])
								for (const creepMm of [
									0, 0.5,
								]) {
									const config =
										{
											paperSize,
											orientation,
											duplexFlip,
											rtl,
											creepMm,
										};
									sweep.check(
										leavesFold(
											variant,
											n,
											config,
										),
										() =>
											`${variant.id} ${JSON.stringify(variant.config)} n=${n} ${JSON.stringify({ ...config, paperSize: paperSize.id })}`,
									);
								}
		sweep.settle(assert, (16 + 8 + 16 + 8 + 4) * 8 * 2 * 3 * 2 * 2);
	});

	test('cells tile the usable sheet: inside it, disjoint, area conserved, marks and folds clear of the pages', function (assert) {
		const variants = [
			saddle,
			perfect(16),
			stepRepeat,
			fourUp,
			...[2, 4, 6, 8, 9].map(gang),
			custom(1, 1),
			custom(3, 2),
			custom(4, 3),
		];
		const sweep = new Sweep();
		for (const variant of variants)
			for (const n of [7])
				for (const paperSize of PAPER_SIZES)
					for (const orientation of orientations)
						for (const duplexFlip of flips)
							for (const marginMm of [
								0, 20,
							])
								for (const gutterMm of [
									0, 10,
								])
									for (const creepMm of [
										2,
									]) {
										const config =
											{
												paperSize,
												orientation,
												duplexFlip,
												marginMm,
												gutterMm,
												creepMm,
											};
										sweep.check(
											tiles(
												variant,
												n,
												config,
											) &&
												mirrors(
													variant,
													n,
													config,
												),
											() =>
												`${variant.id} ${JSON.stringify(variant.config)} n=${n} ${JSON.stringify({ ...config, paperSize: paperSize.id })}`,
										);
									}
		sweep.settle(assert, 12 * 1 * 8 * 2 * 3 * 2 * 2 * 1);
	});

	test('a gang run gives each source page its own sheet, n-up on both sides', function (assert) {
		const sweep = new Sweep();
		for (const nUp of [2, 4, 6, 8, 9])
			for (let n = 1; n <= 200; n++) {
				const result = impose(gang(nUp), n);
				sweep.check(
					result.totalSheets === n &&
						result.totalPages === n &&
						result.pagesUsed === n &&
						result.blanksAdded === 0 &&
						result.sheets.every(
							(sheet, i) =>
								[
									sheet.front,
									sheet.back,
								].every(
									(
										side,
									) =>
										side.length ===
											nUp &&
										side.every(
											(
												p,
											) =>
												p.pageNumber ===
												i +
													1,
										),
								),
						),
					() => `nUp=${nUp} n=${n}`,
				);
			}
		sweep.settle(assert, 5 * 200);
	});

	test.todo(
		'a gang run places no page the document lacks (0 pages: front [1, 1], pagesUsed 1)',
		function (assert) {
			const result = impose(gang(2), 0);
			assert.deepEqual(
				sides(result).flatMap((side) =>
					side.map((p) => p.pageNumber),
				),
				[0, 0, 0, 0],
			);
			assert.strictEqual(result.pagesUsed, 0);
		},
	);

	test('step and repeat prints pages 1 and 2 only, twice each on one sheet', function (assert) {
		const sweep = new Sweep();
		for (let n = 0; n <= 200; n++) {
			const result = impose(stepRepeat, n);
			const front = n >= 1 ? 1 : 0;
			const back = n >= 2 ? 2 : front;
			sweep.check(
				result.totalSheets === 1 &&
					result.pagesUsed === Math.min(n, 2) &&
					JSON.stringify(
						sides(result).map((side) =>
							side.map(
								(p) =>
									p.pageNumber,
							),
						),
					) ===
						JSON.stringify([
							[front, front],
							[back, back],
						]),
				() => `n=${n}`,
			);
		}
		sweep.settle(assert, 201);
	});

	test('signatures tile the padded page range and hold the pages of their sheets', function (assert) {
		const variants = [saddle, ...range(4, 32, 4).map(perfect)];
		const sweep = new Sweep();
		for (const variant of variants)
			for (let n = 1; n <= 200; n++) {
				const result = impose(variant, n);
				const groups = signatures(result.sheets);
				let next = 1;
				let ok = true;
				for (const group of groups) {
					ok &&=
						group.from === next &&
						group.to - group.from + 1 ===
							group.sheets * 4;
					next = group.to + 1;
				}
				ok &&=
					next === result.totalPages + 1 &&
					groups.reduce(
						(sum, g) => sum + g.sheets,
						0,
					) === result.totalSheets &&
					result.sheets.every((sheet) => {
						const group =
							groups[
								sheet.signature ??
									0
							]!;
						return [
							...sheet.front,
							...sheet.back,
						].every(
							(p) =>
								p.pageNumber ===
									0 ||
								(p.pageNumber >=
									group.from &&
									p.pageNumber <=
										group.to),
						);
					});
				sweep.check(
					ok,
					() =>
						`${variant.id} ${JSON.stringify(variant.config)} n=${n}`,
				);
			}
		sweep.settle(assert, 9 * 200);
	});

	test('the duplex turn is top over bottom exactly when the flip edge runs across the sheet', function (assert) {
		const sweep = new Sweep();
		for (const paperSize of PAPER_SIZES)
			for (const orientation of orientations)
				for (const duplexFlip of flips) {
					const wide =
						effectiveSheetW(
							paperSize,
							orientation,
						) >
						effectiveSheetH(
							paperSize,
							orientation,
						);
					sweep.check(
						turnsTopOverBottom({
							paperSize,
							orientation,
							duplexFlip,
						}) ===
							(duplexFlip ===
							'short-edge'
								? !wide
								: wide) &&
							wide ===
								(orientation ===
									'landscape') &&
							effectiveSheetW(
								paperSize,
								orientation,
							) *
								effectiveSheetH(
									paperSize,
									orientation,
								) ===
								paperSize.widthMm *
									paperSize.heightMm,
						() =>
							`${paperSize.id} ${orientation} ${duplexFlip}`,
					);
				}
		sweep.settle(assert, 8 * 2 * 3);
	});

	test('normaliseRotation is the nearest quarter turn: in range, idempotent, periodic', function (assert) {
		const sweep = new Sweep();
		for (let d = -1080; d <= 1080; d++) {
			const r = normaliseRotation(d);
			const off = ((((d - r) % 360) + 540) % 360) - 180;
			sweep.check(
				[0, 90, 180, 270].includes(r) &&
					Object.is(r, Math.abs(r)) &&
					normaliseRotation(r) === r &&
					normaliseRotation(d + 360) === r &&
					Math.abs(off) <= 45,
				() => `${d} -> ${r}`,
			);
		}
		sweep.settle(assert, 2161);
	});

	test('placeInCell centres the turned page; fit sits inside the cell, fill covers it, actual keeps the size', function (assert) {
		const sweep = new Sweep();
		const eps = 1e-9;
		for (const width of range(1, 10))
			for (const height of range(1, 10))
				for (const w of range(1, 10))
					for (const h of range(1, 10))
						for (const rotation of [
							0, 90, 180, 270,
						])
							for (const scaling of [
								'fit',
								'fill',
								'actual',
							] as const) {
								const cell = {
									x: 3,
									y: 5,
									width,
									height,
								};
								const box =
									turnedBounds(
										placeInCell(
											cell,
											{
												width: w,
												height: h,
											},
											rotation,
											scaling,
										),
										rotation,
									);
								const centred =
									near(
										box.left +
											box.right,
										2 *
											cell.x +
											width,
									) &&
									near(
										box.bottom +
											box.top,
										2 *
											cell.y +
											height,
									);
								const [bw, bh] =
									[
										box.right -
											box.left,
										box.top -
											box.bottom,
									];
								const touches =
									near(
										bw,
										width,
									) ||
									near(
										bh,
										height,
									);
								const ok =
									scaling ===
									'fit'
										? touches &&
											bw <=
												width +
													eps &&
											bh <=
												height +
													eps
										: scaling ===
											  'fill'
											? touches &&
												bw >=
													width -
														eps &&
												bh >=
													height -
														eps
											: near(
													box.w,
													w,
												) &&
												near(
													box.h,
													h,
												);
								sweep.check(
									centred &&
										ok,
									() =>
										`cell ${width}x${height} page ${w}x${h} ${rotation} ${scaling}`,
								);
							}
		sweep.settle(assert, 10 ** 4 * 4 * 3);
	});
});

module('Property | print geometry | zine folds', function () {
	test('mini-8: a permutation of 8 pages on a 4 by 2 grid whose leaves and spreads are consecutive', function (assert) {
		const layout = buildFoldLayout('mini-8');
		const cells = layout.sides[0]!.placements;
		const at = (row: number, col: number) =>
			cells.find((c) => c.row === row && c.col === col)!;
		const consecutive = (a: number, b: number) =>
			Math.abs(a - b) === 1 && Math.min(a, b) % 2 === 1;
		const facing = (a: number, b: number) =>
			(Math.abs(a - b) === 1 && Math.min(a, b) % 2 === 0) ||
			Math.abs(a - b) === 7;
		assert.deepEqual(
			cells.map((c) => c.page).sort((a, b) => a - b),
			range(1, 8),
		);
		assert.deepEqual(
			cells
				.map((c) => c.row * 4 + c.col)
				.sort((a, b) => a - b),
			range(0, 7),
		);
		assert.true(
			cells.every(
				(c) => c.rotation === (c.row === 0 ? 180 : 0),
			),
		);
		// leaves after lengthwise fold
		const leaves = [
			[at(0, 0), at(1, 0)],
			[at(0, 3), at(1, 3)],
			[at(0, 1), at(0, 2)],
			[at(1, 1), at(1, 2)],
		];
		assert.true(
			leaves.every(([a, b]) => consecutive(a!.page, b!.page)),
		);
		const spreads = [
			[at(0, 0), at(0, 1)],
			[at(0, 2), at(0, 3)],
			[at(1, 0), at(1, 1)],
			[at(1, 2), at(1, 3)],
		];
		assert.true(
			spreads.every(([a, b]) => facing(a!.page, b!.page)),
		);
		assert.deepEqual(layout.cutLines, [
			{ x1: 0.25, y1: 0.5, x2: 0.75, y2: 0.5 },
		]);
	});

	test('accordion: every panel filled once a lane, pages 1 to n then n+1 to 2n, a leaf sums to 2n+1', function (assert) {
		const sweep = new Sweep();
		for (const panels of range(-2, 64, 0.5))
			for (const doubleSided of [false, true])
				for (const split of [false, true]) {
					const layout = buildFoldLayout(
						'accordion',
						{
							panels,
							doubleSided,
							split,
						},
					);
					const n = Math.max(
						2,
						Math.round(panels),
					);
					const rows = split ? 2 : 1;
					const [front, back] = layout.sides;
					const grid = (
						side: typeof front,
						first: number,
					) =>
						!!side &&
						side.placements.length ===
							rows * n &&
						side.placements.every(
							(c, i) =>
								c.row ===
									Math.floor(
										i /
											n,
									) &&
								c.col ===
									i % n &&
								c.page ===
									first +
										c.col &&
								c.rotation ===
									0,
						);
					sweep.check(
						layout.cols === n &&
							layout.rows === rows &&
							layout.pageCount ===
								(doubleSided
									? 2 * n
									: n) &&
							layout.sides.length ===
								(doubleSided
									? 2
									: 1) &&
							grid(front, 1) &&
							(!doubleSided ||
								(grid(
									back,
									n + 1,
								) &&
									front!.placements.every(
										(
											c,
										) =>
											c.page +
												back!
													.placements[
													c.row *
														n +
														(n -
															1 -
															c.col)
												]!
													.page ===
											2 *
												n +
												1,
									))) &&
							layout.duplexFlip ===
								(doubleSided
									? 'short-edge'
									: undefined) &&
							layout.foldLines
								.length ===
								n - 1 &&
							layout.foldLines.every(
								(line, i) =>
									line.axis ===
										'v' &&
									line.pos ===
										(i +
											1) /
											n &&
									line.kind ===
										(i %
										2
											? 'mountain'
											: 'valley'),
							) &&
							layout.cutLines
								.length ===
								(split ? 1 : 0),
						() =>
							`panels=${panels} doubleSided=${doubleSided} split=${split}`,
					);
				}
		sweep.settle(assert, 133 * 2 * 2);
	});
});

function blank(n: number) {
	return (p: PagePlacement): PagePlacement =>
		p.pageNumber > n ? { ...p, pageNumber: 0 } : p;
}

function sheetOf(config: Partial<ImpositionConfig>) {
	const paperSize =
		config.paperSize ?? DEFAULT_IMPOSITION_CONFIG.paperSize;
	const orientation =
		config.orientation ?? DEFAULT_IMPOSITION_CONFIG.orientation;
	return {
		width: effectiveSheetW(paperSize, orientation),
		height: effectiveSheetH(paperSize, orientation),
		tumble: turnsTopOverBottom({
			paperSize,
			orientation,
			duplexFlip: config.duplexFlip,
		}),
	};
}

function leavesFold(
	variant: Variant,
	n: number,
	config: Partial<ImpositionConfig>,
): boolean {
	const { width, height, tumble } = sheetOf(config);
	const result = impose(variant, n, config);
	return result.sheets.every((sheet) => {
		const spine =
			variant.id === 'perfect-bind'
				? 2 * (sheet.signature ?? 0) * variant.unit +
					variant.unit +
					1
				: n + 1;
		const registered = sheet.front.every((f) => {
			const behind = sheet.back.filter((b) =>
				tumble
					? near(b.x, f.x) &&
						near(
							b.y,
							height - f.y - f.height,
						)
					: near(b.x, width - f.x - f.width) &&
						near(b.y, f.y),
			);
			const b = behind[0];
			return (
				behind.length === 1 &&
				!!b &&
				near(b.width, f.width) &&
				near(b.height, f.height) &&
				b.pageNumber ===
					(f.pageNumber % 2
						? f.pageNumber + 1
						: f.pageNumber - 1) &&
				b.rotation ===
					(f.rotation + (tumble ? 180 : 0)) % 360
			);
		});
		const read = [sheet.front, sheet.back].every((side) =>
			side.every((p) => {
				const partner = side.find(
					(q) => q !== p && near(q.y, p.y),
				);
				const right = p.x + p.width / 2 > width / 2;
				const oddRight =
					!config.rtl !== (p.rotation === 180);
				return (
					!!partner &&
					p.pageNumber + partner.pageNumber ===
						spine &&
					(p.pageNumber % 2 === 1) ===
						(right === oddRight)
				);
			}),
		);
		return registered && read;
	});
}

function tiles(
	variant: Variant,
	n: number,
	config: Partial<ImpositionConfig>,
): boolean {
	const { width, height } = sheetOf(config);
	const eps = 1e-9;
	const margin = config.marginMm ?? 0;
	const gutter = config.gutterMm ?? 0;
	const usable =
		(width - 2 * margin - gutter * (variant.cols - 1)) *
		(height - 2 * margin - gutter * (variant.rows - 1));
	const folds = creases(variant.id, width, height);
	const length = 10 / MM_TO_POINTS;
	return sides(impose(variant, n, config)).every((cells) => {
		const inside = cells.every(
			(c) =>
				c.width > 0 &&
				c.height > 0 &&
				c.x >= -eps &&
				c.y >= -eps &&
				c.x + c.width <= width + eps &&
				c.y + c.height <= height + eps,
		);
		const disjoint = cells.every((a, i) =>
			cells.every(
				(b, k) =>
					k <= i ||
					a.x + a.width <= b.x + eps ||
					b.x + b.width <= a.x + eps ||
					a.y + a.height <= b.y + eps ||
					b.y + b.height <= a.y + eps,
			),
		);
		const area = cells.reduce(
			(sum, c) => sum + c.width * c.height,
			0,
		);
		const crosses = (
			line: {
				x1: number;
				y1: number;
				x2: number;
				y2: number;
			},
			c: PagePlacement,
		) =>
			Math.max(line.x1, line.x2) > c.x + eps &&
			Math.min(line.x1, line.x2) < c.x + c.width - eps &&
			Math.max(line.y1, line.y2) > c.y + eps &&
			Math.min(line.y1, line.y2) < c.y + c.height - eps;
		const marks = cropMarks(cells);
		return (
			inside &&
			disjoint &&
			cells.length === variant.rows * variant.cols &&
			near(area, usable) &&
			marks.length === 4 * (variant.rows + variant.cols) &&
			marks.every(
				(m) =>
					near(
						Math.abs(m.x2 - m.x1) +
							Math.abs(m.y2 - m.y1),
						length,
					) &&
					(m.x1 === m.x2 || m.y1 === m.y2) &&
					!cells.some((c) => crosses(m, c)),
			) &&
			!folds.some((fold) =>
				cells.some((c) => crosses(fold, c)),
			)
		);
	});
}

function mirrors(
	variant: Variant,
	n: number,
	config: Partial<ImpositionConfig>,
): boolean {
	const { width } = sheetOf(config);
	const ltr = sides(impose(variant, n, { ...config, rtl: false }));
	const rtl = sides(impose(variant, n, { ...config, rtl: true }));
	if (!DIRECTION_AWARE_LAYOUTS.has(variant.id))
		return JSON.stringify(ltr) === JSON.stringify(rtl);
	return ltr.every((side, s) =>
		side.every((p, i) => {
			const q = rtl[s]![i]!;
			return (
				near(q.x, width - p.x - p.width) &&
				JSON.stringify({ ...q, x: 0 }) ===
					JSON.stringify({ ...p, x: 0 })
			);
		}),
	);
}

function turnedBounds(
	box: { x: number; y: number; width: number; height: number },
	rotation: number,
) {
	const turn = (rotation * Math.PI) / 180;
	const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
	const corners = [
		[0, 0],
		[box.width, 0],
		[0, box.height],
		[box.width, box.height],
	].map(([u, v]) => ({
		x: box.x + u! * cos - v! * sin,
		y: box.y + u! * sin + v! * cos,
	}));
	return {
		left: Math.min(...corners.map((c) => c.x)),
		right: Math.max(...corners.map((c) => c.x)),
		bottom: Math.min(...corners.map((c) => c.y)),
		top: Math.max(...corners.map((c) => c.y)),
		w: box.width,
		h: box.height,
	};
}

const triangle = (n: number) => (n * (n + 1)) / 2;

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function subsets(count: number): number[][] {
	return Array.from({ length: 2 ** count }, (_, mask) =>
		range(1, count).filter((page) => mask & (1 << (page - 1))),
	);
}

function inside(rect: CropBox, area: { width: number; height: number }) {
	return (
		rect.x >= 0 &&
		rect.y >= 0 &&
		rect.x + rect.width <= area.width &&
		rect.y + rect.height <= area.height
	);
}

module('Property | print geometry | pdf crop', function () {
	test('toDisplay undoes toPage for every display rect, and the whole display is the crop box', function (assert) {
		const sweep = new Sweep();
		for (const origin of [0, 3])
			for (const width of range(1, 6))
				for (const height of range(1, 6))
					for (const rotation of [
						0, 90, 180, 270,
					]) {
						const box = {
							x: origin,
							y: 2 * origin,
							width,
							height,
						};
						const shown = displaySize(
							box,
							rotation,
						);
						const whole = toPage(
							{
								x: 0,
								y: 0,
								...shown,
							},
							box,
							rotation,
						);
						for (
							let x = 0;
							x < shown.width;
							x++
						)
							for (
								let w = 1;
								x + w <=
								shown.width;
								w++
							)
								for (
									let y = 0;
									y <
									shown.height;
									y++
								)
									for (
										let h = 1;
										y +
											h <=
										shown.height;
										h++
									) {
										const rect =
											{
												x,
												y,
												width: w,
												height: h,
											};
										const page =
											toPage(
												rect,
												box,
												rotation,
											);
										sweep.check(
											JSON.stringify(
												toDisplay(
													page,
													box,
													rotation,
												),
											) ===
												JSON.stringify(
													rect,
												) &&
												page.x >=
													box.x &&
												page.y >=
													box.y &&
												page.x +
													page.width <=
													box.x +
														width &&
												page.y +
													page.height <=
													box.y +
														height &&
												JSON.stringify(
													whole,
												) ===
													JSON.stringify(
														box,
													),
											() =>
												`box ${JSON.stringify(box)} ${rotation} rect ${JSON.stringify(rect)}`,
										);
									}
					}
		sweep.settle(
			assert,
			2 * 4 * sum(range(1, 6).map(triangle)) ** 2,
		);
	});

	test('intersectBox is commutative and idempotent, lies in both boxes, and is null exactly when no area overlaps', function (assert) {
		const sweep = new Sweep();
		const spans = range(0, 3).flatMap((at) =>
			range(0, 3).map((length) => [at, length] as const),
		);
		for (const [ax, aw] of spans)
			for (const [bx, bw] of spans)
				for (const [ay, ah] of spans)
					for (const [by, bh] of spans) {
						const a = {
							x: ax,
							y: ay,
							width: aw,
							height: ah,
						};
						const b = {
							x: bx,
							y: by,
							width: bw,
							height: bh,
						};
						const both = intersectBox(a, b);
						const overlaps =
							Math.min(
								ax + aw,
								bx + bw,
							) > Math.max(ax, bx) &&
							Math.min(
								ay + ah,
								by + bh,
							) > Math.max(ay, by);
						const within = (
							outer: CropBox,
							r: CropBox,
						) =>
							r.x >= outer.x &&
							r.y >= outer.y &&
							r.x + r.width <=
								outer.x +
									outer.width &&
							r.y + r.height <=
								outer.y +
									outer.height;
						sweep.check(
							JSON.stringify(both) ===
								JSON.stringify(
									intersectBox(
										b,
										a,
									),
								) &&
								(both === null
									? !overlaps
									: overlaps &&
										both.width >
											0 &&
										both.height >
											0 &&
										within(
											a,
											both,
										) &&
										within(
											b,
											both,
										) &&
										JSON.stringify(
											intersectBox(
												both,
												both,
											),
										) ===
											JSON.stringify(
												both,
											) &&
										JSON.stringify(
											intersectBox(
												a,
												both,
											),
										) ===
											JSON.stringify(
												both,
											)),
							() =>
								`${JSON.stringify(a)} ${JSON.stringify(b)}`,
						);
					}
		sweep.settle(assert, 16 ** 4);
	});

	test('insets round-trip a crop with area; the paper crop is centred', function (assert) {
		const sweep = new Sweep();
		for (const width of range(1, 8))
			for (const height of range(1, 8)) {
				const size = { width, height };
				for (let x = 0; x < width; x++)
					for (let w = 1; x + w <= width; w++)
						for (let y = 0; y < height; y++)
							for (
								let h = 1;
								y + h <= height;
								h++
							) {
								const rect = {
									x,
									y,
									width: w,
									height: h,
								};
								const insets =
									insetsOf(
										rect,
										size,
									);
								const paper =
									cropToPaper(
										size,
										{
											width: w,
											height: h,
										},
									);
								const around =
									insetsOf(
										paper,
										size,
									);
								sweep.check(
									JSON.stringify(
										cropFromInsets(
											size,
											insets,
										),
									) ===
										JSON.stringify(
											rect,
										) &&
										around.left ===
											around.right &&
										around.top ===
											around.bottom &&
										paper.width ===
											w &&
										paper.height ===
											h,
									() =>
										`size ${width}x${height} rect ${JSON.stringify(rect)}`,
								);
							}
			}
		sweep.settle(assert, sum(range(1, 8).map(triangle)) ** 2);
	});
});

module('Property | print geometry | crop rect', function () {
	test('a grab never takes two opposite edges, and takes none farther than reach from every edge', function (assert) {
		const sweep = new Sweep();
		const sides = [10, 44, 100];
		for (const width of sides)
			for (const height of sides)
				for (let x = -30; x <= 130; x += 2)
					for (let y = -30; y <= 130; y += 2) {
						const shown = {
							x: 0,
							y: 0,
							width,
							height,
						};
						const edges = edgesAt(
							{ x, y },
							shown,
						);
						const gap = (d: number) =>
							Math.abs(d) >= reach;
						const far =
							x < -reach ||
							x > width + reach ||
							y < -reach ||
							y > height + reach ||
							(gap(x) &&
								gap(
									x -
										width,
								) &&
								gap(y) &&
								gap(
									y -
										height,
								));
						sweep.check(
							edges === undefined
								? true
								: !(
										edges.left &&
										edges.right
									) &&
										!(
											edges.top &&
											edges.bottom
										) &&
										!far,
							() =>
								`${width}x${height} at ${x},${y}: ${JSON.stringify(edges)}`,
						);
					}
		sweep.settle(assert, 9 * 81 * 81);
	});

	test('dragging grabbed edges keeps the 8 px least side and leaves the other edges where they were', function (assert) {
		const sweep = new Sweep();
		const grabs: Edges[] = range(1, 15)
			.map((mask) => ({
				left: !!(mask & 1),
				top: !!(mask & 2),
				right: !!(mask & 4),
				bottom: !!(mask & 8),
			}))
			.filter(
				(e) =>
					!(e.left && e.right) &&
					!(e.top && e.bottom),
			);
		for (const crop of [
			{ x: 0, y: 0, width: 8, height: 8 },
			{ x: 4, y: 6, width: 20, height: 12 },
		])
			for (const edges of grabs)
				for (let tx = -2; tx <= 40; tx++)
					for (let ty = -2; ty <= 40; ty += 3) {
						const next = dragEdges(
							crop,
							edges,
							{ x: tx, y: ty },
						);
						sweep.check(
							next.width >= 8 &&
								next.height >=
									8 &&
								(edges.left ||
									next.x ===
										crop.x) &&
								(edges.top ||
									next.y ===
										crop.y) &&
								(edges.right ||
									next.x +
										next.width ===
										crop.x +
											crop.width) &&
								(edges.bottom ||
									next.y +
										next.height ===
										crop.y +
											crop.height),
							() =>
								`${JSON.stringify(crop)} ${JSON.stringify(edges)} to ${tx},${ty}`,
						);
					}
		sweep.settle(assert, 2 * 8 * 43 * 15);
	});

	test.todo(
		'dragging an edge of a whole image under 8 px keeps the crop inside it (5x5 image, left edge to 0: x -3)',
		function (assert) {
			const crop = { x: 0, y: 0, width: 5, height: 5 };
			const next = dragEdges(
				crop,
				{
					left: true,
					top: false,
					right: false,
					bottom: false,
				},
				{ x: 0, y: 0 },
			);
			assert.true(inside(next, crop), JSON.stringify(next));
		},
	);

	test('moving and nudging keep a crop that fits inside the image, with a positive size', function (assert) {
		const sweep = new Sweep();
		const keys = [
			'ArrowLeft',
			'ArrowRight',
			'ArrowUp',
			'ArrowDown',
		];
		const images = [1, 5, 9];
		for (const W of images)
			for (const H of [1, 9]) {
				const pixels = { width: W, height: H };
				for (let x = 0; x < W; x++)
					for (let w = 1; x + w <= W; w++)
						for (let y = 0; y < H; y++)
							for (
								let h = 1;
								y + h <= H;
								h++
							) {
								const crop = {
									x,
									y,
									width: w,
									height: h,
								};
								let ok = true;
								for (const key of keys)
									for (const altKey of [
										false,
										true,
									])
										for (const shiftKey of [
											false,
											true,
										]) {
											const next =
												nudged(
													crop,
													pixels,
													{
														key,
														altKey,
														shiftKey,
													},
												)!;
											ok &&=
												inside(
													next,
													pixels,
												) &&
												next.width >
													0 &&
												next.height >
													0;
										}
								for (const to of [
									-20, 0,
									3, 20,
								]) {
									const next =
										movedCrop(
											crop,
											{
												x: to,
												y: -to,
											},
											pixels,
										);
									ok &&=
										inside(
											next,
											pixels,
										) &&
										next.width ===
											w &&
										next.height ===
											h;
								}
								sweep.check(
									ok,
									() =>
										`${W}x${H} crop ${JSON.stringify(crop)}`,
								);
							}
			}
		sweep.settle(
			assert,
			sum(images.map(triangle)) * (triangle(1) + triangle(9)),
		);
	});
});

module('Property | print geometry | deskew', function () {
	test('fitAspect keeps the long side, never turns a side over (a square may result), is idempotent, and Auto changes nothing', function (assert) {
		const sweep = new Sweep();
		for (const { ratio } of ASPECTS)
			for (let width = 1; width <= 120; width++)
				for (let height = 1; height <= 120; height++) {
					const size = { width, height };
					const fitted = fitAspect(size, ratio);
					const long = Math.max(width, height);
					sweep.check(
						ratio === null
							? fitted === size
							: Math.max(
									fitted.width,
									fitted.height,
								) === long &&
									fitted.width >=
										1 &&
									fitted.height >=
										1 &&
									(width >=
									height
										? fitted.width >=
											fitted.height
										: fitted.width <=
											fitted.height) &&
									Math.abs(
										Math.min(
											fitted.width,
											fitted.height,
										) -
											Math.max(
												1,
												long /
													ratio,
											),
									) <=
										0.5 &&
									JSON.stringify(
										fitAspect(
											fitted,
											ratio,
										),
									) ===
										JSON.stringify(
											fitted,
										),
						() =>
							`${width}x${height} ratio ${ratio}`,
					);
				}
		sweep.settle(assert, ASPECTS.length * 120 * 120);
	});

	test('every convex lattice quad has a homography that agrees with the square-to-quad projection', function (assert) {
		const sweep = new Sweep();
		const near3 = range(0, 2);
		const far3 = range(4, 6);
		const corners = (xs: number[], ys: number[]) =>
			xs.flatMap((x) =>
				ys.map((y) => ({ x: 2 * x, y: 2 * y })),
			);
		let convex = 0;
		for (const tl of corners(near3, near3))
			for (const tr of corners(far3, near3))
				for (const br of corners(far3, far3))
					for (const bl of corners(near3, far3)) {
						const quad: Quad = [
							tl,
							tr,
							br,
							bl,
						];
						if (!isConvex(quad)) {
							sweep.check(
								true,
								() => '',
							);
							continue;
						}
						convex++;
						const { width, height } =
							outputSize(quad);
						const h = homography(
							quad,
							width,
							height,
						);
						let agrees = !!h;
						if (h)
							for (const u of [
								0, 0.25, 0.5, 1,
							])
								for (const v of [
									0, 0.5,
									0.75, 1,
								]) {
									const [
										a,
										b,
										c,
										d,
										e,
										f,
										g,
										k,
									] =
										h as [
											number,
											number,
											number,
											number,
											number,
											number,
											number,
											number,
										];
									const [
										x,
										y,
									] = [
										u *
											width,
										v *
											height,
									];
									const den =
										g *
											x +
										k *
											y +
										1;
									const p =
										project(
											u,
											v,
											quad,
										);
									agrees &&=
										Math.abs(
											(a *
												x +
												b *
													y +
												c) /
												den -
												p.x,
										) <
											1e-6 &&
										Math.abs(
											(d *
												x +
												e *
													y +
												f) /
												den -
												p.y,
										) <
											1e-6;
								}
						sweep.check(agrees, () =>
							JSON.stringify(quad),
						);
					}
		// rest: three collinear corners
		assert.strictEqual(convex, 6525, 'convex lattice quads');
		sweep.settle(assert, 9 ** 4);
	});

	test('the default inset quad is convex and inside the image', function (assert) {
		const sweep = new Sweep();
		for (let width = 1; width <= 100; width++)
			for (let height = 1; height <= 100; height++) {
				const quad = insetQuad(width, height);
				sweep.check(
					isConvex(quad) &&
						quad.every(
							(p) =>
								p.x > 0 &&
								p.y > 0 &&
								p.x < width &&
								p.y < height,
						),
					() => `${width}x${height}`,
				);
			}
		sweep.settle(assert, 100 * 100);
	});

	test('capped keeps every side within the edge and at least 1, leaves small sizes alone, and is idempotent', function (assert) {
		const sweep = new Sweep();
		const edge = 100;
		for (let width = 1; width <= 300; width++)
			for (let height = 1; height <= 300; height++) {
				const size = { width, height };
				const out = capped(size, edge);
				sweep.check(
					out.width >= 1 &&
						out.height >= 1 &&
						Math.max(
							out.width,
							out.height,
						) ===
							Math.min(
								edge,
								Math.max(
									width,
									height,
								),
							) &&
						(Math.max(width, height) >
							edge ||
							JSON.stringify(out) ===
								JSON.stringify(
									size,
								)) &&
						JSON.stringify(
							capped(out, edge),
						) === JSON.stringify(out),
					() => `${width}x${height}`,
				);
			}
		sweep.settle(assert, 300 * 300);
	});

	test('moving a grab keeps every corner in the image, moves the grabbed corners together, and holds the rest', function (assert) {
		const point = (w: number, h: number) =>
			fc.record({
				x: fc.integer({ min: 0, max: w }),
				y: fc.integer({ min: 0, max: h }),
			});
		const grab: fc.Arbitrary<Grab> = fc.oneof(
			fc.constant({ kind: 'whole' }),
			fc
				.tuple(
					fc.constantFrom(
						'corner' as const,
						'edge' as const,
					),
					fc.integer({ min: 0, max: 3 }),
				)
				.map(([kind, index]) => ({ kind, index })),
		);
		holds(
			assert,
			fc.property(
				fc
					.tuple(
						fc.integer({
							min: 1,
							max: 400,
						}),
						fc.integer({
							min: 1,
							max: 400,
						}),
					)
					.chain(([w, h]) =>
						fc.tuple(
							fc.constant({
								width: w,
								height: h,
							}),
							fc.tuple(
								point(w, h),
								point(w, h),
								point(w, h),
								point(w, h),
							),
						),
					),
				grab,
				fc.record({
					x: fc.integer({ min: -600, max: 600 }),
					y: fc.integer({ min: -600, max: 600 }),
				}),
				([size, quad], g, delta) => {
					const out = moveGrab(
						quad,
						g,
						delta,
						size,
					);
					const moving =
						g.kind === 'whole'
							? [0, 1, 2, 3]
							: g.kind === 'corner'
								? [g.index]
								: [
										g.index,
										(g.index +
											1) %
											4,
									];
					const shift = {
						x:
							out[moving[0]!]!.x -
							quad[moving[0]!]!.x,
						y:
							out[moving[0]!]!.y -
							quad[moving[0]!]!.y,
					};
					const fits = moving.every(
						(i) =>
							quad[i]!.x + delta.x >=
								0 &&
							quad[i]!.x + delta.x <=
								size.width &&
							quad[i]!.y + delta.y >=
								0 &&
							quad[i]!.y + delta.y <=
								size.height,
					);
					return (
						out.every(
							(p) =>
								p.x >= 0 &&
								p.y >= 0 &&
								p.x <=
									size.width &&
								p.y <=
									size.height,
						) &&
						out.every((p, i) =>
							moving.includes(i)
								? p.x -
										quad[
											i
										]!
											.x ===
										shift.x &&
									p.y -
										quad[
											i
										]!
											.y ===
										shift.y
								: p === quad[i],
						) &&
						(!fits ||
							(shift.x === delta.x &&
								shift.y ===
									delta.y))
					);
				},
			),
			500,
		);
	});
});

module('Property | print geometry | pdf stamp', function () {
	test('roman numerals 1 to 3999 are canonical and read back to their value', function (assert) {
		const canonical =
			/^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;
		const digits: Record<string, number> = {
			I: 1,
			V: 5,
			X: 10,
			L: 50,
			C: 100,
			D: 500,
			M: 1000,
		};
		const read = (text: string) =>
			[...text].reduce((total, ch, i) => {
				const value = digits[ch]!;
				return value < (digits[text[i + 1] ?? ''] ?? 0)
					? total - value
					: total + value;
			}, 0);
		const sweep = new Sweep();
		for (let n = 1; n <= 3999; n++) {
			const upper = formatNumeral(n, 'roman-upper');
			sweep.check(
				canonical.test(upper) &&
					read(upper) === n &&
					formatNumeral(n, 'roman-lower') ===
						upper.toLowerCase(),
				() => `${n} -> ${upper}`,
			);
		}
		sweep.settle(assert, 3999);
	});

	test('letter numerals are bijective base 26 and keep the order of their values', function (assert) {
		const read = (text: string) =>
			[...text].reduce(
				(total, ch) =>
					total * 26 + ch.charCodeAt(0) - 96,
				0,
			);
		const sweep = new Sweep();
		let last = '';
		for (let n = 1; n <= 26 + 26 ** 2 + 26 ** 3; n++) {
			const lower = formatNumeral(n, 'alpha-lower');
			sweep.check(
				/^[a-z]+$/.test(lower) &&
					read(lower) === n &&
					formatNumeral(n, 'alpha-upper') ===
						lower.toUpperCase() &&
					(lower.length > last.length ||
						(lower.length === last.length &&
							lower > last)),
				() => `${n} -> ${lower} after ${last}`,
			);
			last = lower;
		}
		sweep.settle(assert, 18278);
	});

	test('a stamp that fits inside the margins is placed inside them, and left and right mirror', function (assert) {
		const sweep = new Sweep();
		let expected = 0;
		for (const pageW of [40, 61])
			for (const pageH of [40, 61])
				for (const margin of [0, 5, 10]) {
					expected +=
						ANCHORS.length *
						(pageW - 2 * margin + 1) *
						(pageH - 2 * margin);
					for (
						let textWidth = 0;
						textWidth <= pageW - 2 * margin;
						textWidth++
					)
						for (
							let fontSize = 1;
							fontSize <=
							pageH - 2 * margin;
							fontSize++
						)
							for (const anchor of ANCHORS) {
								const p =
									placeText(
										pageW,
										pageH,
										textWidth,
										fontSize,
										anchor,
										margin,
									);
								const mirror =
									placeText(
										pageW,
										pageH,
										textWidth,
										fontSize,
										anchor.replace(
											/left|right/,
											(
												side,
											) =>
												side ===
												'left'
													? 'right'
													: 'left',
										) as typeof anchor,
										margin,
									);
								sweep.check(
									p.x >=
										margin &&
										p.x +
											textWidth <=
											pageW -
												margin &&
										p.y >=
											margin &&
										p.y +
											fontSize <=
											pageH -
												margin &&
										near(
											p.x +
												mirror.x,
											pageW -
												textWidth,
										) &&
										p.y ===
											mirror.y,
									() =>
										`page ${pageW}x${pageH} margin ${margin} text ${textWidth} size ${fontSize} ${anchor}`,
								);
							}
				}
		sweep.settle(assert, expected);
	});
});

module('Property | print geometry | pdf page numberer', function () {
	test('with unique starts, the section the list selects for a page is the one that numbers it', function (assert) {
		const sweep = new Sweep();
		for (let count = 1; count <= 8; count++)
			for (const starts of subsets(count))
				for (const reversed of [false, true]) {
					const list = starts.map((from, k) =>
						section(
							from,
							'arabic',
							100 * k + 1,
						),
					);
					if (reversed) list.reverse();
					const labels = resolvePageNumbers(
						list,
						count,
					);
					sweep.check(
						range(1, count).every(
							(page) => {
								const s =
									sectionAt(
										list,
										page,
									);
								return (
									labels[
										page -
											1
									] ===
									(s
										? String(
												s.startAt +
													page -
													s.fromPage,
											)
										: null)
								);
							},
						),
						() =>
							`count ${count} starts ${starts.join(',')} reversed ${reversed}`,
					);
				}
		sweep.settle(assert, 2 * sum(range(1, 8).map((c) => 2 ** c)));
	});

	test.todo(
		'with a repeated start the list selects the section that numbers the page (?ppnSections=2:arabic,2:roman-lower: list arabic, stamp roman)',
		function (assert) {
			const list = [
				section(2, 'arabic'),
				section(2, 'roman-lower'),
			];
			const s = sectionAt(list, 2)!;
			assert.strictEqual(
				formatNumeral(s.startAt, s.style),
				resolvePageNumbers(list, 2)[1],
			);
		},
	);

	test('a clamped start keeps the starts unique, ordered and inside the document; a split adds a free start', function (assert) {
		const sweep = new Sweep();
		for (let count = 1; count <= 8; count++)
			for (const starts of subsets(count)) {
				const ordered: Section[] = starts.map((from) =>
					section(from),
				);
				for (let page = 1; page <= count; page++) {
					const split = splitAt(
						ordered,
						page,
						count,
					);
					const free = range(page, count).find(
						(p) => !starts.includes(p),
					);
					sweep.check(
						free === undefined
							? split === undefined
							: split?.fromPage ===
									free,
						() =>
							`count ${count} starts ${starts.join(',')} split ${page}`,
					);
				}
				ordered.forEach((_, index) => {
					for (
						let value = 0;
						value <= count + 1;
						value++
					) {
						const start = clampStart(
							ordered,
							index,
							value,
							count,
						);
						const next = ordered.map(
							(s, i) =>
								i === index
									? start
									: s.fromPage,
						);
						const room =
							value >
								(index
									? starts[
											index -
												1
										]!
									: 0) &&
							value <
								(starts[
									index +
										1
								] ?? count + 1);
						sweep.check(
							next.every(
								(p, i) =>
									p >=
										1 &&
									p <=
										count &&
									(i ===
										0 ||
										p >
											next[
												i -
													1
											]!),
							) &&
								(!room ||
									start ===
										value),
							() =>
								`count ${count} starts ${starts.join(',')} index ${index} value ${value} -> ${start}`,
						);
					}
				});
			}
		sweep.settle(
			assert,
			sum(
				range(1, 8).map(
					(c) =>
						2 ** c * c +
						(c + 2) * c * 2 ** (c - 1),
				),
			),
		);
	});
});

module('Property | print geometry | pdf pages', function () {
	test('a lo-hi range parses to exactly its pages and anything out of bounds or reversed throws', function (assert) {
		const sweep = new Sweep();
		let expected = 0;
		for (let count = 1; count <= 30; count++) {
			expected += (count + 2) ** 2 + 1;
			for (let lo = 0; lo <= count + 1; lo++)
				for (let hi = 0; hi <= count + 1; hi++) {
					let groups: number[][] | null = null;
					try {
						groups = parsePageRanges(
							`${lo}-${hi}`,
							count,
						);
					} catch {
						groups = null;
					}
					const valid =
						lo >= 1 &&
						hi <= count &&
						lo <= hi;
					sweep.check(
						valid
							? JSON.stringify(
									groups,
								) ===
									JSON.stringify(
										[
											range(
												lo -
													1,
												hi -
													1,
											),
										],
									)
							: groups === null,
						() =>
							`${lo}-${hi} of ${count}: ${JSON.stringify(groups)}`,
					);
				}
			sweep.check(
				JSON.stringify(
					parsePageRanges(
						range(1, count).join(', '),
						count,
					),
				) === JSON.stringify(everyPageAlone(count)) &&
					new Set(
						partNames(
							everyPageAlone(count),
							'doc',
							true,
						),
					).size === count,
				() => `every page alone, ${count}`,
			);
		}
		sweep.settle(assert, expected);
	});

	test('contain fits inside and touches, cover covers and touches, both centred and in proportion; stretch fills', function (assert) {
		const sweep = new Sweep();
		const eps = 1e-9;
		for (let imgW = 1; imgW <= 12; imgW++)
			for (let imgH = 1; imgH <= 12; imgH++)
				for (let areaW = 1; areaW <= 12; areaW++)
					for (
						let areaH = 1;
						areaH <= 12;
						areaH++
					)
						for (const mode of [
							'contain',
							'cover',
							'stretch',
						] as const) {
							const p = fitPlacement(
								imgW,
								imgH,
								areaW,
								areaH,
								mode,
							);
							const touches =
								near(
									p.width,
									areaW,
								) ||
								near(
									p.height,
									areaH,
								);
							const ok =
								mode ===
								'stretch'
									? p.x ===
											0 &&
										p.y ===
											0 &&
										p.width ===
											areaW &&
										p.height ===
											areaH
									: touches &&
										near(
											p.width *
												imgH,
											p.height *
												imgW,
										) &&
										near(
											2 *
												p.x +
												p.width,
											areaW,
										) &&
										near(
											2 *
												p.y +
												p.height,
											areaH,
										) &&
										(mode ===
										'contain'
											? p.width <=
													areaW +
														eps &&
												p.height <=
													areaH +
														eps
											: p.width >=
													areaW -
														eps &&
												p.height >=
													areaH -
														eps);
							sweep.check(
								ok,
								() =>
									`${imgW}x${imgH} in ${areaW}x${areaH} ${mode}`,
							);
						}
		sweep.settle(assert, 12 ** 4 * 3);
	});

	test('a page setup follows the orientation, keeps the paper area, and a matched page is the image plus margins', function (assert) {
		const sweep = new Sweep();
		const ids = [
			...new Set(
				paperSizeGroups.flatMap((g) =>
					g.sizes.map((s) => s.id),
				),
			),
		];
		for (const id of ids)
			for (const orientation of [
				'auto',
				'portrait',
				'landscape',
			] as const)
				for (const [imgW, imgH] of [
					[300, 200],
					[200, 300],
				] as const) {
					const size = findPaperSize(id)!;
					const page = pageSetupPt(
						id,
						orientation,
						imgW,
						imgH,
						0,
					);
					const landscape =
						orientation === 'landscape' ||
						(orientation === 'auto' &&
							imgW > imgH);
					const matched = pageSetupPt(
						MATCH_IMAGE_SIZE,
						orientation,
						imgW,
						imgH,
						7,
					);
					sweep.check(
						(landscape
							? page.width >=
								page.height
							: page.width <=
								page.height) &&
							near(
								page.width *
									page.height,
								size.widthMm *
									size.heightMm *
									PAPER_MM_TO_POINTS **
										2,
							) &&
							matched.width ===
								imgW *
									PX_TO_POINTS +
									14 &&
							matched.height ===
								imgH *
									PX_TO_POINTS +
									14,
						() =>
							`${id} ${orientation} ${imgW}x${imgH}`,
					);
				}
		sweep.settle(assert, ids.length * 3 * 2);
	});
});

module('Property | print geometry | paper sizes', function () {
	const unique = (() => {
		const seen = new Map<string, PaperSize>();
		for (const group of paperSizeGroups)
			for (const size of group.sizes)
				if (!seen.has(size.id)) seen.set(size.id, size);
		return [...seen.values()];
	})();

	test('both modules convert millimetres to points with one factor', function (assert) {
		assert.strictEqual(PAPER_MM_TO_POINTS, MM_TO_POINTS);
		assert.strictEqual(PAPER_MM_TO_POINTS, 72 / 25.4);
	});

	test('every catalogue id resolves to its first entry, and its sides in points match it in either orientation', function (assert) {
		const sweep = new Sweep();
		for (const size of unique)
			for (const [w, h] of [
				[size.widthMm, size.heightMm],
				[size.heightMm, size.widthMm],
			] as const) {
				const first = unique.find(
					(p) =>
						Math.abs(
							p.widthMm -
								Math.min(w, h),
						) *
							MM_TO_POINTS <
							1 &&
						Math.abs(
							p.heightMm -
								Math.max(w, h),
						) *
							MM_TO_POINTS <
							1,
				)!;
				sweep.check(
					findPaperSize(size.id) === size &&
						paperSizeFor(size.id) ===
							size &&
						parseCustomSize(
							size.id,
							0,
							Infinity,
						) === undefined &&
						matchPaperSize(
							w * MM_TO_POINTS,
							h * MM_TO_POINTS,
						) === first.id &&
						size.widthMm > 0 &&
						size.heightMm > 0 &&
						near(
							size.widthIn * 25.4,
							size.widthMm,
							1e-2,
						) &&
						near(
							size.heightIn * 25.4,
							size.heightMm,
							1e-2,
						),
					() => `${size.id} ${w}x${h}`,
				);
			}
		sweep.settle(assert, unique.length * 2);
	});

	test('a custom size id round-trips its sides at two decimals and resolves to itself', function (assert) {
		const side = fc
			.integer({ min: 1000, max: 500000 })
			.map((hundredths) => hundredths / 100);
		holds(
			assert,
			fc.property(side, side, (w, h) => {
				const id = customSizeId(w, h);
				const parsed = parseCustomSize(id);
				return (
					parsed?.widthMm === w &&
					parsed.heightMm === h &&
					paperSizeFor(id)?.id === id &&
					customSizeId(
						parsed.widthMm,
						parsed.heightMm,
					) === id
				);
			}),
			1000,
		);
	});

	test('every eighth of an inch up to 200 formats as a fraction that reads back to its value', function (assert) {
		const glyphs: Record<string, number> = {
			'⅛': 0.125,
			'¼': 0.25,
			'⅜': 0.375,
			'½': 0.5,
			'⅝': 0.625,
			'¾': 0.75,
			'⅞': 0.875,
		};
		const sweep = new Sweep();
		for (let k = 0; k <= 1600; k++) {
			const text = formatFraction(k / 8);
			const found = /^(\d*)(.?)$/u.exec(text);
			const value = found
				? Number(found[1] || 0) +
					(found[2]
						? (glyphs[found[2]] ?? NaN)
						: 0)
				: NaN;
			sweep.check(value === k / 8, () => `${k}/8 -> ${text}`);
		}
		sweep.settle(assert, 1601);
	});
});

module('Property | print geometry | tool modules', function () {
	test('moving an organiser entry within the list is a permutation that lands it at its target', function (assert) {
		const sweep = new Sweep();
		for (let length = 0; length <= 8; length++) {
			const list = range(0, length - 1);
			for (let from = 0; from < length + 2; from++)
				for (let to = 0; to < length; to++) {
					const next = movedItem(list, from, to);
					sweep.check(
						from >= length
							? JSON.stringify(
									next,
								) ===
									JSON.stringify(
										list,
									)
							: next.length ===
									length &&
									next[
										to
									] ===
										from &&
									JSON.stringify(
										next.filter(
											(
												i,
											) =>
												i !==
												from,
										),
									) ===
										JSON.stringify(
											list.filter(
												(
													i,
												) =>
													i !==
													from,
											),
										),
						() =>
							`length ${length} from ${from} to ${to}`,
					);
				}
		}
		sweep.settle(assert, sum(range(0, 8).map((n) => (n + 2) * n)));
	});

	test('a turned page keeps its area, a further quarter turn swaps its sides, and a full turn changes nothing', function (assert) {
		const sweep = new Sweep();
		const size = { width: 3, height: 7 };
		for (let rotation = -720; rotation <= 720; rotation++) {
			const once = turned(size, rotation);
			const quarter = turned(size, rotation + 90);
			sweep.check(
				once.width * once.height === 21 &&
					quarter.width === once.height &&
					quarter.height === once.width &&
					JSON.stringify(
						turned(size, rotation + 360),
					) === JSON.stringify(once),
				() => `${rotation}`,
			);
		}
		sweep.settle(assert, 1441);
	});

	test('splitter tiles per axis: whole tiles plus the trimmed remainder give the image, the remainder under one tile a row', function (assert) {
		const sweep = new Sweep();
		for (let pixels = 1; pixels <= 1000; pixels++)
			for (let n = 1; n <= 20; n++) {
				const image = {
					width: pixels,
					height: 1000 - pixels + 1,
				};
				const tile = tileSize(image, n, n);
				const left = trimmed(image, n, n);
				sweep.check(
					tile.width * n + left.width ===
						image.width &&
						tile.height * n +
							left.height ===
							image.height &&
						left.width >= 0 &&
						left.width < n &&
						left.height >= 0 &&
						left.height < n,
					() => `${pixels} px / ${n}`,
				);
			}
		sweep.settle(assert, 1000 * 20);
	});

	test('splitter cells cover each image pixel at most once, inside the image, labelled row by row', function (assert) {
		const sweep = new Sweep();
		for (let width = 1; width <= 12; width++)
			for (let height = 1; height <= 12; height++)
				for (let rows = 1; rows <= 4; rows++)
					for (let cols = 1; cols <= 4; cols++) {
						const pixels = {
							width,
							height,
						};
						const painted = new Uint8Array(
							width * height,
						);
						const grid = splitCells(
							rows,
							cols,
						);
						let ok = grid.every(
							(c, i) =>
								c.label ===
								`${Math.floor(i / cols) + 1}-${(i % cols) + 1}`,
						);
						for (const c of grid) {
							const r = cellRect(
								c,
								pixels,
								rows,
								cols,
							);
							ok &&= inside(
								r,
								pixels,
							);
							for (
								let y = r.y;
								y <
								r.y + r.height;
								y++
							)
								for (
									let x =
										r.x;
									x <
									r.x +
										r.width;
									x++
								)
									ok &&=
										painted[
											y *
												width +
												x
										]!++ ===
										0;
						}
						const tile = tileSize(
							pixels,
							rows,
							cols,
						);
						sweep.check(
							ok &&
								painted.reduce(
									(
										a,
										b,
									) =>
										a +
										b,
									0,
								) ===
									rows *
										cols *
										tile.width *
										tile.height,
							() =>
								`${width}x${height} in ${rows}x${cols}`,
						);
					}
		sweep.settle(assert, 12 * 12 * 4 * 4);
	});

	test('splitter preview frames sit inside the area, one seam apart, centred', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 20 }),
				fc.integer({ min: 1, max: 20 }),
				fc.integer({ min: 1, max: 500 }),
				fc.integer({ min: 1, max: 500 }),
				fc.integer({ min: 1, max: 2000 }),
				fc.integer({ min: 1, max: 2000 }),
				(rows, cols, tw, th, aw, ah) => {
					const area = { width: aw, height: ah };
					const seam = seamFor(area, rows, cols);
					const out = splitFrames(
						rows,
						cols,
						{ width: tw, height: th },
						seam,
						area,
					);
					const eps = 1e-9 * Math.max(aw, ah);
					const first = out[0]!;
					const last = out[out.length - 1]!;
					return (
						out.length === rows * cols &&
						out.every(
							(f, i) =>
								f.x >= -eps &&
								f.y >= -eps &&
								f.x + f.width <=
									aw +
										eps &&
								f.y +
									f.height <=
									ah +
										eps &&
								(i % cols ===
									0 ||
									near(
										f.x -
											out[
												i -
													1
											]!
												.x -
											out[
												i -
													1
											]!
												.width,
										seam,
									)) &&
								(i < cols ||
									near(
										f.y -
											out[
												i -
													cols
											]!
												.y -
											out[
												i -
													cols
											]!
												.height,
										seam,
									)),
						) &&
						near(
							first.x +
								last.x +
								last.width,
							aw,
						) &&
						near(
							first.y +
								last.y +
								last.height,
							ah,
						)
					);
				},
			),
			1000,
		);
	});

	test('a social crop lies inside the image with a positive size, centred on its point where it has room', function (assert) {
		const sweep = new Sweep();
		const aspects = [
			...new Set(
				platforms.flatMap((p) =>
					p.ratios.map((r) => r.width / r.height),
				),
			),
		];
		for (const aspect of aspects)
			for (let width = 1; width <= 16; width++)
				for (let height = 1; height <= 16; height++)
					for (const cx of [0, width / 2, width])
						for (const cy of [
							0,
							height / 2,
							height,
						])
							for (const fraction of [
								0, 0.05, 0.5, 1,
							]) {
								const pixels = {
									width,
									height,
								};
								const r =
									socialCrop(
										aspect,
										pixels,
										{
											x: cx,
											y: cy,
										},
										fraction,
									);
								const room =
									cx -
										r.width /
											2 >=
										0 &&
									cx +
										r.width /
											2 <=
										width;
								sweep.check(
									inside(
										r,
										pixels,
									) &&
										r.width >=
											1 &&
										r.height >=
											1 &&
										Number.isInteger(
											r.x,
										) &&
										Number.isInteger(
											r.width,
										) &&
										(!room ||
											Math.abs(
												r.x +
													r.width /
														2 -
													cx,
											) <=
												0.5),
									() =>
										`aspect ${aspect} ${width}x${height} centre ${cx},${cy} ${fraction}`,
								);
							}
		sweep.settle(assert, aspects.length * 16 * 16 * 9 * 4);
	});

	test('the pixel picker reads back the pixel whose centre it places', function (assert) {
		const sweep = new Sweep();
		const areas = [
			{ width: 50, height: 50 },
			{ width: 37, height: 91 },
			{ width: 200, height: 30 },
		];
		for (const area of areas)
			for (let width = 1; width <= 10; width++)
				for (let height = 1; height <= 10; height++) {
					const image = { width, height };
					const fit = fitPixels(area, image);
					for (let x = 0; x < width; x++)
						for (
							let y = 0;
							y < height;
							y++
						) {
							const back = pixelAt(
								place(
									{
										x,
										y,
									},
									fit,
									image,
								),
								fit,
								image,
							);
							sweep.check(
								back.x === x &&
									back.y ===
										y,
								() =>
									`area ${JSON.stringify(area)} image ${width}x${height} pixel ${x},${y}`,
							);
						}
				}
		sweep.settle(assert, 3 * triangle(10) ** 2);
	});

	test('px and rem convert there and back, a nudge never goes negative, and a formatted value reads back', function (assert) {
		holds(
			assert,
			fc.property(
				fc.double({ min: 0, max: 1e6, noNaN: true }),
				fc.integer({ min: 1, max: 48 }),
				fc.boolean(),
				fc.constantFrom(-1 as const, 1 as const),
				(value, base, remToPixel, direction) => {
					const there = convert(
						value,
						base,
						remToPixel,
					)!;
					const back = convert(
						there,
						base,
						!remToPixel,
					)!;
					const text = formatRem(value);
					const read = parseRem(
						`${text} px`,
						'px',
					)!;
					const step = parseRem(
						nudgedRem(
							value,
							direction,
							remToPixel,
						),
						'px',
					)!;
					return (
						near(back, value, 1e-12) &&
						Math.abs(read - value) <=
							5e-5 *
								Math.max(
									1,
									value,
								) &&
						step >= 0 &&
						convert(
							-1,
							base,
							remToPixel,
						) === undefined
					);
				},
			),
			1000,
		);
	});
});

module('Property | print geometry | masks and svg', function () {
	test('mask shapes: every family has its variants under unique ids, and the default exists', function (assert) {
		const ids = MASK_SHAPES.map((s) => s.id);
		assert.strictEqual(new Set(ids).size, ids.length, 'unique ids');
		assert.strictEqual(MASK_SHAPES.length, MASK_COLUMNS * VARIANTS);
		assert.deepEqual(
			[...ids].sort(),
			MASK_FAMILIES.flatMap((f) =>
				range(1, VARIANTS).map((i) => `${f}-${i}`),
			).sort(),
		);
		assert.true(MASK_SHAPES.includes(DEFAULT_MASK));
	});

	test.todo(
		'every mask path stays inside its 0 to 100 viewbox (puddle-5 reaches 100.02)',
		function (assert) {
			const outside = MASK_SHAPES.filter((s) =>
				(s.d.match(/-?\d*\.?\d+/g) ?? []).some(
					(n) => Number(n) < 0 || Number(n) > 100,
				),
			).map((s) => s.id);
			assert.deepEqual(outside, []);
		},
	);

	(typeof DOMParser === 'undefined' ? test.skip : test)(
		'a pinned svg has its longest side at the edge and keeps its proportions; a sized one pins to itself again, an unsized one gains only its viewBox',
		function (assert) {
			const sweep = new Sweep();
			const sizeOf = (svg: string) => {
				const root = new DOMParser().parseFromString(
					svg,
					'image/svg+xml',
				).documentElement;
				return [
					Number(root.getAttribute('width')),
					Number(root.getAttribute('height')),
					root.getAttribute('viewBox'),
				] as const;
			};
			for (const w of [1, 3, 64, 1000])
				for (const h of [1, 7, 512])
					for (const form of [
						'viewBox',
						'px',
						'bare',
					]) {
						const attrs =
							form === 'viewBox'
								? `viewBox="0 0 ${w} ${h}" width="10%"`
								: form === 'px'
									? `width="${w}px" height="${h}"`
									: '';
						const svg = `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><rect width="1" height="1"/></svg>`;
						const once = pinSvgSize(
							svg,
							256,
						)!;
						const [pw, ph] = sizeOf(once);
						const [sw, sh] =
							form === 'bare'
								? [1, 1]
								: [w, h];
						const twice = pinSvgSize(
							once,
							256,
						)!;
						const [tw, th, box] =
							sizeOf(twice);
						sweep.check(
							near(
								Math.max(
									pw,
									ph,
								),
								256,
							) &&
								near(
									pw * sh,
									ph * sw,
								) &&
								(form === 'bare'
									? tw ===
											pw &&
										th ===
											ph &&
										box ===
											'0 0 256 256'
									: twice ===
										once),
							() =>
								`${form} ${w}x${h} -> ${pw}x${ph}`,
						);
					}
			assert.strictEqual(pinSvgSize('<svg', 256), null);
			sweep.settle(assert, 4 * 3 * 3);
		},
	);
});
