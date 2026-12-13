// usage: bun scripts/verify/proofs/substrata.mjs
import {
	canRedo,
	canUndo,
	beginTransient,
	commitTransient,
	getSnapshot,
	isGestureActive,
	redo,
	rollbackTransient,
	setDoc,
	undo,
	update,
	updateTransient,
} from '../../../app/lib/substrata/doc-store.ts';
import {
	createEmptyDoc,
	identityTransform,
} from '../../../app/lib/substrata/doc-model.ts';
import {
	deleteLayers,
	duplicateLayers,
	groupLayers,
	moveLayer,
	reorderLayers,
	setSiblingOrder,
	ungroupLayer,
} from '../../../app/lib/substrata/layer-ops.ts';
import { findLayer } from '../../../app/lib/substrata/layer-tree.ts';
import {
	getSelectedLayerIds,
	setSelection,
} from '../../../app/lib/substrata/selection.ts';
import {
	CROP_RATIOS,
	draggedCrop,
	fittedCrop,
} from '../../../app/lib/substrata/crop-ratio.ts';
import { computeSnap } from '../../../app/lib/substrata/snap-engine.ts';
import {
	rectMask,
	snapToEdge,
} from '../../../app/lib/substrata/select-mask.ts';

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
				.map((w) =>
					typeof w === 'string' ? w : JSON.stringify(w),
				)
				.join(' '),
		);
}

const HISTORY_LENGTH = 7;

function historyStep(model, cmd, serial) {
	const fresh = (d) => ({ ...d, name: `s${serial}` });
	switch (cmd) {
		case 'U':
			update(fresh);
			model.undo.push(model.cur);
			model.redo = [];
			model.cur = getSnapshot();
			break;
		case 'N':
			update((d) => d);
			break;
		case 'Z':
			undo();
			if (!model.base && model.undo.length) {
				model.redo.push(model.cur);
				model.cur = model.undo.pop();
			}
			break;
		case 'Y':
			redo();
			if (!model.base && model.redo.length) {
				model.undo.push(model.cur);
				model.cur = model.redo.pop();
			}
			break;
		case 'B':
			beginTransient();
			model.base = model.cur;
			break;
		case 'T':
			updateTransient(fresh);
			model.cur = getSnapshot();
			break;
		case 'R':
			rollbackTransient();
			if (model.base) model.cur = model.base;
			model.base = null;
			break;
		case 'C':
			commitTransient();
			if (model.base && model.cur !== model.base) {
				model.undo.push(model.base);
				model.redo = [];
			}
			model.base = null;
			break;
	}
}

function historyAgrees(model, seq) {
	must(getSnapshot() === model.cur, 'snapshot differs after', seq);
	must(canUndo() === model.undo.length > 0, 'canUndo differs after', seq);
	must(canRedo() === model.redo.length > 0, 'canRedo differs after', seq);
	must(
		isGestureActive() === (model.base !== null),
		'gesture flag differs after',
		seq,
	);
}

function proveHistory() {
	const initial = createEmptyDoc('s');
	let count = 0;
	const seq = [];
	const run = () => {
		rollbackTransient();
		setDoc(initial);
		const model = { cur: initial, undo: [], redo: [], base: null };
		seq.forEach((cmd, i) => {
			historyStep(model, cmd, i);
			historyAgrees(model, seq.slice(0, i + 1).join(''));
		});
		const tail = [
			'C',
			...model.undo.map(() => 'Z'),
			...model.undo.map(() => 'Y'),
			...model.redo.map(() => 'Y'),
		];
		tail.forEach((cmd, i) => {
			historyStep(model, cmd, seq.length + i);
			historyAgrees(model, seq.join('') + '+' + tail.join(''));
		});
		count++;
	};
	const extend = (active) => {
		if (seq.length) run();
		if (seq.length === HISTORY_LENGTH) return;
		for (const cmd of active ? 'ZYTRC' : 'UNZYBRC') {
			seq.push(cmd);
			extend(
				cmd === 'B' ? true : 'RC'.includes(cmd) ? false : active,
			);
			seq.pop();
		}
	};
	extend(false);
	return count;
}

claim(
	'history: update, undo, redo, gestures match a two-stack model at every step; draining undo then redo revisits the same documents by reference',
	`command strings of length 1..${HISTORY_LENGTH} over update/no-op update/undo/redo outside a gesture and updateTransient/undo/redo inside, with begin/rollback/commit`,
	proveHistory,
);

claim(
	'history: the undo stack holds at most 100 steps, the newest ones',
	'n consecutive updates, n in 0..250',
	() => {
		for (let n = 0; n <= 250; n++) {
			rollbackTransient();
			const docs = [createEmptyDoc('s')];
			setDoc(docs[0]);
			for (let i = 0; i < n; i++) {
				update((d) => ({ ...d, name: `s${i}` }));
				docs.push(getSnapshot());
			}
			let depth = 0;
			while (canUndo()) {
				undo();
				depth++;
				must(
					getSnapshot() === docs[n - depth],
					'undo skipped a step at n',
					n,
					'depth',
					depth,
				);
			}
			must(depth === Math.min(n, 100), 'depth', depth, 'at n', n);
		}
		return 251;
	},
);

const base = (id) => ({
	id,
	name: id,
	visible: true,
	locked: false,
	opacity: 1,
	blendMode: 'source-over',
	transform: identityTransform(),
	filters: [],
	effects: [],
});
const leaf = (id) => ({
	...base(id),
	kind: 'shape',
	params: { shape: 'rectangle', width: 10, height: 10, cornerRadius: 0 },
	fill: '#000000',
	stroke: null,
});
const group = (id, children) => ({ ...base(id), kind: 'group', children });

const forestMemo = new Map([[0, [[]]]]);
function forests(n) {
	const hit = forestMemo.get(n);
	if (hit) return hit;
	const out = [];
	for (let k = 1; k <= n; k++) {
		const firsts = [...(k === 1 ? [null] : []), ...forests(k - 1)];
		for (const first of firsts)
			for (const rest of forests(n - k)) out.push([first, ...rest]);
	}
	forestMemo.set(n, out);
	return out;
}

function build(forest) {
	let n = 0;
	const make = (s) => {
		const id = `n${n++}`;
		return s === null ? leaf(id) : group(id, s.map(make));
	};
	return forest.map(make);
}

const upTo = (n) =>
	Array.from({ length: n + 1 }, (_, i) => forests(i)).flat();

function load(forest) {
	rollbackTransient();
	setSelection([]);
	setDoc({ ...createEmptyDoc('p'), layers: build(forest) });
	return getSnapshot();
}

const tree = (layers) =>
	layers.map((l) => ({
		id: l.id,
		kids: l.kind === 'group' ? tree(l.children) : null,
	}));
const sig = (t) => JSON.stringify(t);
const idsOf = (t, into = []) => {
	for (const n of t) {
		into.push(n.id);
		if (n.kids) idsOf(n.kids, into);
	}
	return into;
};
const nodeOf = (t, id) => {
	for (const n of t) {
		if (n.id === id) return n;
		const hit = n.kids && nodeOf(n.kids, id);
		if (hit) return hit;
	}
	return null;
};
const homeOf = (t, id) => {
	if (t.some((n) => n.id === id)) return t;
	for (const n of t) {
		const hit = n.kids && homeOf(n.kids, id);
		if (hit) return hit;
	}
	return null;
};
const lists = (t, into = [t]) => {
	for (const n of t)
		if (n.kids) {
			into.push(n.kids);
			lists(n.kids, into);
		}
	return into;
};
const unique = (ids) => new Set(ids).size === ids.length;
const subsets = (items) =>
	Array.from({ length: 2 ** items.length }, (_, mask) =>
		items.filter((_, i) => mask & (1 << i)),
	);

function settled(before, changed, what) {
	const after = getSnapshot();
	if (!changed) {
		must(after === before, 'document replaced by a no-op:', what);
		must(!canUndo(), 'undo step recorded by a no-op:', what);
		return after;
	}
	must(after !== before, 'no change:', what);
	must(unique(idsOf(tree(after.layers))), 'duplicate id after', what);
	undo();
	must(getSnapshot() === before, 'undo did not restore:', what);
	redo();
	must(getSnapshot() === after, 'redo did not reapply:', what);
	return after;
}

const LAYER_NODES = 5;

claim(
	'moveLayer: the node lands in the asked list at the clamped index, every other layer keeps its place and identity, illegal targets and same-slot drops change nothing, undo restores',
	`forests of 0..${LAYER_NODES} layers x node x target (root, every layer, a missing id) x index -1..n+1`,
	() => {
		let count = 0;
		for (const forest of upTo(LAYER_NODES)) {
			const t0 = tree(build(forest));
			const ids = idsOf(t0);
			for (const id of ids)
				for (const parent of [null, ...ids, 'missing'])
					for (let index = -1; index <= ids.length + 1; index++) {
						const what = [sig(t0), id, parent, index];
						const before = load(forest);
						const node = findLayer(before.layers, id);
						moveLayer(id, parent, index);
						const want = structuredClone(t0);
						const moved = nodeOf(want, id);
						const target = parent && nodeOf(want, parent);
						const legal =
							parent === null ||
							(target &&
								target.kids &&
								!idsOf([moved]).includes(parent));
						if (legal) {
							const home = homeOf(want, id);
							home.splice(home.indexOf(moved), 1);
							const dest = parent ? target.kids : want;
							dest.splice(
								Math.max(0, Math.min(index, dest.length)),
								0,
								moved,
							);
						}
						const changed = sig(want) !== sig(t0);
						const after = settled(before, changed, what);
						must(
							sig(tree(after.layers)) === sig(want),
							'wrong tree',
							what,
							sig(tree(after.layers)),
						);
						must(
							findLayer(after.layers, id) === node,
							'moved node rebuilt',
							what,
						);
						count++;
					}
		}
		return count;
	},
);

claim(
	'reorderLayers: a permutation of one sibling list; front and back gather the selection at an end, forward and backward step each selected layer one slot past an unselected one; nothing else moves; undo restores',
	`forests of 0..${LAYER_NODES} layers x every id subset x 4 directions`,
	() => {
		let count = 0;
		for (const forest of upTo(LAYER_NODES)) {
			const t0 = tree(build(forest));
			for (const picked of subsets(idsOf(t0)))
				for (const dir of ['front', 'forward', 'backward', 'back']) {
					const what = [sig(t0), picked, dir];
					const before = load(forest);
					reorderLayers(picked, dir);
					const want = structuredClone(t0);
					const home = picked.length ? homeOf(want, picked[0]) : null;
					if (
						home &&
						picked.every((id) => home.some((n) => n.id === id))
					) {
						const on = (n) => picked.includes(n.id);
						const order = [...home];
						const next = new Array(order.length);
						if (dir === 'front' || dir === 'back') {
							const a = order.filter((n) => on(n) === (dir === 'back'));
							const b = order.filter((n) => on(n) !== (dir === 'back'));
							next.splice(0, next.length, ...a, ...b);
						} else {
							const step = dir === 'forward' ? 1 : -1;
							const rest = [];
							order.forEach((n, i) => {
								const beyond =
									step === 1
										? order.slice(i + 1)
										: order.slice(0, i);
								if (!on(n)) rest.push(n);
								else
									next[
										beyond.some((m) => !on(m)) ? i + step : i
									] = n;
							});
							for (let i = 0; i < next.length; i++)
								if (!next[i]) next[i] = rest.shift();
						}
						home.splice(0, home.length, ...next);
					}
					const after = settled(before, sig(want) !== sig(t0), what);
					must(
						sig(tree(after.layers)) === sig(want),
						'wrong order',
						what,
						sig(tree(after.layers)),
					);
					for (const id of idsOf(t0))
						must(
							findLayer(after.layers, id) === findLayer(before.layers, id) ||
								findLayer(before.layers, id).kind === 'group',
							'leaf rebuilt',
							what,
						);
					count++;
				}
		}
		return count;
	},
);

claim(
	'groupLayers then ungroupLayer: siblings group into the topmost member slot keeping member and non-member order; ungroup puts the members back in that slot, restoring the original tree when they were adjacent; non-siblings and fewer than two ids are refused; undo restores',
	`forests of 0..${LAYER_NODES} layers x every id subset, ids passed in document order and reversed`,
	() => {
		let count = 0;
		for (const forest of upTo(LAYER_NODES)) {
			const t0 = tree(build(forest));
			for (const inOrder of subsets(idsOf(t0)))
				for (const picked of [inOrder, [...inOrder].reverse()]) {
					const what = [sig(t0), picked];
					const before = load(forest);
					const gid = groupLayers(picked);
					const home = picked.length ? homeOf(t0, picked[0]) : null;
					const legal =
						picked.length >= 2 &&
						home &&
						picked.every((id) => home.some((n) => n.id === id));
					count++;
					if (!legal) {
						must(gid === null, 'grouped an illegal pick', what);
						settled(before, false, what);
						continue;
					}
					const on = (n) => picked.includes(n.id);
					const top = home.findLastIndex(on);
					const want = structuredClone(t0);
					const wantHome = homeOf(want, picked[0]);
					const members = wantHome.filter(on);
					const made = { id: gid, kids: members };
					wantHome.splice(
						0,
						wantHome.length,
						...wantHome.slice(0, top).filter((n) => !on(n)),
						made,
						...wantHome.slice(top + 1),
					);
					const grouped = getSnapshot();
					must(
						sig(tree(grouped.layers)) === sig(want),
						'wrong grouping',
						what,
						sig(tree(grouped.layers)),
					);
					must(
						findLayer(grouped.layers, gid).children.every(
							(c) => c === findLayer(before.layers, c.id),
						),
						'member rebuilt',
						what,
					);
					must(
						sig(getSelectedLayerIds()) === sig([gid]),
						'group not selected',
						what,
					);
					ungroupLayer(gid);
					const flat = getSnapshot();
					wantHome.splice(wantHome.indexOf(made), 1, ...members);
					must(
						sig(tree(flat.layers)) === sig(want),
						'wrong ungrouping',
						what,
						sig(tree(flat.layers)),
					);
					const first = home.findIndex(on);
					if (top - first + 1 === members.length)
						must(
							sig(want) === sig(t0),
							'adjacent members did not round-trip',
							what,
						);
					must(
						sig(getSelectedLayerIds()) === sig(members.map((m) => m.id)),
						'members not selected',
						what,
					);
					undo();
					must(getSnapshot() === grouped, 'undo of ungroup', what);
					undo();
					must(getSnapshot() === before, 'undo of group', what);
					must(!canUndo(), 'extra undo step', what);
				}
		}
		return count;
	},
);

claim(
	'ungroupLayer then groupLayers: children take the group slot in order, and regrouping two or more of them rebuilds the same tree under a new group id',
	`forests of 0..${LAYER_NODES} layers x every layer id`,
	() => {
		let count = 0;
		for (const forest of upTo(LAYER_NODES)) {
			const t0 = tree(build(forest));
			for (const id of idsOf(t0)) {
				const what = [sig(t0), id];
				const before = load(forest);
				ungroupLayer(id);
				const want = structuredClone(t0);
				const node = nodeOf(want, id);
				const home = homeOf(want, id);
				if (node.kids) home.splice(home.indexOf(node), 1, ...node.kids);
				// empty group vanishes
				const after = settled(before, node.kids !== null, what);
				must(
					sig(tree(after.layers)) === sig(want),
					'wrong ungrouping',
					what,
				);
				count++;
				if (!node.kids || node.kids.length < 2) continue;
				const gid = groupLayers(node.kids.map((k) => k.id));
				must(
					sig(tree(getSnapshot().layers)) ===
						sig(t0).replace(`"${id}"`, `"${gid}"`),
					'regrouping differs',
					what,
				);
			}
		}
		return count;
	},
);

claim(
	'deleteLayers: removes exactly the picked layers and their descendants, keeps the rest in order and by identity, prunes the selection to what is left; undo restores',
	`forests of 0..${LAYER_NODES} layers x every id subset`,
	() => {
		let count = 0;
		for (const forest of upTo(LAYER_NODES)) {
			const t0 = tree(build(forest));
			const ids = idsOf(t0);
			for (const picked of subsets(ids)) {
				const what = [sig(t0), picked];
				const before = load(forest);
				setSelection(ids);
				deleteLayers(picked);
				const prune = (t) =>
					t
						.filter((n) => !picked.includes(n.id))
						.map((n) => ({
							id: n.id,
							kids: n.kids && prune(n.kids),
						}));
				const want = prune(t0);
				const after = settled(before, picked.length > 0, what);
				must(
					sig(tree(after.layers)) === sig(want),
					'wrong tree',
					what,
				);
				must(
					sig(getSelectedLayerIds()) === sig(ids.filter((id) => idsOf(want).includes(id))),
					'selection not pruned',
					what,
				);
				for (const n of want)
					if (sig([n]) === sig([nodeOf(t0, n.id)]))
						must(
							findLayer(after.layers, n.id) === findLayer(before.layers, n.id),
							'untouched branch rebuilt',
							what,
						);
				count++;
			}
		}
		return count;
	},
);

claim(
	'duplicateLayers: every original stays exactly once, each topmost picked layer gains one copy directly after it with the same shape, all-new ids and leaves moved by +24/+24, and the copies become the selection; undo restores',
	`forests of 0..${LAYER_NODES} layers x every id subset`,
	() => {
		let count = 0;
		for (const forest of upTo(LAYER_NODES)) {
			const t0 = tree(build(forest));
			const ids = idsOf(t0);
			const blank = (t) => sig(t).replace(/"id":"[^"]*"/g, '"id":""');
			for (const picked of subsets(ids)) {
				const what = [sig(t0), picked];
				const before = load(forest);
				duplicateLayers(picked);
				const tops = picked.filter(
					(id) =>
						!picked.some(
							(p) => p !== id && idsOf([nodeOf(t0, p)]).includes(id),
						),
				);
				const after = settled(before, tops.length > 0, what);
				const t1 = tree(after.layers);
				const copies = [];
				const strip = (t) =>
					t.flatMap((n, i) => {
						const src = t[i - 1];
						if (src && tops.includes(src.id) && !ids.includes(n.id)) {
							must(blank([n]) === blank([src]), 'copy shape', what);
							copies.push(n);
							return [];
						}
						return [{ id: n.id, kids: n.kids && strip(n.kids) }];
					});
				must(sig(strip(t1)) === sig(t0), 'originals disturbed', what, sig(t1));
				must(copies.length === tops.length, 'copy count', what);
				must(
					idsOf(copies).every((id) => !ids.includes(id)),
					'copy reuses an id',
					what,
				);
				must(
					sig([...getSelectedLayerIds()].sort()) ===
						sig(copies.map((c) => c.id).sort()),
					'copies not selected',
					what,
				);
				for (const c of copies) {
					const walk = (l) =>
						l.kind === 'group'
							? l.children.every(walk) &&
								l.transform.x === 0 &&
								l.transform.y === 0
							: l.transform.x === 24 && l.transform.y === 24;
					must(walk(findLayer(after.layers, c.id)), 'nudge', what);
				}
				count++;
			}
		}
		return count;
	},
);

const ORDER_NODES = 4;

claim(
	'setSiblingOrder: the list becomes the given order when that is a permutation of it, and is left alone otherwise, so no layer is dropped or repeated',
	`forests of 0..${ORDER_NODES} layers x sibling list x every id string of the list's length over its ids plus a foreign id`,
	() => {
		let count = 0;
		for (const forest of upTo(ORDER_NODES)) {
			const t0 = tree(build(forest));
			for (const home of lists(t0)) {
				const parent =
					home === t0
						? null
						: idsOf(t0).find((id) => nodeOf(t0, id).kids === home);
				const alphabet = [...home.map((n) => n.id), 'missing'];
				const m = home.length;
				for (let code = 0; code < alphabet.length ** m; code++) {
					const order = Array.from(
						{ length: m },
						(_, i) =>
							alphabet[
								Math.floor(code / alphabet.length ** i) %
									alphabet.length
							],
					);
					const what = [sig(t0), parent, order];
					const before = load(forest);
					setSiblingOrder(parent, order);
					const valid =
						unique(order) && order.every((id) => id !== 'missing');
					const want = structuredClone(t0);
					const wantHome = parent ? nodeOf(want, parent).kids : want;
					if (valid)
						wantHome.splice(
							0,
							m,
							...order.map((id) => home.find((n) => n.id === id)),
						);
					const after = getSnapshot();
					must(
						sig(tree(after.layers)) === sig(want),
						'wrong order',
						what,
						sig(tree(after.layers)),
					);
					count++;
				}
			}
		}
		return count;
	},
);

const CROP_MIN = 8;
const ASPECTS = CROP_RATIOS.map((r) => r.ratio).filter((r) => r !== null);

claim(
	'fittedCrop: the crop lies inside the layer, is centred to the pixel, keeps the ratio to one pixel and touches both edges of one axis',
	`layer sizes 1..200 x 1..200 x every crop ratio (${ASPECTS.length})`,
	() => {
		let count = 0;
		for (let W = 1; W <= 200; W++)
			for (let H = 1; H <= 200; H++)
				for (const a of ASPECTS) {
					const c = fittedCrop(a, { width: W, height: H });
					const what = [W, H, a, c];
					must(
						c.x >= 0 && c.y >= 0 && c.w >= 1 && c.h >= 1 &&
							c.x + c.w <= W && c.y + c.h <= H,
						'outside the layer',
						what,
					);
					must(
						Math.abs(2 * c.x + c.w - W) <= 1 &&
							Math.abs(2 * c.y + c.h - H) <= 1,
						'off centre',
						what,
					);
					must(
						(c.w === W && Math.abs(c.h - W / a) <= 1) ||
							(c.h === H && Math.abs(c.w - H * a) <= 1),
						'not the largest fit',
						what,
					);
					count++;
				}
		return count;
	},
);

const CROP_DIMS = [4, 10];

claim(
	'draggedCrop: the crop stays inside the layer; free drags move only the dragged edges, keep the opposite edges, stop CROP_MIN short of them, reach the pointer when it is in range and repeat to the same rect; ratio drags keep the opposite corner or the other axis centred and the ratio to 1 + ratio pixels',
	`layers ${CROP_DIMS.join('/')} x ${CROP_DIMS.join('/')} x every integer start crop inside x 8 handles x integer pointer -1..size+1 on each dragged axis x ratio free/${ASPECTS.map((a) => +a.toFixed(3)).join('/')}`,
	() => {
		let count = 0;
		const rects = (size) => {
			const out = [];
			for (let p = 0; p < size; p++)
				for (let s = 1; p + s <= size; s++) out.push([p, s]);
			return out;
		};
		const pointers = (h, size) =>
			h ? Array.from({ length: size + 3 }, (_, i) => i - 1) : [0];
		for (const W of CROP_DIMS)
			for (const H of CROP_DIMS) {
				const dims = { width: W, height: H };
				for (const [x, w] of rects(W))
					for (const [y, h] of rects(H)) {
						const s = { x, y, w, h };
						for (const hx of [-1, 0, 1])
							for (const hy of [-1, 0, 1]) {
								if (!hx && !hy) continue;
								for (const lx of pointers(hx, W))
									for (const ly of pointers(hy, H))
										for (const a of [null, ...ASPECTS]) {
											const c = draggedCrop(s, hx, hy, lx, ly, dims, a);
											const what = [W, H, s, hx, hy, lx, ly, a, c];
											must(
												c.x >= 0 && c.y >= 0 && c.x + c.w <= W && c.y + c.h <= H,
												'outside the layer',
												what,
											);
											// sub-2px rounds to zero
											if (Math.min(w, h) >= 2)
												must(c.w >= 1 && c.h >= 1, 'empty crop', what);
											const axes = [
												[x, w, hx, lx, c.x, c.w, W],
												[y, h, hy, ly, c.y, c.h, H],
											];
											if (a === null) {
												for (const [p, n, hd, l, rp, rn, size] of axes) {
													if (!hd)
														must(rp === p && rn === n, 'undragged axis moved', what);
													else {
														const keep = hd === 1 ? rp === p : rp + rn === p + n;
														must(keep, 'opposite edge moved', what);
														if (n >= CROP_MIN)
															must(rn >= CROP_MIN, 'below CROP_MIN', what);
														const lo = hd === 1 ? p + CROP_MIN : 0;
														const hi = hd === 1 ? size : p + n - CROP_MIN;
														if (l >= lo && l <= hi)
															must((hd === 1 ? rp + rn : rp) === l, 'edge missed the pointer', what);
													}
												}
												must(
													sig(draggedCrop(c, hx, hy, lx, ly, dims, a)) === sig(c),
													'repeat drag moved',
													what,
												);
											} else {
												must(Math.abs(c.w - c.h * a) <= 1 + a, 'ratio lost', what);
												for (const [p, n, hd, , rp, rn, size] of axes) {
													if (hd === 1) must(rp === p, 'opposite edge moved', what);
													else if (hd === -1) must(rp + rn === p + n, 'opposite edge moved', what);
													else
														must(
															Math.abs(2 * rp + rn - (2 * p + n)) <= 2 ||
																rp === 0 || rp + rn === size,
															'other axis not centred or clamped',
															what,
														);
												}
											}
											count++;
										}
							}
					}
			}
		return count;
	},
);

claim(
	'computeSnap: the correction is within the threshold on each axis, a correction names one guide, every guide is a field or grid line a probe of the moved box sits on, and snapping the moved box again corrects nothing',
	'a 24x16 artboard with no other box or one 4x6 box at 10,6 x box centre 0..24 x 0..16 in half steps x width 0/2/3/5 x height 0/2/3 x grid none/4/5 x threshold 0/1/2.5/8',
	() => {
		let count = 0;
		const fields = [[], [{ x: 10, y: 6, w: 4, h: 6 }]].map((others) => ({
			v: [0, 12, 24, ...others.flatMap((b) => [b.x - b.w / 2, b.x, b.x + b.w / 2])],
			h: [0, 8, 16, ...others.flatMap((b) => [b.y - b.h / 2, b.y, b.y + b.h / 2])],
		}));
		const probes = (c, size) => [c - size / 2, c, c + size / 2];
		for (const field of fields)
			for (let bx = 0; bx <= 24; bx += 0.5)
				for (let by = 0; by <= 16; by += 0.5)
					for (const w of [0, 2, 3, 5])
						for (const h of [0, 2, 3])
							for (const grid of [null, 4, 5])
								for (const t of [0, 1, 2.5, 8]) {
									const box = { x: bx, y: by, w, h };
									const r = computeSnap(box, field, grid, t);
									const what = [field.v.length, box, grid, t, r];
									must(Math.abs(r.dx) <= t && Math.abs(r.dy) <= t, 'beyond threshold', what);
									must(r.v.length <= 1 && r.h.length <= 1, 'more than one guide', what);
									must((r.dx === 0 || r.v.length) && (r.dy === 0 || r.h.length), 'correction without a guide', what);
									const moved = { x: bx + r.dx, y: by + r.dy, w, h };
									for (const [lines, all, c, size] of [
										[r.v, field.v, moved.x, w],
										[r.h, field.h, moved.y, h],
									])
										for (const line of lines) {
											must(probes(c, size).includes(line), 'guide off the box', what);
											must(all.includes(line) || (grid && line % grid === 0), 'guide is no line', what);
										}
									const again = computeSnap(moved, field, grid, t);
									must(again.dx === 0 && again.dy === 0, 'second snap moved', what, again);
									count++;
								}
		return count;
	},
);

claim(
	'snapToEdge: with no pixel of magnitude 24 or more whose centre is within the radius, the point stays; otherwise it moves to such a pixel centre, of the greatest magnitude and among those the nearest',
	'every 3x3 magnitude field over {0, 24, 200} and every 2x2 field over {0, 23, 24, 200} x point on {-0.5, 0, 0.5, 1.25, 1.5, 2.5, 3.5} per axis x radius 0.5/1/1.5/3',
	() => {
		let count = 0;
		const coords = [-0.5, 0, 0.5, 1.25, 1.5, 2.5, 3.5];
		const domains = [
			[3, 3, [0, 24, 200]],
			[2, 2, [0, 23, 24, 200]],
		];
		for (const [W, H, levels] of domains) {
			const n = W * H;
			for (let code = 0; code < levels.length ** n; code++) {
				const mag = Uint8Array.from(
					{ length: n },
					(_, i) => levels[Math.floor(code / levels.length ** i) % levels.length],
				);
				const field = { mag, width: W, height: H };
				for (const x of coords)
					for (const y of coords)
						for (const r of [0.5, 1, 1.5, 3]) {
							const got = snapToEdge(field, x, y, r);
							const what = [W, H, [...mag], x, y, r, got];
							const near = [];
							for (let i = 0; i < n; i++) {
								const d2 = ((i % W) + 0.5 - x) ** 2 + (Math.floor(i / W) + 0.5 - y) ** 2;
								if (d2 <= r * r && mag[i] >= 24) near.push({ i, d2, m: mag[i] });
							}
							if (!near.length) must(got.x === x && got.y === y, 'moved with no edge', what);
							else {
								const top = Math.max(...near.map((p) => p.m));
								const best = Math.min(...near.filter((p) => p.m === top).map((p) => p.d2));
								const hit = near.find(
									(p) => (p.i % W) + 0.5 === got.x && Math.floor(p.i / W) + 0.5 === got.y,
								);
								must(hit && hit.m === top && hit.d2 === best, 'not the strongest nearest edge', what);
							}
							count++;
						}
			}
		}
		return count;
	},
);

claim(
	'rectMask: the mask has the canvas size and selects exactly the pixels between the rounded corners, clipped to the canvas, whatever the corner order',
	'canvases 0..3 x 0..3 x corners with each coordinate -1..4 in half steps',
	() => {
		let count = 0;
		const coords = Array.from({ length: 11 }, (_, i) => i / 2 - 1);
		for (let W = 0; W <= 3; W++)
			for (let H = 0; H <= 3; H++)
				for (const x0 of coords)
					for (const x1 of coords)
						for (const y0 of coords)
							for (const y1 of coords) {
								const m = rectMask(W, H, x0, y0, x1, y1);
								const what = [W, H, x0, y0, x1, y1];
								must(m.width === W && m.height === H && m.data.length === W * H, 'canvas size', what);
								const xa = Math.round(Math.min(x0, x1));
								const xb = Math.round(Math.max(x0, x1));
								const ya = Math.round(Math.min(y0, y1));
								const yb = Math.round(Math.max(y0, y1));
								for (let i = 0; i < W * H; i++) {
									const px = i % W;
									const py = Math.floor(i / W);
									const want = px >= xa && px < xb && py >= ya && py < yb ? 255 : 0;
									must(m.data[i] === want, 'pixel', px, py, what);
								}
								count++;
							}
		return count;
	},
);

console.log(failures ? `FAILURES (${failures})` : 'ALL PASS');
process.exit(failures ? 1 : 0);
