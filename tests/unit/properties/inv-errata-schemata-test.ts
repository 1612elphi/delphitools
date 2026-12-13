import { module, test } from 'qunit';
import fc from 'fast-check';
import { PDFDocument, StandardFonts, type PDFPage } from 'pdf-lib';
import { holds, holdsAsync } from '../../helpers/property';
import {
	addRotation,
	applyMatrix,
	blankPage,
	boxAt,
	contentBox,
	cropFromDisplayed,
	displayedToUnrotated,
	displayedToUser,
	flipAnchor,
	flipPage,
	multiply,
	pageSize,
	rotateAnchor,
	rotatePage,
	sourceToDisplayed,
	tileTransform,
	unrotatedToDisplayed,
	type Anchor,
	type ErrataPage,
	type Matrix,
	type PageObject,
	type Rotation,
} from 'delphitools-v2/lib/errata/doc-model';
import {
	deletePages,
	duplicatePages,
	flipPages,
	insertBlank,
	movePage,
	movePages,
	rotatePages,
} from 'delphitools-v2/lib/errata/page-ops';
import { store } from 'delphitools-v2/lib/errata/store';
import {
	dropRedactions,
	intersects,
	redactBoxes,
	redactIds,
	redactObject,
	type Box,
} from 'delphitools-v2/lib/errata/redact';
import { fieldRotation } from 'delphitools-v2/lib/errata/fields';
import {
	newComment,
	readComments,
	writeComments,
} from 'delphitools-v2/lib/errata/comments';
import type { FieldObject } from 'delphitools-v2/lib/errata/doc-model';
import { tokenise } from 'delphitools-v2/lib/errata/content/tokens';
import {
	readPageContent,
	type Box as ItemBox,
	type PageContent,
} from 'delphitools-v2/lib/errata/content/interpret';
import { rewriteStream } from 'delphitools-v2/lib/errata/content/rewrite';
import { docToRtf, rtfToDoc } from 'delphitools-v2/lib/errata/write/rtf';
import {
	resolveChar,
	resolvePara,
} from 'delphitools-v2/lib/errata/write/styles';
import type {
	CharProps,
	FamilyId,
	ParaProps,
	Paragraph,
	StyleId,
	WriteDoc,
} from 'delphitools-v2/lib/errata/write/types';
import { FORMATS, canonical } from 'delphitools-v2/lib/schemata/format-names';
import {
	extensionMismatch,
	extensionOf,
	identityOf,
	kindOf,
	type Identity,
} from 'delphitools-v2/lib/schemata/identify-core';
import {
	CONVERSIONS,
	conversionsFor,
	type Conversion,
} from 'delphitools-v2/lib/schemata/convert';
import { MAX_STEPS, routesFor } from 'delphitools-v2/lib/schemata/routes';
import { numbered, outputName } from 'delphitools-v2/lib/schemata/shared';
import {
	detect,
	parseAss,
	writeAss,
} from 'delphitools-v2/lib/schemata/data-text';
import {
	FONT_MIMES,
	detectDocument,
	detectFont,
	detectModel,
} from 'delphitools-v2/lib/schemata/detect';

function strings(alphabet: readonly string[], max: number): string[] {
	const all = [''];
	let level = [''];
	for (let n = 1; n <= max; n++) {
		level = level.flatMap((s) => alphabet.map((c) => s + c));
		all.push(...level);
	}
	return all;
}
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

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

const show = (value: unknown) =>
	JSON.stringify(value, (_, v: unknown) =>
		v instanceof Set ? [...(v as Set<unknown>)] : v,
	);
const sameIds = (a: readonly { id: string }[], b: readonly { id: string }[]) =>
	a.length === b.length && a.every((p, i) => p === b[i]);
const subsets = <T>(items: readonly T[]): T[][] =>
	Array.from({ length: 1 << items.length }, (_, mask) =>
		items.filter((_, i) => mask & (1 << i)),
	);

const ROTATIONS: Rotation[] = [0, 90, 180, 270];
const MAX_PAGES = 6;
const objectAt = (cx: number, cy: number, id: string): PageObject => ({
	...boxAt({ x: cx - 1, y: cy - 1, width: 2, height: 2 }),
	id,
	kind: 'redact',
});
const pagesOf = (n: number): ErrataPage[] =>
	Array.from({ length: n }, (_, i) => ({
		...blankPage(10 + i, 20 + 2 * i),
		id: `p${i}`,
		objects: [objectAt(1, 2, `p${i}a`), objectAt(3, 4, `p${i}b`)],
	}));
function selections() {
	const all: { pages: ErrataPage[]; ids: Set<string> }[] = [];
	for (let n = 0; n <= MAX_PAGES; n++) {
		const pages = pagesOf(n);
		for (const picked of subsets(pages)) {
			const ids = new Set(picked.map((p) => p.id));
			all.push(
				{ pages, ids },
				{ pages, ids: new Set([...ids, 'absent']) },
			);
		}
	}
	return all;
}
// twice sum of 2^n
const SELECTIONS = 2 * (2 ** (MAX_PAGES + 1) - 1);

const ANCHORS = ['top', 'middle', 'bottom'].flatMap((v) =>
	['left', 'center', 'right'].map((h) => `${v}-${h}` as Anchor),
);
const TURNS = Array.from({ length: 17 }, (_, i) => i - 8);
const FLIPS = [
	{},
	{ flipX: true },
	{ flipY: true },
	{ flipX: true, flipY: true },
];

function gridPages(): ErrataPage[] {
	const all: ErrataPage[] = [];
	for (const baseRotation of ROTATIONS)
		for (const rotation of ROTATIONS)
			for (const flip of FLIPS)
				for (const crop of [
					null,
					{ x: 1, y: 2, width: 3, height: 4 },
				])
					all.push({
						...blankPage(5, 7),
						id: 'p',
						baseRotation,
						rotation,
						crop,
						...flip,
					});
	return all;
}
const sameObjects = (a: PageObject[], b: PageObject[]) =>
	a.length === b.length &&
	a.every(
		(o, i) =>
			o.cx === b[i]!.cx &&
			o.cy === b[i]!.cy &&
			(((o.angle - b[i]!.angle) % 360) + 360) % 360 === 0,
	);

module('Property | errata and schemata invariants', function () {
	test('movePages keeps every page exactly once, the selection together, both orders: exhaustive(0..6 pages x every id subset +- an unknown id x to in -1..n+1)', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const { pages, ids } of selections())
			for (let to = -1; to <= pages.length + 1; to++) {
				count++;
				const out = movePages(pages, ids, to);
				const picked = pages.filter((p) =>
					ids.has(p.id),
				);
				const rest = pages.filter(
					(p) => !ids.has(p.id),
				);
				const at = picked.length
					? out.indexOf(picked[0]!)
					: 0;
				sweep.check(
					out.length === pages.length &&
						pages.every(
							(p) =>
								out.filter(
									(o) =>
										o ===
										p,
								).length === 1,
						) &&
						sameIds(
							out.filter((p) =>
								ids.has(p.id),
							),
							picked,
						) &&
						sameIds(
							out.filter(
								(p) =>
									!ids.has(
										p.id,
									),
							),
							rest,
						) &&
						picked.every(
							(p, i) =>
								out[at + i] ===
								p,
						) &&
						(to < 0 ||
							!picked.length ||
							at ===
								pages
									.slice(
										0,
										to,
									)
									.filter(
										(
											p,
										) =>
											!ids.has(
												p.id,
											),
									)
									.length),
					() =>
						show({
							n: pages.length,
							ids,
							to,
							out: out.map(
								(p) => p.id,
							),
						}),
				);
			}
		sweep.settle(assert, count);
	});

	test('deletePages removes exactly the selection and never the last page: exhaustive(0..6 pages x every id subset +- an unknown id)', function (assert) {
		const sweep = new Sweep();
		for (const { pages, ids } of selections()) {
			const out = deletePages(pages, ids);
			const rest = pages.filter((p) => !ids.has(p.id));
			sweep.check(
				sameIds(out, rest.length ? rest : pages) &&
					out !== pages &&
					(pages.length === 0 || out.length > 0),
				() => show({ n: pages.length, ids }),
			);
		}
		sweep.settle(assert, SELECTIONS);
	});

	test('duplicatePages keeps every page once and follows each selected page with a copy under fresh ids: exhaustive(0..6 pages x every id subset +- an unknown id)', function (assert) {
		const sweep = new Sweep();
		const blank = (p: ErrataPage) => ({
			...p,
			id: '',
			objects: p.objects.map((o) => ({ ...o, id: '' })),
		});
		for (const { pages, ids } of selections()) {
			const out = duplicatePages(pages, ids);
			const picked = pages.filter((p) => ids.has(p.id));
			const all = out.flatMap((p) => [
				p.id,
				...p.objects.map((o) => o.id),
			]);
			sweep.check(
				out.length === pages.length + picked.length &&
					sameIds(
						out.filter((p) =>
							pages.includes(p),
						),
						pages,
					) &&
					picked.every((p) => {
						const copy =
							out[out.indexOf(p) + 1];
						return (
							copy !== undefined &&
							!pages.includes(copy) &&
							copy.edits ===
								p.edits &&
							show(blank(copy)) ===
								show(blank(p))
						);
					}) &&
					new Set(all).size === all.length,
				() =>
					show({
						n: pages.length,
						ids,
						out: out.map((p) => p.id),
					}),
			);
		}
		sweep.settle(assert, SELECTIONS);
	});

	test('insertBlank adds one empty page after the last selected page, sized like its neighbour: exhaustive(0..6 pages x every id subset +- an unknown id)', function (assert) {
		const sweep = new Sweep();
		for (const { pages, ids } of selections()) {
			const out = insertBlank(pages, ids);
			const last = pages.findLastIndex((p) => ids.has(p.id));
			const at = last === -1 ? pages.length : last + 1;
			const added = out[at]!;
			const like = pages[at - 1] ?? pages[at];
			sweep.check(
				out.length === pages.length + 1 &&
					sameIds(
						out.filter((p) =>
							pages.includes(p),
						),
						pages,
					) &&
					!pages.includes(added) &&
					added.objects.length === 0 &&
					!pages.some((p) => p.id === added.id) &&
					show(pageSize(added)) ===
						show(
							like
								? pageSize(like)
								: {
										width: 595.28,
										height: 841.89,
									},
						),
				() =>
					show({
						n: pages.length,
						ids,
						out: out.map((p) => p.id),
					}),
			);
		}
		sweep.settle(assert, SELECTIONS);
	});

	test('rotatePages and flipPages change only the selected pages and keep order and ids: exhaustive(0..6 pages x every id subset +- an unknown id x 2 turns and 2 axes)', function (assert) {
		const sweep = new Sweep();
		for (const { pages, ids } of selections())
			for (const out of [
				rotatePages(pages, ids, 1),
				rotatePages(pages, ids, -1),
				flipPages(pages, ids, 'horizontal'),
				flipPages(pages, ids, 'vertical'),
			])
				sweep.check(
					out.length === pages.length &&
						out.every(
							(p, i) =>
								p.id ===
									pages[
										i
									]!.id &&
								p.objects
									.length ===
									pages[
										i
									]!
										.objects
										.length &&
								(ids.has(p.id)
									? p !==
										pages[
											i
										]
									: p ===
										pages[
											i
										]),
						),
					() => show({ n: pages.length, ids }),
				);
		sweep.settle(assert, 4 * SELECTIONS);
	});

	test('movePage puts the page in the target slot, keeps every page once, and one undo restores: exhaustive(1..6 pages x every from and to)', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let n = 1; n <= MAX_PAGES; n++)
			for (let from = 0; from < n; from++)
				for (let to = 0; to < n; to++) {
					count++;
					const pages = pagesOf(n);
					const moving = pages[from]!;
					store.setDoc({ name: 't', pages });
					movePage(`p${from}`, `p${to}`);
					const out = store.getSnapshot()!.pages;
					let ok =
						out.length === n &&
						out[to] === moving &&
						sameIds(
							out.filter(
								(p) =>
									p !==
									moving,
							),
							pages.filter(
								(p) =>
									p !==
									moving,
							),
						);
					if (from !== to) {
						store.undo();
						ok &&= sameIds(
							store.getSnapshot()!
								.pages,
							pages,
						);
					}
					sweep.check(ok, () =>
						show({
							n,
							from,
							to,
							out: out.map(
								(p) => p.id,
							),
						}),
					);
				}
		store.setDoc(null);
		sweep.settle(assert, count);
	});

	test('addRotation stays in the four rotations and adds modulo 360: exhaustive(4 rotations x quarter turns -8..8 squared)', function (assert) {
		const sweep = new Sweep();
		for (const a of ROTATIONS)
			for (const s of TURNS)
				for (const t of TURNS) {
					const once = addRotation(a, s * 90);
					sweep.check(
						ROTATIONS.includes(once) &&
							once ===
								(((a + s * 90) %
									360) +
									360) %
									360 &&
							addRotation(
								once,
								t * 90,
							) ===
								addRotation(
									a,
									(s +
										t) *
										90,
								),
						() => `${a} ${s} ${t}`,
					);
				}
		sweep.settle(assert, 4 * 17 * 17);
	});

	test('rotateAnchor is a bijection and an action of quarter turns: exhaustive(9 anchors x turns -8..8 squared)', function (assert) {
		const sweep = new Sweep();
		for (const s of TURNS) {
			const image = new Set(
				ANCHORS.map((a) => rotateAnchor(a, s)),
			);
			for (const a of ANCHORS)
				for (const t of TURNS)
					sweep.check(
						image.size === 9 &&
							rotateAnchor(
								rotateAnchor(
									a,
									s,
								),
								t,
							) ===
								rotateAnchor(
									a,
									s + t,
								) &&
							(s % 4 !== 0 ||
								rotateAnchor(
									a,
									s,
								) === a),
						() => `${a} ${s} ${t}`,
					);
		}
		sweep.settle(assert, 17 * 9 * 17);
	});

	test('flipAnchor is its own inverse: exhaustive(9 anchors x 4 flip states)', function (assert) {
		const sweep = new Sweep();
		for (const a of ANCHORS)
			for (const flip of FLIPS) {
				const page = { ...blankPage(3, 4), ...flip };
				sweep.check(
					ANCHORS.includes(flipAnchor(a, page)) &&
						flipAnchor(
							flipAnchor(a, page),
							page,
						) === a,
					() => `${a} ${show(flip)}`,
				);
			}
		sweep.settle(assert, 36);
	});

	test('displayedToUnrotated and unrotatedToDisplayed are inverse bijections of the page box: exhaustive(4 rotations x sizes 1..6 squared x every integer point)', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const r of ROTATIONS)
			for (let w = 1; w <= 6; w++)
				for (let h = 1; h <= 6; h++) {
					const [dw, dh] =
						r % 180 ? [h, w] : [w, h];
					for (let x = 0; x <= w; x++)
						for (let y = 0; y <= h; y++) {
							count++;
							const d =
								unrotatedToDisplayed(
									x,
									y,
									r,
									w,
									h,
								);
							const back =
								displayedToUnrotated(
									d.x,
									d.y,
									r,
									w,
									h,
								);
							const u =
								displayedToUser(
									d.x,
									d.y,
									r,
									w,
									h,
								);
							sweep.check(
								d.x >= 0 &&
									d.x <=
										dw &&
									d.y >=
										0 &&
									d.y <=
										dh &&
									back.x ===
										x &&
									back.y ===
										y &&
									u.x ===
										x &&
									u.y ===
										h -
											y,
								() =>
									`${r} ${w} ${h} ${x} ${y}`,
							);
						}
					for (let x = 0; x <= dw; x++)
						for (let y = 0; y <= dh; y++) {
							count++;
							const u =
								displayedToUnrotated(
									x,
									y,
									r,
									w,
									h,
								);
							const d =
								unrotatedToDisplayed(
									u.x,
									u.y,
									r,
									w,
									h,
								);
							sweep.check(
								d.x === x &&
									d.y ===
										y,
								() =>
									`${r} ${w} ${h} ${x} ${y} back`,
							);
						}
				}
		sweep.settle(assert, count);
	});

	test('tileTransform agrees with sourceToDisplayed: exhaustive(16 rotations x 4 flips x crop or none x integer points of 5 by 7)', function (assert) {
		const sweep = new Sweep();
		const region = { x: 1, y: 1, width: 2, height: 2 };
		for (const page of gridPages()) {
			const m = tileTransform(page, region, 2);
			for (let x = 0; x <= 5; x++)
				for (let y = 0; y <= 7; y++) {
					const d = sourceToDisplayed(page, x, y);
					const t = applyMatrix(m, x, y);
					sweep.check(
						t.x === (d.x - region.x) * 2 &&
							t.y ===
								(d.y -
									region.y) *
									2,
						() =>
							show({
								page,
								x,
								y,
								d,
								t,
							}),
					);
				}
		}
		sweep.settle(assert, 128 * 6 * 8);
	});

	test('cropFromDisplayed of the whole page is the whole source, and content corners land on the page: exhaustive(16 rotations x 4 flips x crop or none)', function (assert) {
		const sweep = new Sweep();
		for (const page of gridPages()) {
			const size = pageSize(page);
			const box = contentBox(page);
			const uncropped = { ...page, crop: null };
			const corners = [
				sourceToDisplayed(page, box.x, box.y),
				sourceToDisplayed(
					page,
					box.x + box.width,
					box.y + box.height,
				),
			];
			sweep.check(
				show(
					cropFromDisplayed(uncropped, {
						x: 0,
						y: 0,
						...pageSize(uncropped),
					}),
				) ===
					show({
						x: 0,
						y: 0,
						width: 5,
						height: 7,
					}) &&
					corners.every(
						(d) =>
							d.x >= 0 &&
							d.x <= size.width &&
							d.y >= 0 &&
							d.y <= size.height,
					),
				() => show(page),
			);
		}
		sweep.settle(assert, 128);
	});

	test('rotatePage: a turn and its opposite, and four turns, restore page and objects; a turn swaps the size and keeps objects on the page: exhaustive(16 rotations x 4 flips x crop or none x an object at every integer point)', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const base of gridPages()) {
			const size = pageSize(base);
			for (let x = 0; x <= size.width; x++)
				for (let y = 0; y <= size.height; y++) {
					count++;
					const page = {
						...base,
						objects: [
							{
								...objectAt(
									x,
									y,
									'o',
								),
								angle: 30,
							},
						],
					};
					const ok = ([1, -1] as const).every(
						(turn) => {
							const once = rotatePage(
								page,
								turn,
							);
							const o =
								once
									.objects[0]!;
							const back = rotatePage(
								once,
								turn === 1
									? -1
									: 1,
							);
							let four = page;
							for (
								let i = 0;
								i < 4;
								i++
							)
								four =
									rotatePage(
										four,
										turn,
									);
							return (
								show(
									pageSize(
										once,
									),
								) ===
									show({
										width: size.height,
										height: size.width,
									}) &&
								o.cx >= 0 &&
								o.cx <=
									size.height &&
								o.cy >= 0 &&
								o.cy <=
									size.width &&
								back.rotation ===
									page.rotation &&
								sameObjects(
									back.objects,
									page.objects,
								) &&
								four.rotation ===
									page.rotation &&
								sameObjects(
									four.objects,
									page.objects,
								)
							);
						},
					);
					sweep.check(ok, () =>
						show({ base, x, y }),
					);
				}
		}
		sweep.settle(assert, count);
	});

	test('flipPage is its own inverse, keeps the size, keeps objects on the page and mirrors the content: exhaustive(16 rotations x 4 flips x crop or none x 2 axes x an object at every integer point)', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const base of gridPages()) {
			const size = pageSize(base);
			for (const axis of ['horizontal', 'vertical'] as const)
				for (let x = 0; x <= size.width; x++)
					for (let y = 0; y <= size.height; y++) {
						count++;
						const page = {
							...base,
							objects: [
								{
									...objectAt(
										x,
										y,
										'o',
									),
									angle: 30,
								},
							],
						};
						const once = flipPage(
							page,
							axis,
						);
						const o = once.objects[0]!;
						const back = flipPage(
							once,
							axis,
						);
						const before =
							sourceToDisplayed(
								page,
								1,
								2,
							);
						const after = sourceToDisplayed(
							once,
							1,
							2,
						);
						sweep.check(
							show(pageSize(once)) ===
								show(size) &&
								o.cx >= 0 &&
								o.cx <=
									size.width &&
								o.cy >= 0 &&
								o.cy <=
									size.height &&
								!!back.flipX ===
									!!page.flipX &&
								!!back.flipY ===
									!!page.flipY &&
								sameObjects(
									back.objects,
									page.objects,
								) &&
								(axis ===
								'horizontal'
									? after.x ===
											size.width -
												before.x &&
										after.y ===
											before.y
									: after.y ===
											size.height -
												before.y &&
										after.x ===
											before.x),
							() =>
								show({
									base,
									axis,
									x,
									y,
								}),
						);
					}
		}
		sweep.settle(assert, count);
	});

	test('multiply composes: applying m after n is applying multiply(m, n): exhaustive(matrix pairs over {-1,0,1}^6 x 4 points)', function (assert) {
		const values = [-1, 0, 1];
		const matrices: Matrix[] = [];
		for (const a of values)
			for (const b of values)
				for (const c of values)
					for (const d of values)
						for (const e of values)
							for (const f of values)
								matrices.push([
									a,
									b,
									c,
									d,
									e,
									f,
								]);
		const points = [
			[0, 0],
			[1, 0],
			[0, 1],
			[2, 3],
		] as const;
		let cases = 0;
		let failure: string | null = null;
		// plain loop: 2.1m cases
		for (const m of matrices)
			for (const n of matrices) {
				const mn = multiply(m, n);
				for (const [x, y] of points) {
					cases++;
					const inner = applyMatrix(n, x, y);
					const a = applyMatrix(
						m,
						inner.x,
						inner.y,
					);
					const b = applyMatrix(mn, x, y);
					if (
						(a.x !== b.x || a.y !== b.y) &&
						failure === null
					)
						failure = show({ m, n, x, y });
				}
			}
		assert.strictEqual(failure, null, 'no counterexample');
		assert.strictEqual(cases, 729 * 729 * 4, 'domain size');
	});

	test('intersects is symmetric and true exactly when the open boxes share a point: exhaustive(box pairs with integer corners 0..4)', function (assert) {
		const sweep = new Sweep();
		const spans: [number, number][] = [];
		for (let a = 0; a <= 4; a++)
			for (let b = a + 1; b <= 4; b++) spans.push([a, b]);
		const boxes: Box[] = spans.flatMap(([x0, x1]) =>
			spans.map(([y0, y1]): Box => [x0, y0, x1, y1]),
		);
		const overlap = (
			a0: number,
			a1: number,
			b0: number,
			b1: number,
		) => Math.max(a0, b0) < Math.min(a1, b1);
		for (const a of boxes)
			for (const b of boxes) {
				const hit = intersects(a, b);
				sweep.check(
					hit === intersects(b, a) &&
						hit ===
							(overlap(
								a[0],
								a[2],
								b[0],
								b[2],
							) &&
								overlap(
									a[1],
									a[3],
									b[1],
									b[3],
								)),
					() => show({ a, b }),
				);
			}
		sweep.settle(assert, 100 * 100);
	});

	test('redactBoxes gives one box per redaction, the tight bound of its turned corners: exhaustive(angles 0..345 by 15 x w,h 1..4 x scales {-2,-1,0.5,1,2} squared)', function (assert) {
		const sweep = new Sweep();
		const scales = [-2, -1, 0.5, 1, 2];
		const eps = 1e-9;
		for (let angle = 0; angle < 360; angle += 15)
			for (let w = 1; w <= 4; w++)
				for (let h = 1; h <= 4; h++)
					for (const scaleX of scales)
						for (const scaleY of scales) {
							const o = {
								...redactObject(
									{
										x: 10,
										y: 20,
										width: w,
										height: h,
									},
								),
								angle,
								scaleX,
								scaleY,
							};
							const shape: PageObject =
								{
									...o,
									kind: 'shape',
									shape: 'rect',
									colour: '#000000',
									strokeWidth: 1,
								};
							const boxes =
								redactBoxes({
									...blankPage(
										100,
										100,
									),
									objects: [
										o,
										shape,
									],
								});
							const t =
								(angle *
									Math.PI) /
								180;
							const corners = [
								[-1, -1],
								[1, -1],
								[1, 1],
								[-1, 1],
							].map(([sx, sy]) => {
								const px =
									(sx! *
										w *
										scaleX) /
									2;
								const py =
									(sy! *
										h *
										scaleY) /
									2;
								return [
									o.cx +
										px *
											Math.cos(
												t,
											) -
										py *
											Math.sin(
												t,
											),
									o.cy +
										px *
											Math.sin(
												t,
											) +
										py *
											Math.cos(
												t,
											),
								] as const;
							});
							const xs = corners.map(
								(c) => c[0],
							);
							const ys = corners.map(
								(c) => c[1],
							);
							const [x0, y0, x1, y1] =
								boxes[0] ?? [
									NaN,
									NaN,
									NaN,
									NaN,
								];
							sweep.check(
								boxes.length ===
									1 &&
									Math.abs(
										Math.min(
											...xs,
										) -
											x0,
									) <
										eps &&
									Math.abs(
										Math.max(
											...xs,
										) -
											x1,
									) <
										eps &&
									Math.abs(
										Math.min(
											...ys,
										) -
											y0,
									) <
										eps &&
									Math.abs(
										Math.max(
											...ys,
										) -
											y1,
									) < eps,
								() =>
									show({
										o,
										boxes,
									}),
							);
						}
		sweep.settle(assert, 24 * 16 * 25);
	});

	test('dropRedactions leaves exactly the kept redactions and every other object: exhaustive(every subset of 4 redactions on 2 pages and an unknown id)', function (assert) {
		const sweep = new Sweep();
		const ids = ['r0', 'r1', 'r2', 'r3'];
		for (const keep of subsets([...ids, 'absent'])) {
			const pages = [0, 1].map((i): ErrataPage => ({
				...blankPage(10, 10),
				id: `p${i}`,
				objects: [
					objectAt(1, 1, `r${2 * i}`),
					{
						...objectAt(2, 2, `s${i}`),
						kind: 'shape',
						shape: 'rect',
						colour: '#000000',
						strokeWidth: 1,
					},
					objectAt(3, 3, `r${2 * i + 1}`),
				],
			}));
			store.setDoc({ name: 't', pages });
			dropRedactions(new Set(keep));
			const doc = store.getSnapshot();
			sweep.check(
				show([...redactIds(doc)]) ===
					show(
						ids.filter((id) =>
							keep.includes(id),
						),
					) &&
					show(
						doc!.pages.flatMap((p) =>
							p.objects
								.filter(
									(o) =>
										o.kind !==
										'redact',
								)
								.map(
									(o) =>
										o.id,
								),
						),
					) === show(['s0', 's1']),
				() => show(keep),
			);
		}
		store.setDoc(null);
		sweep.settle(assert, 32);
	});

	test('fieldRotation is one of the four rotations and undoes the page turn for an upright field: exhaustive(16 page rotations x field angles -720..720 by 90)', function (assert) {
		const sweep = new Sweep();
		for (const baseRotation of ROTATIONS)
			for (const rotation of ROTATIONS)
				for (
					let angle = -720;
					angle <= 720;
					angle += 90
				) {
					const page = {
						...blankPage(5, 7),
						baseRotation,
						rotation,
					};
					const r = fieldRotation(page, {
						angle,
					} as FieldObject);
					sweep.check(
						ROTATIONS.includes(r) &&
							(r +
								angle -
								baseRotation -
								rotation) %
								360 ===
								0,
						() =>
							`${baseRotation} ${rotation} ${angle} -> ${r}`,
					);
				}
		sweep.settle(assert, 16 * 17);
	});

	test('tokenise ends on every input and gives ops with ascending, disjoint byte ranges inside the stream: exhaustive(every byte string of length 0..2)', function (assert) {
		let cases = 0;
		let failure: string | null = null;
		const ranged = (bytes: Uint8Array) => {
			cases++;
			let at = 0;
			for (const op of tokenise(bytes)) {
				if (
					!(
						op.start >= at &&
						op.end > op.start &&
						op.end <= bytes.length &&
						op.op.length > 0
					) &&
					failure === null
				)
					failure = `${show([...bytes])} op ${op.op} ${op.start}..${op.end} after ${at}`;
				at = op.end;
			}
		};
		ranged(new Uint8Array());
		for (let a = 0; a < 256; a++) {
			ranged(Uint8Array.of(a));
			for (let b = 0; b < 256; b++)
				ranged(Uint8Array.of(a, b));
		}
		assert.strictEqual(failure, null, 'no counterexample');
		assert.strictEqual(cases, 1 + 256 + 256 * 256, 'domain size');
	});

	test('hex strings and literal string escapes read as the bytes PDF 32000-1 7.3.4 gives: exhaustive(256 bytes as hex, 16 odd digits, 512 octal escapes, 256 escaped bytes)', function (assert) {
		const sweep = new Sweep();
		const bytesOf = (s: string) =>
			Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
		const str = (bytes: Uint8Array) => {
			const ops = tokenise(bytes);
			const arg =
				ops.length === 1 &&
				ops[0]!.op === 'Tj' &&
				ops[0]!.args.length === 1
					? ops[0]!.args[0]!
					: null;
			return arg?.t === 'str' ? [...arg.v] : null;
		};
		const reads = (source: string, want: number[]) =>
			show(str(bytesOf(`${source} Tj`))) === show(want);
		for (let b = 0; b < 256; b++) {
			const hex = b.toString(16).padStart(2, '0');
			sweep.check(
				reads(`<${hex}>`, [b]) &&
					reads(`<${hex.toUpperCase()}>`, [b]) &&
					reads(`< ${hex[0]} ${hex[1]} >`, [b]),
				() => hex,
			);
		}
		for (let d = 0; d < 16; d++)
			sweep.check(
				reads(`<${d.toString(16)}>`, [d * 16]),
				() => `odd ${d}`,
			);
		for (let v = 0; v < 512; v++)
			sweep.check(
				reads(`(\\${v.toString(8).padStart(3, '0')})`, [
					v & 0xff,
				]),
				() => `octal ${v}`,
			);
		const named: Record<string, number> = {
			n: 0x0a,
			r: 0x0d,
			t: 0x09,
			b: 0x08,
			f: 0x0c,
		};
		for (let b = 0; b < 256; b++) {
			const c = String.fromCharCode(b);
			const want =
				named[c] !== undefined
					? [named[c]]
					: b === 0x0a || b === 0x0d
						? []
						: b >= 0x30 && b <= 0x37
							? [b - 0x30]
							: [b];
			sweep.check(
				show(
					str(
						Uint8Array.of(
							0x28,
							0x5c,
							b,
							0x29,
							0x20,
							0x54,
							0x6a,
						),
					),
				) === show(want),
				() => `escape ${b}`,
			);
		}
		sweep.settle(assert, 256 + 16 + 512 + 256);
	});

	test('rewriteStream: moving an item shifts only it, deleting one removes only it, retyping a run keeps the others in place: property', async function (assert) {
		const pdf = await PDFDocument.create();
		const helvetica = await pdf.embedFont(StandardFonts.Helvetica);
		pdf.addPage([400, 300]).drawText('x', {
			x: 1,
			y: 1,
			size: 12,
			font: helvetica,
		});
		const page: PDFPage = (
			await PDFDocument.load(await pdf.save())
		).getPage(0);
		const first = readPageContent(page).items[0]!;
		const font = first.kind === 'text' ? first.fontRes : '';
		const read = (source: string): PageContent =>
			readPageContent(
				page,
				new Map([
					[
						'',
						Uint8Array.from(source, (c) =>
							c.charCodeAt(0),
						),
					],
				]),
			);
		const near = (a: number, b: number) => Math.abs(a - b) <= 0.02;
		const boxNear = (a: ItemBox, b: ItemBox, dx = 0, dy = 0) =>
			near(a.x0 + dx, b.x0) &&
			near(a.y0 + dy, b.y0) &&
			near(a.x1 + dx, b.x1) &&
			near(a.y1 + dy, b.y1);
		const int = (min: number, max: number) =>
			fc.integer({ min, max });
		const word = fc.stringMatching(/^[a-z ]{1,4}$/);
		const textOp = fc.oneof(
			{ weight: 5, arbitrary: word.map((w) => `(${w}) Tj`) },
			{
				weight: 2,
				arbitrary: fc
					.tuple(word, int(-300, 300), word)
					.map(
						([a, n, b]) =>
							`[(${a}) ${n} (${b})] TJ`,
					),
			},
			{ weight: 2, arbitrary: word.map((w) => `(${w}) '`) },
			{
				weight: 2,
				arbitrary: fc
					.tuple(int(0, 3), int(0, 3), word)
					.map(
						([a, b, w]) =>
							`${a} ${b} (${w}) "`,
					),
			},
			{
				weight: 2,
				arbitrary: fc
					.tuple(int(-40, 40), int(-40, 40))
					.map(([x, y]) => `${x} ${y} Td`),
			},
			{
				weight: 1,
				arbitrary: fc
					.tuple(int(-40, 40), int(-40, 40))
					.map(([x, y]) => `${x} ${y} TD`),
			},
			{
				weight: 1,
				arbitrary: fc
					.tuple(
						fc.constantFrom(
							'1 0 0 1',
							'2 0 0 2',
							'0 1 -1 0',
							'1 0 0 -1',
							'-1 0 0 1',
							'1 1 -1 1',
						),
						int(0, 200),
						int(0, 200),
					)
					.map(
						([m, x, y]) =>
							`${m} ${x} ${y} Tm`,
					),
			},
			{ weight: 1, arbitrary: fc.constant('T*') },
			{
				weight: 1,
				arbitrary: int(0, 20).map((n) => `${n} TL`),
			},
			{
				weight: 1,
				arbitrary: int(0, 3).map((n) => `${n} Tc`),
			},
			{
				weight: 1,
				arbitrary: int(0, 3).map((n) => `${n} Tw`),
			},
			{
				weight: 1,
				arbitrary: fc
					.constantFrom(50, 100, 150)
					.map((n) => `${n} Tz`),
			},
			{
				weight: 1,
				arbitrary: int(-5, 5).map((n) => `${n} Ts`),
			},
			{
				weight: 1,
				arbitrary: int(6, 24).map(
					(n) => `/${font} ${n} Tf`,
				),
			},
		);
		const block = fc.oneof(
			{
				weight: 4,
				arbitrary: fc
					.array(textOp, {
						minLength: 1,
						maxLength: 8,
					})
					.map(
						(ops) =>
							`BT /${font} 12 Tf ${ops.join(' ')} ET`,
					),
			},
			{
				weight: 1,
				arbitrary: fc
					.tuple(
						int(0, 200),
						int(0, 200),
						int(1, 50),
						int(1, 50),
					)
					.map(
						([x, y, w, h]) =>
							`${x} ${y} ${w} ${h} re f`,
					),
			},
			{
				weight: 1,
				arbitrary: fc
					.tuple(
						fc.constantFrom(
							'1 0 0 1',
							'2 0 0 2',
							'0 1 -1 0',
							'1 0 0 -1',
						),
						int(0, 50),
						int(0, 50),
					)
					.map(
						([m, x, y]) =>
							`${m} ${x} ${y} cm`,
					),
			},
		);
		const stream = fc
			.array(block, { minLength: 1, maxLength: 4 })
			.map((b) => `q ${b.join('\n')} Q`);
		holds(
			assert,
			fc.property(
				stream,
				fc.nat(),
				int(-30, 30),
				int(-30, 30),
				word,
				(source, pick, dx, dy, w) => {
					const before = read(source);
					if (!before.items.length) return;
					const k = pick % before.items.length;
					const item = before.items[k]!;
					const edit = {
						stream: '',
						from: item.from,
						to: item.to,
					};
					const moved = read(
						String.fromCharCode(
							...rewriteStream(
								before,
								before.items,
								{
									...edit,
									kind: 'move',
									dx,
									dy,
								},
							),
						),
					);
					if (
						moved.items.length !==
							before.items.length ||
						!moved.items.every((a, i) =>
							boxNear(
								before.items[i]!
									.bbox,
								a.bbox,
								i === k
									? dx
									: 0,
								i === k
									? dy
									: 0,
							),
						)
					)
						throw new Error(
							`move item ${k} of ${source}`,
						);
					const rest = before.items.filter(
						(_, i) => i !== k,
					);
					const deleted = read(
						String.fromCharCode(
							...rewriteStream(
								before,
								before.items,
								{
									...edit,
									kind: 'delete',
								},
							),
						),
					);
					if (
						deleted.items.length !==
							rest.length ||
						!deleted.items.every((a, i) =>
							boxNear(
								rest[i]!.bbox,
								a.bbox,
							),
						)
					)
						throw new Error(
							`delete item ${k} of ${source}`,
						);
					if (item.kind !== 'text') return;
					const retyped = read(
						String.fromCharCode(
							...rewriteStream(
								before,
								before.items,
								{
									...edit,
									kind: 'text',
									text: w,
									codes: [
										...w,
									].map(
										(
											c,
										) =>
											c.charCodeAt(
												0,
											),
									),
								},
							),
						),
					);
					if (
						retyped.items.length !==
							before.items.length ||
						!retyped.items.every((a, i) => {
							const b =
								before.items[
									i
								]!;
							return i === k
								? a.kind ===
										'text' &&
										a.text ===
											w
								: (a.kind !==
										'text' ||
										b.kind !==
											'text' ||
										a.text ===
											b.text) &&
										boxNear(
											b.bbox,
											a.bbox,
										);
						})
					)
						throw new Error(
							`retype item ${k} of ${source}`,
						);
				},
			),
			200,
		);
	});

	test('writeComments then readComments keeps the text, author, date and position of every note on every turned page: property', async function (assert) {
		const unit = fc.double({ min: 0, max: 1, noNaN: true });
		const note = fc.record({
			fx: unit,
			fy: unit,
			text: fc.string({ unit: 'grapheme', maxLength: 12 }),
			author: fc.string({ unit: 'grapheme', maxLength: 6 }),
			// pdf dates: whole seconds
			seconds: fc.integer({ min: 0, max: 4_102_444_800 }),
		});
		await holdsAsync(
			assert,
			fc.asyncProperty(
				fc.constantFrom(...ROTATIONS),
				fc.constantFrom(...ROTATIONS),
				fc.integer({ min: 50, max: 900 }),
				fc.integer({ min: 50, max: 900 }),
				fc.array(note, { maxLength: 3 }),
				async (baseRotation, rotation, w, h, notes) => {
					const pdf = await PDFDocument.create();
					const pdfPage = pdf.addPage([w, h]);
					const base: ErrataPage = {
						...blankPage(w, h),
						sourceIndex: 0,
						baseRotation,
						rotation,
					};
					const size = pageSize(base);
					const objects = notes.map((n) => ({
						...newComment(
							n.fx * size.width,
							n.fy * size.height,
							n.author,
						),
						text: n.text,
						date: new Date(
							n.seconds * 1000,
						).toISOString(),
					}));
					const page = { ...base, objects };
					writeComments(pdfPage, page);
					const read = readComments(
						(
							await PDFDocument.load(
								await pdf.save(),
							)
						).getPage(0),
						page,
					);
					return (
						read.length ===
							objects.length &&
						read.every((a, i) => {
							const o = objects[i]!;
							return (
								a.text ===
									o.text &&
								a.author ===
									o.author &&
								a.date ===
									o.date &&
								Math.abs(
									a.cx -
										o.cx,
								) <= 0.01 &&
								Math.abs(
									a.cy -
										o.cy,
								) <= 0.01
							);
						})
					);
				},
			),
			200,
		);
	});

	test('writeAss then parseAss keeps every cue time, past ten hours too: property', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(
					fc.tuple(
						fc.integer({
							min: 0,
							max: 99 * 360_000,
						}),
						fc.integer({
							min: 0,
							max: 360_000,
						}),
					),
					{ minLength: 1, maxLength: 5 },
				),
				(spans) => {
					const cues = spans.map(
						([start, length]) => ({
							start: start * 10,
							end:
								(start +
									length) *
								10,
							text: 'a',
						}),
					);
					const back = parseAss(writeAss(cues));
					return (
						back.length === cues.length &&
						back.every(
							(c, i) =>
								c.start ===
									cues[i]!
										.start &&
								c.end ===
									cues[i]!
										.end,
						)
					);
				},
			),
		);
	});

	test.todo(
		'docToRtf then rtfToDoc keeps a tab in a paragraph (counterexample: "\\t" comes back as four spaces)',
		function (assert) {
			const doc = rtfToDoc('{\\rtf1 a\\par}', 'n');
			const p = doc.blocks[0] as Paragraph;
			const back = rtfToDoc(
				docToRtf({
					...doc,
					blocks: [
						{
							...p,
							runs: [
								{
									...p
										.runs[0]!,
									text: '\t',
								},
							],
						},
					],
				}),
				'n',
			);
			assert.strictEqual(
				(back.blocks[0] as Paragraph).runs
					.map((r) => r.text)
					.join(''),
				'\t',
			);
		},
	);

	test('identityOf is total and canonical on every format: exhaustive(every key of FORMATS)', function (assert) {
		const sweep = new Sweep();
		const kinds = ['image', 'audio', 'video', 'text', 'binary'];
		const mimes = Object.keys(FORMATS);
		for (const mime of mimes) {
			const identity = identityOf(mime);
			const [label, short, extension = ''] = FORMATS[mime]!;
			sweep.check(
				canonical(mime) === mime &&
					identity.mime === mime &&
					identity.label === label &&
					identity.short === short &&
					identity.extension === extension &&
					kinds.includes(identity.kind) &&
					identity.kind === kindOf(mime) &&
					show(identityOf(mime)) ===
						show(identity),
				() => mime,
			);
		}
		sweep.settle(assert, mimes.length);
	});

	test('a file named with an extension of its own format is never a mismatch: exhaustive(every format and extension of FORMATS, lower and upper case)', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (const [mime, [, , ...extensions]] of Object.entries(
			FORMATS,
		))
			for (const extension of extensions)
				for (const name of [
					`a.${extension}`,
					`A.B.${extension.toUpperCase()}`,
				]) {
					count++;
					sweep.check(
						extensionOf(name) ===
							extension &&
							!extensionMismatch(
								name,
								mime,
							),
						() => `${name} as ${mime}`,
					);
				}
		sweep.settle(assert, count);
	});

	test('every route chains from the input to its output through accepting steps, in 2..MAX_STEPS steps, never repeating a type or reaching a direct target: exhaustive(every key of FORMATS, the whole registry)', function (assert) {
		const sweep = new Sweep();
		const mimes = Object.keys(FORMATS);
		for (const mime of mimes) {
			const identity = identityOf(mime);
			const direct = conversionsFor(identity);
			const offered = new Set(
				direct.map((c) => c.output?.mime ?? c.id),
			);
			const found = routesFor(identity, direct);
			const targets = new Set<string>();
			let previous: Conversion | null = null;
			let failure: string | null = null;
			for (const route of found) {
				const steps = route.steps ?? [];
				let at: Identity = identity;
				const seen = [mime];
				let ok =
					steps.length >= 2 &&
					steps.length <= MAX_STEPS &&
					direct.includes(steps[0]!) &&
					steps.every(
						(s) =>
							CONVERSIONS.includes(
								s,
							) &&
							s.output &&
							!s.inspection,
					);
				for (const step of steps) {
					ok &&= step.accepts(at);
					at = identityOf(
						step.output?.mime ?? '',
					);
					ok &&= !seen.includes(at.mime);
					seen.push(at.mime);
				}
				const last = steps.at(-1);
				ok &&=
					route.output === last?.output &&
					route.ext === last?.ext &&
					route.accepts === steps[0]?.accepts &&
					!offered.has(at.mime) &&
					!targets.has(at.mime) &&
					(!previous ||
						(previous.steps ?? []).length <=
							steps.length);
				targets.add(at.mime);
				previous = route;
				if (!ok && failure === null)
					failure = `${mime}: ${route.id}`;
			}
			sweep.check(
				failure === null &&
					show(
						routesFor(identity, direct).map(
							(r) => r.id,
						),
					) === show(found.map((r) => r.id)),
				() =>
					failure ??
					`${mime} differs on the second call`,
			);
		}
		sweep.settle(assert, mimes.length);
	});

	test('outputName keeps the stem and ends in the extension, for every extension the registry writes: exhaustive(every conversion ext x 8 input names)', function (assert) {
		const sweep = new Sweep();
		const names: Record<string, string> = {
			a: 'a',
			'a.b': 'a',
			'.a': '.a',
			'a.b.c': 'a.b',
			'': '',
			'a.': 'a',
			'..': '.',
			'a b.TXT': 'a b',
		};
		const exts = new Set(CONVERSIONS.map((c) => c.ext));
		for (const ext of exts)
			for (const [name, stem] of Object.entries(names))
				sweep.check(
					ext.length > 0 &&
						outputName(name, ext) ===
							`${stem}.${ext}`,
					() =>
						`${show(name)} ${ext} -> ${outputName(name, ext)}`,
				);
		sweep.settle(assert, exts.size * 8);
	});

	test('docToRtf then rtfToDoc keeps the text of a paragraph without a tab: exhaustive(every text of 0..3 symbols over 13 characters RTF treats specially)', function (assert) {
		const sweep = new Sweep();
		const template = rtfToDoc('{\\rtf1 a\\par end\\par}', 'n');
		const [p, q] = template.blocks as [Paragraph, Paragraph];
		const withText = (
			para: Paragraph,
			text: string,
		): Paragraph => ({
			...para,
			runs: [{ ...para.runs[0]!, text }],
		});
		const special = [
			'a',
			' ',
			'\\',
			'{',
			'}',
			';',
			"'",
			'-',
			'é',
			'€',
			'😀',
			'\u00a0',
			'\u2028',
		];
		const all = strings(special, 3);
		for (const s of all) {
			const back = rtfToDoc(
				docToRtf({
					...template,
					blocks: [
						withText(p, s),
						withText(q, 'end'),
					],
				}),
				'n',
			);
			const texts = back.blocks.map((b) =>
				b.kind === 'para'
					? b.runs.map((r) => r.text).join('')
					: null,
			);
			sweep.check(
				show(texts) === show([s, 'end']),
				() => `${show(s)} came back as ${show(texts)}`,
			);
		}
		sweep.settle(assert, all.length);
	});

	test('docToRtf then rtfToDoc keeps the text and the resolved character and paragraph formatting of every paragraph: property', function (assert) {
		const families: FamilyId[] = [
			'source-serif-4',
			'inter',
			'jost',
			'oswald',
			'ibm-plex-mono',
			'cmu-serif',
			'cmu-sans',
			'cmu-typewriter',
		];
		const styles: StyleId[] = [
			'title',
			'h1',
			'h2',
			'h3',
			'body',
			'quote',
			'caption',
			'note',
		];
		const colour = fc
			.integer({ min: 0, max: 0xffffff })
			.map((n) => `#${n.toString(16).padStart(6, '0')}`);
		const charProps: fc.Arbitrary<CharProps> = fc.record(
			{
				font: fc.constantFrom(...families),
				size: fc
					.integer({ min: 2, max: 144 })
					.map((n) => n / 2),
				bold: fc.boolean(),
				italic: fc.boolean(),
				underline: fc.boolean(),
				strike: fc.boolean(),
				script: fc.constantFrom(
					'super' as const,
					'sub' as const,
				),
				colour,
				highlight: colour,
			},
			{ requiredKeys: [] },
		);
		const paraProps: fc.Arbitrary<ParaProps> = fc.record(
			{
				align: fc.constantFrom(
					'left' as const,
					'centre' as const,
					'right' as const,
					'justify' as const,
				),
				spaceBefore: fc.integer({ min: 0, max: 100 }),
				spaceAfter: fc.integer({ min: 0, max: 100 }),
				indent: fc.integer({ min: 0, max: 100 }),
				firstLine: fc.integer({ min: -20, max: 50 }),
				lineSpacing: fc.constantFrom(1, 1.15, 1.5, 2),
			},
			{ requiredKeys: [] },
		);
		const paragraph: fc.Arbitrary<Paragraph> = fc
			.tuple(
				fc.constantFrom(...styles),
				paraProps,
				fc.array(
					fc.tuple(
						fc.stringMatching(
							/^[a-z]{1,4}$/,
						),
						charProps,
					),
					{ minLength: 1, maxLength: 3 },
				),
			)
			.map(([style, props, runs]) => ({
				kind: 'para',
				id: 'p',
				style,
				props,
				runs: runs.map(([text, p]) => ({
					text,
					props: p,
				})),
				dir: 'ltr',
			}));
		const setup = rtfToDoc('{\\rtf1 a\\par}', 'n').setup;
		const flat = (doc: WriteDoc) =>
			doc.blocks.flatMap((b) =>
				b.kind === 'para'
					? [
							...b.runs.flatMap((r) =>
								[...r.text].map(
									(c) =>
										show(
											[
												c,
												resolveChar(
													b.style,
													r.props,
												),
											],
										),
								),
							),
							show([
								b.style,
								resolvePara(
									b.style,
									b.props,
								),
							]),
						]
					: [],
			);
		holds(
			assert,
			fc.property(
				fc.array(paragraph, {
					minLength: 1,
					maxLength: 3,
				}),
				(blocks) => {
					const doc: WriteDoc = {
						version: 1,
						name: 'n',
						setup,
						blocks,
					};
					return (
						show(
							flat(
								rtfToDoc(
									docToRtf(
										doc,
									),
									'n',
								),
							),
						) === show(flat(doc))
					);
				},
			),
			500,
		);
	});

	test('detectFont names a font only for its magic number, and sfnt only with 1..255 tables: exhaustive(5 magic numbers x every value of bytes 4-5, every head of 0..2 bytes, every 4-byte head over 6 magic letters)', function (assert) {
		let cases = 0;
		let failure: string | null = null;
		const fail = (ok: boolean, describe: () => string) => {
			cases++;
			if (!ok && failure === null) failure = describe();
		};
		const magics: Record<string, string> = {
			'\0\x01\0\0': 'font/ttf',
			true: 'font/ttf',
			OTTO: 'font/otf',
			wOFF: 'font/woff',
			wOF2: 'font/woff2',
		};
		for (const [magic, mime] of Object.entries(magics)) {
			const head = new Uint8Array(6);
			head.set(latin1(magic));
			const sfnt = mime === 'font/ttf' || mime === 'font/otf';
			for (let tables = 0; tables < 65536; tables++) {
				head[4] = tables >> 8;
				head[5] = tables & 0xff;
				const got = detectFont(head);
				fail(
					got ===
						(!sfnt ||
						(tables > 0 && tables < 256)
							? mime
							: null),
					() =>
						`${show(magic)} ${tables} -> ${got}`,
				);
			}
		}
		fail(detectFont(new Uint8Array()) === null, () => 'empty');
		for (let a = 0; a < 256; a++) {
			fail(
				detectFont(Uint8Array.of(a)) === null,
				() => `${a}`,
			);
			for (let b = 0; b < 256; b++)
				fail(
					detectFont(Uint8Array.of(a, b)) ===
						null,
					() => `${a} ${b}`,
				);
		}
		const letters = strings([...'OTwF2\0'], 4);
		for (const s of letters) {
			const got = detectFont(latin1(s));
			fail(
				got === null ||
					(FONT_MIMES.includes(got) &&
						s in magics &&
						got !== 'font/otf'),
				() => show(s),
			);
		}
		assert.strictEqual(failure, null, 'no counterexample');
		assert.strictEqual(
			cases,
			5 * 65536 + 1 + 256 + 256 * 256 + letters.length,
			'domain size',
		);
	});

	const DETECT_ALPHABET = [
		'{',
		'[',
		'<',
		'"',
		':',
		',',
		'\n',
		'-',
		'a',
		'1',
		' ',
		'#',
		'=',
		';',
	];
	const files = new Map<number, File>();
	const fileOf = (size: number) => {
		let file = files.get(size);
		if (!file)
			files.set(
				size,
				(file = new File(
					[new Uint8Array(size)],
					'a.txt',
				)),
			);
		return file;
	};

	test('data-text detect is total and deterministic, names only text formats, and leaves every type but text/plain alone: exhaustive(every text of 0..4 symbols over 14 structural characters x whole or cut x 3 reported types)', function (assert) {
		const sweep = new Sweep();
		const results = [
			'text/vtt',
			'application/x-subrip',
			'text/x-ass',
			'application/json',
			'application/xml',
			'application/toml',
			'application/yaml',
			'text/csv',
		];
		const encoder = new TextEncoder();
		const all = strings(DETECT_ALPHABET, 4);
		for (const s of all) {
			const head = encoder.encode(s);
			for (const file of [
				fileOf(head.length),
				fileOf(head.length + 1),
			]) {
				const got = detect(head, file, 'text/plain');
				sweep.check(
					(got === null ||
						(results.includes(got) &&
							got in FORMATS)) &&
						detect(
							head,
							file,
							'text/plain',
						) === got &&
						detect(
							head,
							file,
							'application/json',
						) === null &&
						detect(
							head,
							file,
							'text/html',
						) === null,
					() => `${show(s)} -> ${got}`,
				);
			}
		}
		sweep.settle(assert, 2 * all.length);
	});

	test('detectDocument and detectModel are total and deterministic and name only known formats: exhaustive(every text of 0..4 symbols over 14 structural characters x 4 reported types)', function (assert) {
		const sweep = new Sweep();
		const encoder = new TextEncoder();
		const all = strings(DETECT_ALPHABET, 4);
		for (const s of all) {
			const head = encoder.encode(s);
			const file = fileOf(head.length);
			for (const reported of [
				'text/plain',
				'text/html',
				'application/json',
				'application/zip',
			]) {
				const document = detectDocument(
					head,
					file,
					reported,
				);
				const model = detectModel(head, file, reported);
				sweep.check(
					(document === null ||
						document in FORMATS) &&
						(model === null ||
							model in FORMATS) &&
						detectDocument(
							head,
							file,
							reported,
						) === document &&
						detectModel(
							head,
							file,
							reported,
						) === model,
					() =>
						`${show(s)} ${reported} -> ${document} ${model}`,
				);
			}
		}
		sweep.settle(assert, 4 * all.length);
	});

	test('numbered names of one batch have one length and sort in index order: exhaustive(every count 1..2000 x every index)', function (assert) {
		let cases = 0;
		let failure: string | null = null;
		for (let total = 1; total <= 2000; total++) {
			const length = `frame-${total}.png`.length;
			let previous = '';
			for (let i = 0; i < total; i++) {
				cases++;
				const name = numbered(
					'frame-',
					i,
					total,
					'png',
				);
				if (
					!(
						name.length === length &&
						name > previous
					) &&
					failure === null
				)
					failure = `${i} of ${total}: ${name}`;
				previous = name;
			}
		}
		assert.strictEqual(failure, null, 'no counterexample');
		assert.strictEqual(cases, (2000 * 2001) / 2, 'domain size');
	});
});
