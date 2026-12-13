import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { createHistoryStore } from 'delphitools-v2/lib/history-store';
import { resizeArtboardReflow } from 'delphitools-v2/lib/substrata/artboard-ops';
import {
	DEFAULT_ARTBOARD,
	createEmptyDoc,
	createRasterLayer,
	identityTransform,
	type GroupLayer,
	type Layer,
} from 'delphitools-v2/lib/substrata/doc-model';
import {
	getSnapshot,
	setDoc,
	undo,
} from 'delphitools-v2/lib/substrata/doc-store';
import { freehandOptions } from 'delphitools-v2/lib/substrata/draw-shape';
import { leafLayers } from 'delphitools-v2/lib/substrata/layer-tree';
import { renameProject } from 'delphitools-v2/lib/substrata/projects';
import { sharePanels } from 'delphitools-v2/lib/substrata/rail-share';
import { floodMask, rectMask } from 'delphitools-v2/lib/substrata/select-mask';
import type { PiecesSettings } from 'delphitools-v2/lib/substrata/tool-settings';
import {
	clampToCap,
	workingRasterCap,
} from 'delphitools-v2/lib/substrata/webgl-limits';
import { Point, Rect, util } from 'fabric';
import { bakedOffset } from 'delphitools-v2/lib/substrata/effect-render';
import { layerMatrix } from 'delphitools-v2/lib/substrata/transform-matrix';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const near = (a: number, b: number, eps = 1e-6) =>
	Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

module('Property | fix substrata', function () {
	test('a4f2a50c rail share cuts only the tallest panels, to one height', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 0, max: 2000 }),
				fc.array(fc.integer({ min: 0, max: 1500 }), {
					maxLength: 7,
				}),
				(room, naturals) => {
					const got = sharePanels(room, naturals);
					if (got.length !== naturals.length)
						return false;
					if (sum(naturals) <= room)
						return got.every(
							(h, i) =>
								h ===
								naturals[i],
						);
					const cut = got.filter(
						(h, i) => h < naturals[i]!,
					);
					const share = cut[0]!;
					return (
						cut.length > 0 &&
						near(sum(got), room) &&
						cut.every((h) =>
							near(h, share),
						) &&
						got.every(
							(h, i) =>
								h >= 0 &&
								h <=
									naturals[
										i
									]! &&
								(h <
									naturals[
										i
									]! ||
									h <=
										share +
											1e-6),
						)
					);
				},
			),
			1000,
		);
	});

	test('7269f959 rectMask selects exactly the pixels inside the rounded rect', function (assert) {
		const coord = fc.oneof(
			fc.integer({ min: -40, max: 60 }),
			fc.double({ min: -40, max: 60, noNaN: true }),
		);
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 20 }),
				fc.integer({ min: 1, max: 20 }),
				coord,
				coord,
				coord,
				coord,
				(w, h, x0, y0, x1, y1) => {
					const m = rectMask(
						w,
						h,
						x0,
						y0,
						x1,
						y1,
					);
					const xa = Math.round(Math.min(x0, x1));
					const xb = Math.round(Math.max(x0, x1));
					const ya = Math.round(Math.min(y0, y1));
					const yb = Math.round(Math.max(y0, y1));
					for (let y = 0; y < h; y++)
						for (let x = 0; x < w; x++) {
							const inside =
								x >= xa &&
								x < xb &&
								y >= ya &&
								y < yb;
							if (
								m.data[
									y * w +
										x
								] !==
								(inside
									? 255
									: 0)
							)
								return false;
						}
					return true;
				},
			),
			1000,
		);
	});

	test('7269f959 a wand seed anywhere inside a pixel floods that pixel’s region', function (assert) {
		const image = fc
			.tuple(
				fc.integer({ min: 1, max: 9 }),
				fc.integer({ min: 1, max: 9 }),
			)
			.chain(([w, h]) =>
				fc.record({
					w: fc.constant(w),
					h: fc.constant(h),
					cells: fc.array(fc.boolean(), {
						minLength: w * h,
						maxLength: w * h,
					}),
					px: fc.integer({ min: 0, max: w - 1 }),
					py: fc.integer({ min: 0, max: h - 1 }),
				}),
			);
		const frac = fc.double({
			min: 0,
			max: 0.999,
			noNaN: true,
		});
		holds(
			assert,
			fc.property(
				image,
				frac,
				frac,
				({ w, h, cells, px, py }, fx, fy) => {
					const data = new Uint8ClampedArray(
						w * h * 4,
					);
					cells.forEach((on, i) =>
						data.fill(
							on ? 255 : 0,
							i * 4,
							i * 4 + 4,
						),
					);
					const got = floodMask(
						{
							width: w,
							height: h,
							data,
						} as ImageData,
						px + fx,
						py + fy,
						0,
					);
					const want = new Uint8Array(w * h);
					const todo = [py * w + px];
					while (todo.length) {
						const i = todo.pop()!;
						if (
							want[i] ||
							cells[i] !==
								cells[
									py * w +
										px
								]
						)
							continue;
						want[i] = 255;
						const x = i % w;
						if (x > 0) todo.push(i - 1);
						if (x < w - 1) todo.push(i + 1);
						if (i >= w) todo.push(i - w);
						if (i < w * (h - 1))
							todo.push(i + w);
					}
					return got.data.every(
						(v, i) => v === want[i],
					);
				},
			),
			1000,
		);
	});

	test('2c2ef3f2 undo and redo wait for an open gesture to commit', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 6 }),
				fc.integer({ min: 0, max: 6 }),
				fc.array(
					fc.constantFrom('move', 'undo', 'redo'),
					{
						minLength: 1,
						maxLength: 12,
					},
				),
				(updates, undone, gesture) => {
					const h = createHistoryStore<{
						n: number;
					}>();
					let n = 0;
					const steps = [{ n }];
					h.setDoc(steps[0]!);
					for (let i = 0; i < updates; i++) {
						const next = { n: ++n };
						steps.push(next);
						h.update(() => next);
					}
					const back = Math.min(undone, updates);
					for (let i = 0; i < back; i++) h.undo();
					const base = h.getSnapshot()!;
					if (base !== steps[updates - back])
						return false;

					h.beginTransient();
					let live = base;
					for (const op of gesture) {
						if (op === 'move') {
							live = { n: ++n };
							const moved = live;
							h.updateTransient(
								() => moved,
							);
						} else {
							const undoable =
								h.canUndo();
							const redoable =
								h.canRedo();
							if (op === 'undo')
								h.undo();
							else h.redo();
							if (
								h.getSnapshot() !==
									live ||
								h.canUndo() !==
									undoable ||
								h.canRedo() !==
									redoable
							)
								return false;
						}
					}
					h.commitTransient();
					if (h.getSnapshot() !== live)
						return false;
					if (live !== base) {
						h.undo();
						if (h.getSnapshot() !== base)
							return false;
					}
					for (
						let i = updates - back;
						i > 0;
						i--
					) {
						h.undo();
						if (
							h.getSnapshot() !==
							steps[i - 1]
						)
							return false;
					}
					return !h.canUndo();
				},
			),
			1000,
		);
	});

	test('2d504698 rollbackTransient restores the base and leaves history alone', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 0, max: 6 }),
				fc.integer({ min: 0, max: 6 }),
				fc.integer({ min: 0, max: 8 }),
				(updates, undone, moves) => {
					const h = createHistoryStore<{
						n: number;
					}>();
					let n = 0;
					h.setDoc({ n });
					for (let i = 0; i < updates; i++)
						h.update(() => ({ n: ++n }));
					for (let i = 0; i < undone; i++)
						h.undo();
					const base = h.getSnapshot();
					const before = h.states();
					h.beginTransient();
					for (let i = 0; i < moves; i++)
						h.updateTransient(() => ({
							n: ++n,
						}));
					h.rollbackTransient();
					const after = h.states();
					return (
						h.getSnapshot() === base &&
						!h.isGestureActive() &&
						after.length ===
							before.length &&
						after.every(
							(s, i) =>
								s === before[i],
						)
					);
				},
			),
		);
	});

	test('0a586bc0 resize reflow scales each layer’s distance to its anchor', function (assert) {
		const size = fc.integer({ min: 16, max: 4000 });
		const leaf = fc.record({
			x: fc.double({ min: -0.5, max: 1.5, noNaN: true }),
			y: fc.double({ min: -0.5, max: 1.5, noNaN: true }),
			scaleX: fc.double({ min: 0.05, max: 8, noNaN: true }),
			scaleY: fc.double({ min: 0.05, max: 8, noNaN: true }),
			nested: fc.boolean(),
		});
		const anchor = (c: number, span: number) =>
			c < span / 4 ? 0 : c > (3 * span) / 4 ? 1 : 0.5;
		holds(
			assert,
			fc.property(
				size,
				size,
				size,
				size,
				fc.array(leaf, { maxLength: 6 }),
				fc.array(
					fc.record({
						axis: fc.constantFrom(
							'x' as const,
							'y' as const,
						),
						at: fc.double({
							min: 0,
							max: 1,
							noNaN: true,
						}),
					}),
					{ maxLength: 3 },
				),
				(W, H, W2, H2, leaves, guides) => {
					const made = leaves.map((l) => ({
						nested: l.nested,
						layer: createRasterLayer({
							name: 'l',
							blobHash: 'h',
							naturalWidth: 10,
							naturalHeight: 10,
							transform: {
								...identityTransform(),
								x: l.x * W,
								y: l.y * H,
								scaleX: l.scaleX,
								scaleY: l.scaleY,
							},
						}),
					}));
					const flat = made.map((m) => m.layer);
					const group = {
						...flat[0],
						id: 'group',
						kind: 'group',
						transform: identityTransform(),
						children: made
							.filter((m) => m.nested)
							.map((m) => m.layer),
					} as unknown as GroupLayer;
					const layers: Layer[] = [
						...made
							.filter(
								(m) =>
									!m.nested,
							)
							.map((m) => m.layer),
						...(group.children.length
							? [group]
							: []),
					];
					const doc = {
						...createEmptyDoc('', {
							...DEFAULT_ARTBOARD,
							width: W,
							height: H,
						}),
						layers,
						guides: guides.map((g, i) => ({
							id: `g${i}`,
							axis: g.axis,
							pos:
								g.at *
								(g.axis === 'x'
									? W
									: H),
						})),
					};
					setDoc(doc);
					resizeArtboardReflow({
						width: W2,
						height: H2,
					});
					const next = getSnapshot()!;
					const s = Math.min(W2 / W, H2 / H);
					const out = next.layers.flatMap((l) =>
						leafLayers(l),
					);
					const ok =
						next.artboard.width === W2 &&
						next.artboard.height === H2 &&
						out.length === flat.length &&
						out.every((o) => {
							const t = flat.find(
								(f) =>
									f.id ===
									o.id,
							)!.transform;
							const ax = anchor(
								t.x,
								W,
							);
							const ay = anchor(
								t.y,
								H,
							);
							return (
								near(
									o
										.transform
										.x -
										ax *
											W2,
									(t.x -
										ax *
											W) *
										s,
								) &&
								near(
									o
										.transform
										.y -
										ay *
											H2,
									(t.y -
										ay *
											H) *
										s,
								) &&
								near(
									o
										.transform
										.scaleX,
									t.scaleX *
										s,
								) &&
								near(
									o
										.transform
										.scaleY,
									t.scaleY *
										s,
								)
							);
						}) &&
						next.guides.every((g, i) =>
							near(
								g.pos,
								guides[i]!.at *
									(g.axis ===
									'x'
										? W2
										: H2),
							),
						);
					undo();
					const restored = getSnapshot() === doc;
					setDoc(null);
					return ok && restored;
				},
			),
		);
	});

	test('5c1fcd3a the pencil is never streamlined, whatever the settings', function (assert) {
		const px = fc.double({ min: 0.5, max: 400, noNaN: true });
		holds(
			assert,
			fc.property(
				px,
				px,
				fc.boolean(),
				(brushSize, pencilSize, sim) => {
					const s = {
						brushSize,
						pencilSize,
					} as PiecesSettings;
					const pencil = freehandOptions(
						'pencil',
						s,
						sim,
					);
					const brush = freehandOptions(
						'brush',
						s,
						sim,
					);
					return (
						pencil.streamline === 0 &&
						pencil.size === pencilSize &&
						pencil.simulatePressure ===
							sim &&
						brush.size === brushSize &&
						brush.simulatePressure === sim
					);
				},
			),
		);
	});

	test('6b000671 an import clamp never leaves a side over the cap, and keeps the aspect', function (assert) {
		const side = fc.integer({ min: 1, max: 40000 });
		holds(
			assert,
			fc.property(
				side,
				side,
				fc.option(fc.integer({ min: 1, max: 16384 }), {
					nil: undefined,
				}),
				(w, h, cap) => {
					const limit = cap ?? workingRasterCap();
					const c = clampToCap(w, h, cap);
					if (Math.max(w, h) <= limit)
						return (
							c.width === w &&
							c.height === h &&
							c.scale === 1
						);
					return (
						Math.max(c.width, c.height) ===
							limit &&
						Math.min(c.width, c.height) >=
							1 &&
						(c.width === 1 ||
							Math.abs(
								c.width -
									w *
										c.scale,
							) <= 0.5) &&
						(c.height === 1 ||
							Math.abs(
								c.height -
									h *
										c.scale,
							) <= 0.5)
					);
				},
			),
			1000,
		);
	});

	test('875c468a renaming the open scene is one undo step that touches only the name', function (assert) {
		holds(
			assert,
			fc.property(fc.string(), fc.string(), (from, to) => {
				const doc = createEmptyDoc(from);
				setDoc(doc);
				// renames before first await
				void renameProject(doc.id, to);
				const renamed = getSnapshot()!;
				undo();
				const restored = getSnapshot() === doc;
				setDoc(null);
				return (
					restored &&
					renamed.name === to &&
					renamed.id === doc.id &&
					renamed.layers === doc.layers &&
					renamed.artboard === doc.artboard
				);
			}),
		);
	});

	const sheared = fc.record({
		x: fc.double({ min: -1e4, max: 1e4, noNaN: true }),
		y: fc.double({ min: -1e4, max: 1e4, noNaN: true }),
		scaleX: fc.double({ min: 0.05, max: 20, noNaN: true }),
		scaleY: fc.double({ min: 0.05, max: 20, noNaN: true }),
		angle: fc.double({
			min: 0,
			max: 360,
			maxExcluded: true,
			noNaN: true,
		}),
		flipX: fc.boolean(),
		flipY: fc.boolean(),
		skewX: fc.double({ min: -60, max: 60, noNaN: true }),
		skewY: fc.double({ min: -60, max: 60, noNaN: true }),
	});

	test('d6f76b8f a layer matrix is the matrix fabric draws the layer with, shear included', function (assert) {
		holds(
			assert,
			fc.property(
				sheared,
				fc.double({ min: 1, max: 4000, noNaN: true }),
				fc.double({ min: 1, max: 4000, noNaN: true }),
				(t, width, height) => {
					const drawn = new Rect({
						left: t.x,
						top: t.y,
						width,
						height,
						originX: 'center',
						originY: 'center',
						scaleX: t.scaleX,
						scaleY: t.scaleY,
						angle: t.angle,
						flipX: t.flipX,
						flipY: t.flipY,
						skewX: t.skewX,
						skewY: t.skewY,
					}).calcOwnMatrix();
					const m = layerMatrix(t);
					return m.every((v, i) =>
						near(v, drawn[i]!, 1e-9),
					);
				},
			),
		);
	});

	test('4022be5e a baked effect offset lands on the scene offset through the layer matrix', function (assert) {
		holds(
			assert,
			fc.property(
				sheared,
				fc.double({ min: 0.1, max: 10, noNaN: true }),
				fc.double({ min: 0.1, max: 10, noNaN: true }),
				fc.double({
					min: -1000,
					max: 1000,
					noNaN: true,
				}),
				fc.double({
					min: -1000,
					max: 1000,
					noNaN: true,
				}),
				(t, kx, ky, ox, oy) => {
					const g = {
						kx,
						ky,
						sx: t.scaleX,
						sy: t.scaleY,
						angle: t.angle,
						flipX: t.flipX,
						flipY: t.flipY,
						skewX: t.skewX,
						skewY: t.skewY,
					};
					const { dx, dy } = bakedOffset(
						ox,
						oy,
						g,
					);
					const scene = util.transformPoint(
						new Point(
							dx / (kx * g.sx),
							dy / (ky * g.sy),
						),
						util.composeMatrix({
							angle: g.angle,
							scaleX: g.sx,
							scaleY: g.sy,
							flipX: g.flipX,
							flipY: g.flipY,
							skewX: g.skewX,
							skewY: g.skewY,
						}),
						true,
					);
					const eps =
						1e-7 *
						(1 +
							Math.abs(ox) +
							Math.abs(oy));
					return (
						Math.abs(scene.x - ox) <= eps &&
						Math.abs(scene.y - oy) <= eps
					);
				},
			),
		);
	});

	test('977d35b1 every undo step changes the document; a declined update records none', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(fc.integer({ min: -2, max: 2 }), {
					maxLength: 60,
				}),
				(steps) => {
					const store = createHistoryStore<{
						v: number;
					}>();
					store.setDoc({ v: 0 });
					for (const n of steps)
						store.update((doc) =>
							n
								? {
										v:
											doc.v +
											n,
									}
								: doc,
						);
					let undone = 0;
					while (store.canUndo()) {
						const before =
							store.getSnapshot();
						store.undo();
						if (
							store.getSnapshot() ===
							before
						)
							return false;
						undone++;
					}
					return (
						undone ===
							steps.filter(
								(n) => n !== 0,
							).length &&
						store.getSnapshot()!.v === 0
					);
				},
			),
		);
	});
});
