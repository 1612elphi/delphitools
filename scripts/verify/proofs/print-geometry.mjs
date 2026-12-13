// usage: bun scripts/verify/proofs/print-geometry.mjs
// too slow for qunit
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
} from '../../../app/lib/imposition.ts';
import { creases } from '../../../app/components/tools/imposer/sheet.ts';
import {
	customSizeId,
	paperSizeFor,
	parseCustomSize,
} from '../../../app/lib/paper-sizes.ts';
import { dragEdges } from '../../../app/lib/crop-rect.ts';
import {
	cellRect,
	cells,
	tileSize,
} from '../../../app/components/tools/image-splitter/split.ts';
import {
	crop,
	platforms,
} from '../../../app/components/tools/social-cropper/crop.ts';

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

const inside = (r, area) =>
	r.x >= 0 &&
	r.y >= 0 &&
	r.x + r.width <= area.width &&
	r.y + r.height <= area.height;

const variant = (id, rows, cols, config = {}) => ({ id, rows, cols, config });
const variants = [
	variant('saddle-stitch', 1, 2),
	variant('perfect-bind', 1, 2, { signaturePages: 16 }),
	variant('step-and-repeat', 1, 2),
	variant('four-up-booklet', 2, 2),
	...[2, 4, 6, 8, 9].map((nUp) =>
		variant('gang-run', ...GANG_RUN_GRIDS[nUp], { nUp }),
	),
	...[
		[1, 1],
		[3, 2],
		[4, 3],
	].map(([rows, cols]) =>
		variant('custom-nup', rows, cols, { customGrid: [rows, cols] }),
	),
];

function sides(v, n, config) {
	const result = getLayoutById(v.id).calculate(n, {
		...DEFAULT_IMPOSITION_CONFIG,
		layoutId: v.id,
		...v.config,
		...config,
	});
	return result.sheets.flatMap((sheet) => [sheet.front, sheet.back]);
}

function tiles(v, n, config, width, height) {
	const eps = 1e-9;
	const { marginMm: margin, gutterMm: gutter } = config;
	const usable =
		(width - 2 * margin - gutter * (v.cols - 1)) *
		(height - 2 * margin - gutter * (v.rows - 1));
	const folds = creases(v.id, width, height);
	const length = 10 / MM_TO_POINTS;
	const crosses = (line, c) =>
		Math.max(line.x1, line.x2) > c.x + eps &&
		Math.min(line.x1, line.x2) < c.x + c.width - eps &&
		Math.max(line.y1, line.y2) > c.y + eps &&
		Math.min(line.y1, line.y2) < c.y + c.height - eps;
	return sides(v, n, config).every((side) => {
		const marks = cropMarks(side);
		return (
			side.length === v.rows * v.cols &&
			side.every(
				(c) =>
					c.width > 0 &&
					c.height > 0 &&
					c.x >= -eps &&
					c.y >= -eps &&
					c.x + c.width <= width + eps &&
					c.y + c.height <= height + eps,
			) &&
			side.every((a, i) =>
				side.every(
					(b, k) =>
						k <= i ||
						a.x + a.width <= b.x + eps ||
						b.x + b.width <= a.x + eps ||
						a.y + a.height <= b.y + eps ||
						b.y + b.height <= a.y + eps,
				),
			) &&
			near(
				side.reduce((s, c) => s + c.width * c.height, 0),
				usable,
			) &&
			marks.length === 4 * (v.rows + v.cols) &&
			marks.every(
				(m) =>
					near(
						Math.abs(m.x2 - m.x1) + Math.abs(m.y2 - m.y1),
						length,
					) &&
					(m.x1 === m.x2 || m.y1 === m.y2) &&
					!side.some((c) => crosses(m, c)),
			) &&
			!folds.some((fold) => side.some((c) => crosses(fold, c)))
		);
	});
}

function mirrors(v, n, config, width) {
	const ltr = sides(v, n, { ...config, rtl: false });
	const rtl = sides(v, n, { ...config, rtl: true });
	if (!DIRECTION_AWARE_LAYOUTS.has(v.id))
		return JSON.stringify(ltr) === JSON.stringify(rtl);
	return ltr.every((side, s) =>
		side.every((p, i) => {
			const q = rtl[s][i];
			return (
				near(q.x, width - p.x - p.width) &&
				JSON.stringify({ ...q, x: 0 }) ===
					JSON.stringify({ ...p, x: 0 })
			);
		}),
	);
}

claim(
	'cells tile the usable sheet, marks and folds clear, rtl mirrors',
	'12 layouts x n {1,7,16} x 8 papers x 2 orientations x 3 flips x margin {0,5,20} x gutter {0,2,10} x creep {0,2}',
	() => {
		let count = 0;
		for (const v of variants)
			for (const n of [1, 7, 16])
				for (const paperSize of PAPER_SIZES)
					for (const orientation of ['portrait', 'landscape'])
						for (const duplexFlip of [
							undefined,
							'long-edge',
							'short-edge',
						])
							for (const marginMm of [0, 5, 20])
								for (const gutterMm of [0, 2, 10])
									for (const creepMm of [0, 2]) {
										const config = {
											paperSize,
											orientation,
											duplexFlip,
											marginMm,
											gutterMm,
											creepMm,
										};
										const width = effectiveSheetW(
											paperSize,
											orientation,
										);
										const height = effectiveSheetH(
											paperSize,
											orientation,
										);
										must(
											tiles(v, n, config, width, height) &&
												mirrors(v, n, config, width),
											v.id,
											v.config,
											n,
											{ ...config, paperSize: paperSize.id },
										);
										count++;
									}
		must(count === 12 * 3 * 8 * 2 * 3 * 3 * 3 * 2, 'domain size', count);
		return count;
	},
);

claim(
	'custom size ids round-trip each side at two decimals and resolve to themselves',
	'every hundredth 10.00..5000.00 as width and as height, the other side 297',
	() => {
		let count = 0;
		for (let hundredths = 1000; hundredths <= 500000; hundredths++) {
			const side = hundredths / 100;
			for (const [w, h] of [
				[side, 297],
				[297, side],
			]) {
				const id = customSizeId(w, h);
				const parsed = parseCustomSize(id);
				must(
					parsed?.widthMm === w &&
						parsed.heightMm === h &&
						paperSizeFor(id)?.id === id,
					id,
					parsed,
				);
				count++;
			}
		}
		must(count === 2 * 499001, 'domain size', count);
		return count;
	},
);

claim(
	'dragging edges keeps a crop of at least 8 px inside an image of at least 8 px',
	'images {8,9,12}^2 x every integer crop with sides >= 8 x 8 legal edge sets x every integer target in the image',
	() => {
		const grabs = [];
		for (let mask = 1; mask < 16; mask++) {
			const edges = {
				left: !!(mask & 1),
				top: !!(mask & 2),
				right: !!(mask & 4),
				bottom: !!(mask & 8),
			};
			if (!(edges.left && edges.right) && !(edges.top && edges.bottom))
				grabs.push(edges);
		}
		let count = 0;
		for (const W of [8, 9, 12])
			for (const H of [8, 9, 12])
				for (let x = 0; x + 8 <= W; x++)
					for (let w = 8; x + w <= W; w++)
						for (let y = 0; y + 8 <= H; y++)
							for (let h = 8; y + h <= H; h++)
								for (const edges of grabs)
									for (let tx = 0; tx <= W; tx++)
										for (let ty = 0; ty <= H; ty++) {
											const next = dragEdges(
												{ x, y, width: w, height: h },
												edges,
												{ x: tx, y: ty },
											);
											must(
												inside(next, { width: W, height: H }),
												{ W, H, x, y, w, h },
												edges,
												{ tx, ty },
												next,
											);
											count++;
										}
		must(count === 8 * (9 + 30 + 195) ** 2, 'domain size', count);
		return count;
	},
);

claim(
	'splitter cells tile: inside, no pixel twice, covered area rows x cols x tile, labels row by row',
	'image 1..40 x 1..40 x rows 1..8 x cols 1..8',
	() => {
		let count = 0;
		for (let width = 1; width <= 40; width++)
			for (let height = 1; height <= 40; height++)
				for (let rows = 1; rows <= 8; rows++)
					for (let cols = 1; cols <= 8; cols++) {
						const pixels = { width, height };
						const painted = new Uint8Array(width * height);
						let covered = 0;
						cells(rows, cols).forEach((c, i) => {
							must(
								c.label ===
									`${Math.floor(i / cols) + 1}-${(i % cols) + 1}`,
								c,
								i,
							);
							const r = cellRect(c, pixels, rows, cols);
							must(inside(r, pixels), pixels, rows, cols, r);
							for (let y = r.y; y < r.y + r.height; y++)
								for (let x = r.x; x < r.x + r.width; x++) {
									must(
										painted[y * width + x]++ === 0,
										pixels,
										rows,
										cols,
										{ x, y },
									);
									covered++;
								}
						});
						const tile = tileSize(pixels, rows, cols);
						must(
							covered === rows * cols * tile.width * tile.height,
							pixels,
							rows,
							cols,
						);
						count++;
					}
		must(count === 40 * 40 * 8 * 8, 'domain size', count);
		return count;
	},
);

claim(
	'social crops lie inside the image in whole pixels, centred on their point where there is room',
	'every platform aspect x image 1..60 x 1..60 x centres {0, mid, end}^2 x fractions {0, 0.05, 0.5, 1}',
	() => {
		const aspects = [
			...new Set(
				platforms.flatMap((p) => p.ratios.map((r) => r.width / r.height)),
			),
		];
		let count = 0;
		for (const aspect of aspects)
			for (let width = 1; width <= 60; width++)
				for (let height = 1; height <= 60; height++)
					for (const cx of [0, width / 2, width])
						for (const cy of [0, height / 2, height])
							for (const fraction of [0, 0.05, 0.5, 1]) {
								const pixels = { width, height };
								const r = crop(aspect, pixels, { x: cx, y: cy }, fraction);
								const room =
									cx - r.width / 2 >= 0 && cx + r.width / 2 <= width;
								must(
									inside(r, pixels) &&
										r.width >= 1 &&
										r.height >= 1 &&
										Number.isInteger(r.x) &&
										Number.isInteger(r.y) &&
										Number.isInteger(r.width) &&
										Number.isInteger(r.height) &&
										(!room || Math.abs(r.x + r.width / 2 - cx) <= 0.5),
									{ aspect, width, height, cx, cy, fraction },
									r,
								);
								count++;
							}
		must(count === aspects.length * 60 * 60 * 36, 'domain size', count);
		return count;
	},
);

console.log(failures ? `FAILURES (${failures})` : 'ALL PASS');
process.exit(failures ? 1 : 0);
