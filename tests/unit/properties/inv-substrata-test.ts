import { module, test } from 'qunit';
import fc from 'fast-check';
import { util, type TMat2D } from 'fabric';
import { holds } from '../../helpers/property';
import { arrangedTransforms } from 'delphitools-v2/lib/substrata/arrange-ops';
import { draggedCrop } from 'delphitools-v2/lib/substrata/crop-ratio';
import {
	createEmptyDoc,
	identityTransform,
	type Layer,
	type SubstrataDoc,
	type Transform,
} from 'delphitools-v2/lib/substrata/doc-model';
import {
	canRedo,
	canUndo,
	getSnapshot,
	redo,
	rollbackTransient,
	setDoc,
	undo,
} from 'delphitools-v2/lib/substrata/doc-store';
import {
	deleteLayers,
	duplicateLayers,
	groupLayers,
	moveLayer,
	reorderLayers,
	ungroupLayer,
} from 'delphitools-v2/lib/substrata/layer-ops';
import {
	collectIds,
	findLayer,
	flattenForPanel,
	isGroup,
	leafRenderList,
	parentIdOf,
	siblingListOf,
} from 'delphitools-v2/lib/substrata/layer-tree';
import {
	combineMask,
	featherMask,
	floodMask,
	globalMask,
	growMask,
	invertMask,
	maskArea,
	maskBounds,
	polygonMask,
	rectMask,
	shrinkMask,
	type PixelMask,
} from 'delphitools-v2/lib/substrata/select-mask';
import {
	getActiveLayerId,
	getSelectedLayerIds,
	getSelectionAnchor,
	pruneSelection,
	setActiveLayer,
	setSelection,
	toggleInSelection,
} from 'delphitools-v2/lib/substrata/selection';
import {
	packSubstrata,
	unpackSubstrata,
} from 'delphitools-v2/lib/substrata/substrata-file';
import {
	layerMatrix,
	layerToScene,
} from 'delphitools-v2/lib/substrata/transform-matrix';
import {
	parseMarkdown,
	serializeDoc,
} from 'delphitools-v2/lib/editor/markdown';
import { schema } from 'delphitools-v2/lib/editor/schema';

// matches holds() seed
const SEED = 0x64656c70;
const hasDom = typeof document !== 'undefined';

type Shape = null | Shape[];
const forestMemo = new Map<number, Shape[][]>([[0, [[]]]]);
function forests(n: number): Shape[][] {
	const hit = forestMemo.get(n);
	if (hit) return hit;
	const out: Shape[][] = [];
	for (let k = 1; k <= n; k++) {
		const firsts: Shape[] = [
			...(k === 1 ? [null] : []),
			...forests(k - 1),
		];
		for (const first of firsts)
			for (const rest of forests(n - k))
				out.push([first, ...rest]);
	}
	forestMemo.set(n, out);
	return out;
}
const upTo = (n: number) =>
	Array.from({ length: n + 1 }, (_, i) => forests(i)).flat();

function leaf(id: string): Layer {
	return {
		kind: 'shape',
		id,
		name: id,
		visible: true,
		locked: false,
		opacity: 1,
		blendMode: 'source-over',
		transform: identityTransform(),
		filters: [],
		effects: [],
		params: {
			shape: 'rectangle',
			width: 10,
			height: 10,
			cornerRadius: 0,
		},
		fill: '#000000',
		stroke: null,
	};
}

function build(
	forest: Shape[],
	decorate: (l: Layer, i: number) => Layer = (l) => l,
): Layer[] {
	let n = 0;
	const make = (s: Shape): Layer => {
		const i = n++;
		const base = leaf(`n${i}`);
		return decorate(
			s === null
				? base
				: {
						...base,
						kind: 'group',
						children: s.map(make),
					},
			i,
		);
	};
	return forest.map(make);
}

interface Node {
	layer: Layer;
	parent: Layer | null;
	ancestors: Layer[];
}
function walk(
	layers: readonly Layer[],
	parent: Layer | null = null,
	ancestors: Layer[] = [],
	into: Node[] = [],
): Node[] {
	for (const l of layers) {
		into.push({ layer: l, parent, ancestors });
		if (isGroup(l)) walk(l.children, l, [...ancestors, l], into);
	}
	return into;
}

const subsets = <T>(items: readonly T[]): T[][] =>
	Array.from({ length: 2 ** items.length }, (_, mask) =>
		items.filter((_, i) => mask & (1 << i)),
	);

function binaryMasks(width: number, height: number): PixelMask[] {
	const n = width * height;
	return Array.from({ length: 2 ** n }, (_, bits) => ({
		width,
		height,
		data: Uint8Array.from({ length: n }, (_, i) =>
			bits & (1 << i) ? 255 : 0,
		),
	}));
}

const close = (a: TMat2D, b: TMat2D) =>
	a.every(
		(v, i) =>
			Math.abs(v - b[i]!) <=
			1e-7 * Math.max(1, Math.abs(b[i]!)),
	);

module('Property | inv substrata', function () {
	module('layer tree', function () {
		test('exhaustive: every layer is listed, found and placed exactly once', function (assert) {
			let count = 0;
			const bad: string[] = [];
			for (const forest of upTo(5)) {
				const layers = build(forest);
				const nodes = walk(layers);
				const ids = collectIds(layers);
				if (
					ids.join() !==
						nodes
							.map((_, i) => `n${i}`)
							.join() ||
					findLayer(layers, 'missing') !== null ||
					parentIdOf(layers, 'missing') !==
						undefined ||
					siblingListOf(layers, 'missing') !==
						null
				)
					bad.push(
						`forest ${JSON.stringify(forest)}`,
					);
				for (const { layer, parent } of nodes) {
					const home =
						parent && isGroup(parent)
							? parent.children
							: layers;
					if (
						findLayer(layers, layer.id) !==
							layer ||
						parentIdOf(layers, layer.id) !==
							(parent?.id ?? null) ||
						siblingListOf(
							layers,
							layer.id,
						) !== home
					)
						bad.push(
							`${JSON.stringify(forest)} ${layer.id}`,
						);
					count++;
				}
			}
			assert.deepEqual(bad, []);
			assert.strictEqual(
				count,
				2410,
				'every node of every forest of 0..5 layers',
			);
		});

		test('exhaustive: each leaf renders once, in order, visible only when every ancestor is, locked or pinned when any is, at the product of the opacities', function (assert) {
			let count = 0;
			const bad: string[] = [];
			for (const forest of upTo(3)) {
				const size = collectIds(build(forest)).length;
				for (let bits = 0; bits < 8 ** size; bits++) {
					const bit = (i: number, k: number) =>
						Boolean(
							bits &
							(1 << (i * 3 + k)),
						);
					const layers = build(
						forest,
						(l, i) => ({
							...l,
							visible: bit(i, 0),
							locked: bit(i, 1),
							stratum: bit(i, 2),
							opacity:
								1 /
								2 ** (i % 3),
						}),
					);
					const leaves = walk(layers).filter(
						(n) => !isGroup(n.layer),
					);
					const got = leafRenderList(layers);
					const ok =
						got.length === leaves.length &&
						leaves.every(
							(
								{
									layer,
									ancestors,
								},
								i,
							) => {
								const chain = [
									...ancestors,
									layer,
								];
								const e =
									got[i]!;
								return (
									e.layer ===
										layer &&
									e.visible ===
										chain.every(
											(
												l,
											) =>
												l.visible,
										) &&
									e.locked ===
										chain.some(
											(
												l,
											) =>
												l.locked,
										) &&
									e.pinned ===
										chain.some(
											(
												l,
											) =>
												l.stratum,
										) &&
									e.opacity ===
										chain.reduce(
											(
												p,
												l,
											) =>
												p *
												l.opacity,
											1,
										)
								);
							},
						);
					if (!ok)
						bad.push(
							`${JSON.stringify(forest)} bits ${bits}`,
						);
					count++;
				}
			}
			assert.deepEqual(bad, []);
			assert.strictEqual(
				count,
				11665,
				'forests of 0..3 layers x every visible/locked/stratum assignment',
			);
		});

		test('exhaustive: the panel lists every row not under a collapsed group once, topmost first, at its depth', function (assert) {
			let count = 0;
			const bad: string[] = [];
			for (const forest of upTo(5)) {
				const layers = build(forest);
				const groups = walk(layers)
					.filter((n) => isGroup(n.layer))
					.map((n) => n.layer.id);
				for (const shut of subsets(groups)) {
					const collapsed = new Set(shut);
					const want: Node[] = [];
					const list = (
						ls: readonly Layer[],
						ancestors: Layer[],
					) =>
						[...ls]
							.reverse()
							.forEach((l) => {
								want.push({
									layer: l,
									parent:
										ancestors.at(
											-1,
										) ??
										null,
									ancestors,
								});
								if (
									isGroup(
										l,
									) &&
									!collapsed.has(
										l.id,
									)
								)
									list(
										l.children,
										[
											...ancestors,
											l,
										],
									);
							});
					list(layers, []);
					const rows = flattenForPanel(
						layers,
						collapsed,
					);
					const ok =
						rows.length === want.length &&
						rows.every((r, i) => {
							const w = want[i]!;
							const home =
								w.parent &&
								isGroup(
									w.parent,
								)
									? w
											.parent
											.children
									: layers;
							return (
								r.layer ===
									w.layer &&
								r.depth ===
									w
										.ancestors
										.length &&
								r.parentId ===
									(w
										.parent
										?.id ??
										null) &&
								r.trail
									.length ===
									r.depth &&
								r.lastChild ===
									(home[0] ===
										w.layer)
							);
						});
					if (!ok)
						bad.push(
							`${JSON.stringify(forest)} collapsed ${shut.join()}`,
						);
					count++;
				}
			}
			assert.deepEqual(bad, []);
			assert.strictEqual(
				count,
				5548,
				'forests of 0..5 layers x every set of collapsed groups',
			);
		});

		test('model: any sequence of layer ops, undo and redo keeps every layer exactly once and walks history like two stacks', function (assert) {
			interface Model {
				past: SubstrataDoc[];
				future: SubstrataDoc[];
			}
			const idsNow = () => collectIds(getSnapshot()!.layers);
			const unique = (ids: string[]) =>
				new Set(ids).size === ids.length;
			const pick = (ixs: number[]) => {
				const ids = idsNow();
				return ids.length
					? [
							...new Set(
								ixs.map(
									(i) =>
										ids[
											i %
												ids.length
										]!,
								),
							),
						]
					: [];
			};
			type Op =
				| 'move'
				| 'reorder'
				| 'group'
				| 'ungroup'
				| 'delete'
				| 'duplicate';
			class OpCommand implements fc.Command<Model, object> {
				constructor(
					readonly op: Op,
					readonly ixs: number[],
					readonly n: number,
				) {}
				check = () => true;
				run(m: Model): void {
					const before = getSnapshot()!;
					const was = idsNow();
					const ids = pick(this.ixs);
					const dirs = [
						'front',
						'forward',
						'backward',
						'back',
					] as const;
					let made: string | null = null;
					if (this.op === 'move')
						moveLayer(
							ids[0] ?? 'missing',
							this.n % 2
								? null
								: (ids[1] ??
										null),
							this.n,
						);
					else if (this.op === 'reorder')
						reorderLayers(
							ids,
							dirs[this.n % 4]!,
						);
					else if (this.op === 'group')
						made = groupLayers(ids);
					else if (this.op === 'ungroup')
						ungroupLayer(
							ids[0] ?? 'missing',
						);
					else if (this.op === 'delete')
						deleteLayers(ids);
					else duplicateLayers(ids);
					const after = getSnapshot()!;
					const now = idsNow();
					if (!unique(now))
						throw new Error(
							`${this.op} repeated a layer: ${now.join()}`,
						);
					const gone = was.filter(
						(id) => !now.includes(id),
					);
					const added = now.filter(
						(id) => !was.includes(id),
					);
					const allowed =
						this.op === 'move' ||
						this.op === 'reorder'
							? gone.length === 0 &&
								added.length ===
									0
							: this.op === 'group'
								? gone.length ===
										0 &&
									added.join() ===
										(made ??
											'')
								: this.op ===
									  'ungroup'
									? added.length ===
											0 &&
										gone.every(
											(
												id,
											) =>
												id ===
												ids[0],
										)
									: this
												.op ===
										  'delete'
										? added.length ===
												0 &&
											gone.every(
												(
													id,
												) =>
													ids.some(
														(
															p,
														) =>
															findLayer(
																before.layers,
																p,
															) &&
															collectIds(
																[
																	findLayer(
																		before.layers,
																		p,
																	)!,
																],
															).includes(
																id,
															),
													),
											)
										: gone.length ===
											0;
					if (!allowed)
						throw new Error(
							`${this.op} lost or invented layers: -${gone.join()} +${added.join()}`,
						);
					if (after !== before) {
						m.past.push(before);
						m.future = [];
					}
				}
				toString = () =>
					`${this.op}(${this.ixs.join()};${this.n})`;
			}
			class HistoryCommand implements fc.Command<
				Model,
				object
			> {
				constructor(readonly back: boolean) {}
				check = () => true;
				run(m: Model): void {
					const before = getSnapshot()!;
					const from = this.back
						? m.past
						: m.future;
					const to = this.back
						? m.future
						: m.past;
					if (this.back) undo();
					else redo();
					const want = from.length
						? from.pop()!
						: before;
					if (want !== before) to.push(before);
					if (getSnapshot() !== want)
						throw new Error(
							`${this.toString()} did not restore the document`,
						);
					if (
						canUndo() !==
							m.past.length > 0 ||
						canRedo() !==
							m.future.length > 0
					)
						throw new Error(
							`${this.toString()} left the stacks out of step`,
						);
				}
				toString = () => (this.back ? 'undo' : 'redo');
			}
			const ixs = fc.array(fc.nat(9), {
				minLength: 0,
				maxLength: 3,
			});
			const commands = fc.commands(
				[
					fc
						.tuple(
							fc.constantFrom<Op>(
								'move',
								'reorder',
								'group',
								'ungroup',
								'delete',
								'duplicate',
							),
							ixs,
							fc.integer({
								min: -1,
								max: 5,
							}),
						)
						.map(
							([op, i, n]) =>
								new OpCommand(
									op,
									i,
									n,
								),
						),
					fc
						.boolean()
						.map(
							(b) =>
								new HistoryCommand(
									b,
								),
						),
				],
				{ maxCommands: 30, size: 'max' },
			);
			holds(
				assert,
				fc.property(commands, (cmds) => {
					rollbackTransient();
					setSelection([]);
					setDoc({
						...createEmptyDoc('m'),
						layers: build([
							null,
							[null, null],
							null,
							[[null]],
						]),
					});
					fc.modelRun(
						() => ({
							model: {
								past: [],
								future: [],
							},
							real: {},
						}),
						cmds,
					);
				}),
			);
		});
	});

	module('selection', function () {
		test('any sequence of selection calls keeps the selection free of repeats, the active layer last, and a prune inside what exists', function (assert) {
			const id = fc.constantFrom<string>('a', 'b', 'c', 'd');
			const call = fc.oneof(
				fc.tuple(
					fc.constant('set' as const),
					fc.array(id, { maxLength: 6 }),
					fc.option(id),
				),
				fc.tuple(fc.constant('toggle' as const), id),
				fc.tuple(
					fc.constant('active' as const),
					fc.option(id),
				),
				fc.tuple(
					fc.constant('prune' as const),
					fc.uniqueArray(id),
				),
			);
			holds(
				assert,
				fc.property(
					fc.array(call, { maxLength: 20 }),
					(calls) => {
						setSelection([], {
							anchor: null,
						});
						for (const c of calls) {
							const before = [
								...getSelectedLayerIds(),
							];
							if (c[0] === 'set')
								setSelection(
									c[1],
									c[2] ===
										null
										? undefined
										: {
												anchor: c[2],
											},
								);
							else if (
								c[0] ===
								'toggle'
							)
								toggleInSelection(
									c[1],
								);
							else if (
								c[0] ===
								'active'
							)
								setActiveLayer(
									c[1],
								);
							else
								pruneSelection(
									new Set(
										c[1],
									),
								);
							const sel =
								getSelectedLayerIds();
							if (
								new Set(sel)
									.size !==
								sel.length
							)
								return false;
							if (
								getActiveLayerId() !==
								(sel.at(-1) ??
									null)
							)
								return false;
							if (
								c[0] ===
									'set' &&
								sel.join() !==
									[
										...new Set(
											c[1],
										),
									].join()
							)
								return false;
							if (
								c[0] ===
									'active' &&
								(sel.join() !==
									(c[1] ??
										'') ||
									getSelectionAnchor() !==
										c[1])
							)
								return false;
							if (c[0] === 'toggle') {
								const want =
									before.includes(
										c[1],
									)
										? before.filter(
												(
													s,
												) =>
													s !==
													c[1],
											)
										: [
												...before,
												c[1],
											];
								if (
									sel.join() !==
									want.join()
								)
									return false;
							}
							if (c[0] === 'prune') {
								const anchor =
									getSelectionAnchor();
								if (
									!sel.every(
										(
											s,
										) =>
											c[1].includes(
												s,
											),
									)
								)
									return false;
								if (
									anchor !==
										null &&
									!c[1].includes(
										anchor,
									)
								)
									return false;
								if (
									sel.join() !==
									before
										.filter(
											(
												s,
											) =>
												c[1].includes(
													s,
												),
										)
										.join()
								)
									return false;
							}
						}
						return true;
					},
				),
			);
		});
	});

	module('transforms', function () {
		const transform = (skew: boolean) =>
			fc.record({
				x: fc.double({
					min: -1e4,
					max: 1e4,
					noNaN: true,
				}),
				y: fc.double({
					min: -1e4,
					max: 1e4,
					noNaN: true,
				}),
				scaleX: fc.oneof(
					fc.double({
						min: 0.05,
						max: 20,
						noNaN: true,
					}),
					fc.double({
						min: -20,
						max: -0.05,
						noNaN: true,
					}),
				),
				scaleY: fc.oneof(
					fc.double({
						min: 0.05,
						max: 20,
						noNaN: true,
					}),
					fc.double({
						min: -20,
						max: -0.05,
						noNaN: true,
					}),
				),
				angle: fc.double({
					min: 0,
					max: 360,
					maxExcluded: true,
					noNaN: true,
				}),
				flipX: fc.boolean(),
				flipY: fc.boolean(),
				skewX: skew
					? fc.double({
							min: -60,
							max: 60,
							noNaN: true,
						})
					: fc.constant(0),
				skewY: skew
					? fc.double({
							min: -60,
							max: 60,
							noNaN: true,
						})
					: fc.constant(0),
			});
		const docWith = (t: Transform): SubstrataDoc => ({
			...createEmptyDoc('t'),
			layers: [{ ...leaf('a'), transform: t }],
		});
		const turn = (
			action: Parameters<typeof arrangedTransforms>[0],
			t: Transform,
		) =>
			arrangedTransforms(action, docWith(t), ['a'])[0]!
				.transform;
		const I: TMat2D = [1, 0, 0, 1, 0, 0];

		test('a layer matrix inverts to the identity and places the layer centre at its x, y', function (assert) {
			holds(
				assert,
				fc.property(transform(true), (t) => {
					const m = layerMatrix(t);
					const c = layerToScene(t, 0, 0);
					return (
						close(
							util.multiplyTransformMatrices(
								util.invertTransform(
									m,
								),
								m,
							),
							I,
						) &&
						Math.abs(c.x - t.x) <=
							1e-9 *
								Math.max(
									1,
									Math.abs(
										t.x,
									),
								) &&
						Math.abs(c.y - t.y) <=
							1e-9 *
								Math.max(
									1,
									Math.abs(
										t.y,
									),
								)
					);
				}),
			);
		});

		test('rotate right is a quarter turn about the layer centre, and flip horizontal mirrors the unskewed layer about its own vertical axis', function (assert) {
			holds(
				assert,
				fc.property(
					transform(true),
					transform(false),
					(t, flat) => {
						const about =
							util.multiplyTransformMatrices(
								util.multiplyTransformMatrices(
									[
										1,
										0,
										0,
										1,
										t.x,
										t.y,
									],
									util.createRotateMatrix(
										{
											angle: 90,
										},
									),
								),
								[
									1,
									0,
									0,
									1,
									-t.x,
									-t.y,
								],
							);
						const turned =
							util.multiplyTransformMatrices(
								about,
								layerMatrix(t),
							);
						const mirrored =
							util.multiplyTransformMatrices(
								layerMatrix(
									flat,
								),
								[
									-1, 0,
									0, 1, 0,
									0,
								],
							);
						const tol = (
							a: TMat2D,
							b: TMat2D,
						) =>
							a.every(
								(v, i) =>
									Math.abs(
										v -
											b[
												i
											]!,
									) <=
									1e-6 *
										Math.max(
											1,
											Math.abs(
												t.x,
											) +
												Math.abs(
													t.y,
												),
										),
							);
						return (
							tol(
								layerMatrix(
									turn(
										'rotateRight',
										t,
									),
								),
								turned,
							) &&
							close(
								layerMatrix(
									turn(
										'flipHorizontal',
										flat,
									),
								),
								mirrored,
							)
						);
					},
				),
			);
		});

		test('exhaustive: four right turns, a left turn after a right turn and two flips each give back the transform', function (assert) {
			let count = 0;
			const bad: string[] = [];
			for (let angle = 0; angle < 360; angle++)
				for (const flipX of [false, true])
					for (const flipY of [false, true]) {
						const t: Transform = {
							...identityTransform(),
							x: 7,
							y: -3,
							scaleX: 2,
							angle,
							flipX,
							flipY,
						};
						let r = t;
						for (let i = 0; i < 4; i++)
							r = turn(
								'rotateRight',
								r,
							);
						const back = turn(
							'rotateLeft',
							turn('rotateRight', t),
						);
						const h = turn(
							'flipHorizontal',
							turn(
								'flipHorizontal',
								t,
							),
						);
						const v = turn(
							'flipVertical',
							turn('flipVertical', t),
						);
						if (
							JSON.stringify([
								r,
								back,
								h,
								v,
							]) !==
								JSON.stringify([
									t,
									t,
									t,
									t,
								]) ||
							turn('rotateRight', t)
								.angle !==
								(angle + 90) %
									360
						)
							bad.push(
								`angle ${angle} flips ${flipX} ${flipY}`,
							);
						count++;
					}
			assert.deepEqual(bad, []);
			assert.strictEqual(
				count,
				1440,
				'integer angles 0..359 x flipX x flipY',
			);
		});
	});

	module('masks', function () {
		test('exhaustive: add, remove and invert on every pair of mask bytes obey max, min and de Morgan', function (assert) {
			let bad = 0;
			const one = (v: number): PixelMask => ({
				width: 1,
				height: 1,
				data: Uint8Array.of(v),
			});
			for (let a = 0; a < 256; a++)
				for (let b = 0; b < 256; b++) {
					const A = one(a);
					const B = one(b);
					const add = combineMask(A, B, false)
						.data[0]!;
					const cut = combineMask(A, B, true)
						.data[0]!;
					if (
						add !== Math.max(a, b) ||
						cut !== Math.min(a, 255 - b) ||
						invertMask(invertMask(A))
							.data[0] !== a ||
						invertMask(
							combineMask(
								invertMask(A),
								B,
								false,
							),
						).data[0] !== cut
					)
						bad++;
				}
			assert.strictEqual(
				bad,
				0,
				'1x1 masks, every byte pair: 65536',
			);
		});

		test('exhaustive: bounds are the tightest box inside the canvas around every set pixel, and area counts them', function (assert) {
			let count = 0;
			const bad: string[] = [];
			for (let w = 0; w <= 4; w++)
				for (let h = 0; h <= 4; h++) {
					if (w * h > 12) continue;
					for (const m of binaryMasks(w, h)) {
						const set: [number, number][] =
							[];
						m.data.forEach(
							(v, i) =>
								v &&
								set.push([
									i % w,
									Math.floor(
										i /
											w,
									),
								]),
						);
						const b = maskBounds(m);
						const xs = set.map((p) => p[0]);
						const ys = set.map((p) => p[1]);
						const ok =
							maskArea(m) ===
								set.length &&
							(set.length === 0
								? b === null
								: b !== null &&
									b.x ===
										Math.min(
											...xs,
										) &&
									b.y ===
										Math.min(
											...ys,
										) &&
									b.x +
										b.w -
										1 ===
										Math.max(
											...xs,
										) &&
									b.y +
										b.h -
										1 ===
										Math.max(
											...ys,
										) &&
									b.x +
										b.w <=
										w &&
									b.y +
										b.h <=
										h);
						if (!ok)
							bad.push(
								`${w}x${h} ${m.data.join()}`,
							);
						count++;
					}
				}
			assert.deepEqual(bad, []);
			assert.strictEqual(
				count,
				9427,
				'every binary mask of w, h in 0..4 with w*h <= 12',
			);
		});

		test('exhaustive: feathering keeps the canvas and every value between the mask minimum and maximum', function (assert) {
			let count = 0;
			const bad: string[] = [];
			for (const m of [
				...binaryMasks(3, 3),
				...binaryMasks(4, 2),
			])
				for (let radius = 0; radius <= 9; radius++) {
					const f = featherMask(m, radius);
					const lo = Math.min(...m.data);
					const hi = Math.max(...m.data);
					if (
						f.width !== m.width ||
						f.height !== m.height ||
						f.data.length !==
							m.data.length ||
						f.data.some(
							(v) => v < lo || v > hi,
						)
					)
						bad.push(
							`${m.width}x${m.height} ${m.data.join()} r${radius}`,
						);
					count++;
				}
			assert.deepEqual(bad, []);
			assert.strictEqual(
				count,
				7680,
				'every binary 3x3 and 4x2 mask x radius 0..9',
			);
		});

		test('exhaustive: the wand floods the 4-connected region of the seed colour, global picks every pixel of it, and a seed off the canvas selects nothing', function (assert) {
			let count = 0;
			const bad: string[] = [];
			for (const [w, h] of [
				[3, 3],
				[4, 2],
			] as const) {
				const n = w * h;
				for (let bits = 0; bits < 2 ** n; bits++) {
					const colour = (i: number) =>
						bits & (1 << i) ? 1 : 0;
					const px = new Uint8ClampedArray(n * 4);
					for (let i = 0; i < n; i++)
						px.set(
							colour(i)
								? [
										10,
										20,
										30,
										255,
									]
								: [
										0,
										0,
										0,
										255,
									],
							i * 4,
						);
					const image = {
						data: px,
						width: w,
						height: h,
					} as ImageData;
					for (let seed = 0; seed < n; seed++)
						for (const tolerance of [
							0, 29, 30,
						]) {
							const same = (
								i: number,
							) =>
								tolerance >=
									30 ||
								colour(i) ===
									colour(
										seed,
									);
							const region = new Set([
								seed,
							]);
							const queue = [seed];
							while (queue.length) {
								const i =
									queue.pop()!;
								const x = i % w;
								for (const j of [
									x > 0
										? i -
											1
										: -1,
									x <
									w - 1
										? i +
											1
										: -1,
									i - w,
									i + w,
								])
									if (
										j >=
											0 &&
										j <
											n &&
										!region.has(
											j,
										) &&
										same(
											j,
										)
									) {
										region.add(
											j,
										);
										queue.push(
											j,
										);
									}
							}
							const sx =
								(seed % w) +
								0.25;
							const sy =
								Math.floor(
									seed /
										w,
								) + 0.75;
							const flood = floodMask(
								image,
								sx,
								sy,
								tolerance,
							).data;
							const global =
								globalMask(
									image,
									sx,
									sy,
									tolerance,
								).data;
							for (
								let i = 0;
								i < n;
								i++
							)
								if (
									flood[
										i
									] !==
										(region.has(
											i,
										)
											? 255
											: 0) ||
									global[
										i
									] !==
										(same(
											i,
										)
											? 255
											: 0)
								) {
									bad.push(
										`${w}x${h} bits ${bits} seed ${seed} tol ${tolerance}`,
									);
									break;
								}
							count++;
						}
					for (const [sx, sy] of [
						[-0.5, 0],
						[w, 0],
						[0, -0.5],
						[0, h],
					])
						if (
							maskArea(
								floodMask(
									image,
									sx!,
									sy!,
									255,
								),
							) ||
							maskArea(
								globalMask(
									image,
									sx!,
									sy!,
									255,
								),
							)
						)
							bad.push(
								`off-canvas seed ${sx},${sy}`,
							);
				}
			}
			assert.deepEqual(bad, []);
			assert.strictEqual(
				count,
				512 * 9 * 3 + 256 * 8 * 3,
				'every two-colour 3x3 and 4x2 image x every pixel seed x tolerance 0, 29, 30',
			);
		});

		(hasDom ? test : test.skip)(
			'exhaustive (browser): a lasso with integer rectangle corners selects the same pixels as the marquee',
			function (assert) {
				let count = 0;
				const [w, h] = [3, 2];
				for (let x0 = -1; x0 <= w + 1; x0++)
					for (let x1 = x0 + 1; x1 <= w + 1; x1++)
						for (
							let y0 = -1;
							y0 <= h + 1;
							y0++
						)
							for (
								let y1 = y0 + 1;
								y1 <= h + 1;
								y1++
							) {
								const poly =
									polygonMask(
										w,
										h,
										[
											{
												x: x0,
												y: y0,
											},
											{
												x: x1,
												y: y0,
											},
											{
												x: x1,
												y: y1,
											},
											{
												x: x0,
												y: y1,
											},
										],
									);
								if (
									poly.data.join() !==
									rectMask(
										w,
										h,
										x0,
										y0,
										x1,
										y1,
									).data.join()
								)
									assert.ok(
										false,
										`${x0},${y0} ${x1},${y1}`,
									);
								count++;
							}
				assert.strictEqual(
					count,
					150,
					'a 3x2 canvas x every integer rectangle with corners in -1..w+1 x -1..h+1',
				);
			},
		);

		(hasDom ? test : test.skip)(
			'grow keeps the mask inside it, shrink stays inside the mask, both on the same canvas',
			function (assert) {
				holds(
					assert,
					fc.property(
						fc.integer({ min: 1, max: 12 }),
						fc.integer({ min: 1, max: 12 }),
						fc.array(fc.boolean(), {
							minLength: 144,
							maxLength: 144,
						}),
						fc.integer({ min: 1, max: 4 }),
						(w, h, bits, r) => {
							const m: PixelMask = {
								width: w,
								height: h,
								data: Uint8Array.from(
									{
										length:
											w *
											h,
									},
									(
										_,
										i,
									) =>
										bits[
											i
										]
											? 255
											: 0,
								),
							};
							const g = growMask(
								m,
								r,
							);
							const s = shrinkMask(
								m,
								r,
							);
							return (
								g.width === w &&
								g.height ===
									h &&
								g.data
									.length ===
									w * h &&
								s.width === w &&
								s.height ===
									h &&
								s.data
									.length ===
									w * h &&
								m.data.every(
									(
										v,
										i,
									) =>
										(!v ||
											g
												.data[
												i
											]) &&
										(!s
											.data[
											i
										] ||
											v),
								)
							);
						},
					),
					100,
				);
			},
		);
	});

	module('crop', function () {
		// short side below CROP_MIN
		test.todo(
			'draggedCrop with a ratio keeps both sides at least CROP_MIN',
			function (assert) {
				const got = draggedCrop(
					{ x: 0, y: 0, w: 50, h: 50 },
					1,
					1,
					0,
					0,
					{ width: 100, height: 100 },
					16 / 9,
				);
				assert.ok(
					got.w >= 8 && got.h >= 8,
					JSON.stringify(got),
				);
			},
		);
	});

	module('file', function () {
		test('packing a document and unpacking it gives the same document', async function (assert) {
			const num = fc
				.double({ min: -1e6, max: 1e6, noNaN: true })
				.map((d) => d || 0);
			const flags = fc.record({
				visible: fc.boolean(),
				locked: fc.boolean(),
				opacity: fc
					.double({ min: 0, max: 1, noNaN: true })
					.map((d) => d || 0),
			});
			const doc = fc
				.record({
					name: fc.string(),
					width: fc.integer({
						min: 1,
						max: 8000,
					}),
					height: fc.integer({
						min: 1,
						max: 8000,
					}),
					forest: fc.constantFrom(...upTo(4)),
					nodes: fc.array(
						fc.record({
							flags,
							x: num,
							y: num,
							raster: fc.boolean(),
						}),
						{ minLength: 4, maxLength: 4 },
					),
					guides: fc.array(
						fc.record({
							id: fc.string(),
							axis: fc.constantFrom(
								'x' as const,
								'y' as const,
							),
							pos: num,
						}),
						{ maxLength: 3 },
					),
				})
				.map(
					({
						name,
						width,
						height,
						forest,
						nodes,
						guides,
					}): SubstrataDoc => ({
						...createEmptyDoc(name, {
							width,
							height,
							resolution: 72,
							bitDepth: 8,
							colourMode: 'rgb',
							background: null,
						}),
						guides,
						layers: build(
							forest,
							(l, i) => {
								const n =
									nodes[
										i
									]!;
								const out = {
									...l,
									...n.flags,
									transform: {
										...l.transform,
										x: n.x,
										y: n.y,
									},
								};
								return n.raster &&
									!isGroup(
										out,
									)
									? ({
											...out,
											kind: 'raster',
											blobHash: `h${i}`,
											naturalWidth: 10,
											fill: '#ffffff',
											params: undefined,
											stroke: undefined,
										} as unknown as Layer)
									: out;
							},
						),
					}),
				);
			await fc.assert(
				fc.asyncProperty(doc, async (d) => {
					const plain = JSON.parse(
						JSON.stringify(d),
					) as SubstrataDoc;
					const back = await unpackSubstrata(
						await (
							await packSubstrata(
								plain,
							)
						).arrayBuffer(),
					);
					return (
						JSON.stringify(back) ===
						JSON.stringify(plain)
					);
				}),
				{ seed: SEED, numRuns: 100 },
			);
			assert.ok(true);
		});
	});

	module('editor markdown', function () {
		const text = fc
			.string({
				unit: fc.constantFrom(
					...'ab 1.*_`#>-+[]()!\\|~&<:',
				),
				minLength: 1,
				maxLength: 12,
			})
			.filter((s) => s.trim() === s && !s.includes('  '));
		const roundTrips = (paragraphs: string[]) => {
			const doc = schema.node(
				'doc',
				null,
				paragraphs.map((t) =>
					schema.node('paragraph', null, [
						schema.text(t),
					]),
				),
			);
			return parseMarkdown(serializeDoc(doc)).eq(doc);
		};
		const marker = /^(\d+[.)]|\+)(\s|$)|^\d+\)/;

		test('serialising then parsing gives back paragraphs of markdown punctuation that do not start with a list marker', function (assert) {
			holds(
				assert,
				fc.property(
					fc.array(
						text.filter(
							(t) => !marker.test(t),
						),
						{ minLength: 1, maxLength: 3 },
					),
					roundTrips,
				),
				1000,
			);
		});

		// list markers go unescaped
		test.todo(
			'serialising then parsing gives back any paragraph text',
			function (assert) {
				for (const t of ['+', '1.', '1)', '1) a'])
					assert.ok(roundTrips([t, 'a']), t);
			},
		);
	});
});
