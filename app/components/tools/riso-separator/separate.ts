import { zlibSync } from 'fflate';
import { ditherPlane, type DitherAlgorithm } from 'delphitools-v2/lib/dither';

/** sRGB, each channel 0 to 1. */
export type Rgb = readonly [number, number, number];

export type Screen = 'solid' | 'halftone' | 'dither';

export interface Layer {
	gamma: number;
	screen: Screen;
	angle: number;
	lpi: number;
	algorithm: DitherAlgorithm;
	grain: number;
}

export const MAX_INKS = 4;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export const toLinear = (v: number) =>
	v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;

const toEncoded = (v: number) =>
	v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;

const linear = (colour: Rgb): Rgb => [
	toLinear(colour[0]),
	toLinear(colour[1]),
	toLinear(colour[2]),
];

const ENCODE_STEPS = 65535;
const ENCODED_8 = Uint8ClampedArray.from({ length: ENCODE_STEPS + 1 }, (_, i) =>
	Math.round(toEncoded(i / ENCODE_STEPS) * 255),
);

/**
 * Ink coverages, 0 to 1, whose overprint on `paper` comes closest to
 * `target`; every colour linear. An ink at coverage d passes
 * 1 - d (1 - ink) of the light, so the print is multilinear in the
 * coverages and each one has a closed-form best value with the others held:
 * cyclic coordinate descent, clamped to the box.
 */
export function solve(
	target: Rgb,
	paper: Rgb,
	inks: readonly Rgb[],
	start?: ArrayLike<number>,
): number[] {
	const count = inks.length;
	const d = Array.from({ length: count }, (_, k) => start?.[k] ?? 0);
	for (let sweep = 0; sweep < 200; sweep++) {
		let moved = 0;
		for (let k = 0; k < count; k++) {
			let num = 0;
			let den = 0;
			for (let c = 0; c < 3; c++) {
				let rest = paper[c]!;
				for (let j = 0; j < count; j++)
					if (j !== k)
						rest *=
							1 -
							d[j]! *
								(1 -
									inks[
										j
									]![c]!);
				const pull = rest * (1 - inks[k]![c]!);
				num += pull * (rest - target[c]!);
				den += pull * pull;
			}
			const next = den > 1e-12 ? clamp01(num / den) : 0;
			moved = Math.max(moved, Math.abs(next - d[k]!));
			d[k] = next;
		}
		if (moved < 1e-6) break;
	}
	return d;
}

/** Steps per axis of the separation lattice over the sRGB cube. */
export const GRID = 33;

/** `solve` at every lattice point, `inks.length` coverages per point, b fastest. */
export function separationTable(
	paper: Rgb,
	inks: readonly Rgb[],
): Float32Array {
	const count = inks.length;
	const flat = linear(paper);
	const lit = inks.map(linear);
	const axis = Array.from({ length: GRID }, (_, i) =>
		toLinear(i / (GRID - 1)),
	);
	const table = new Float32Array(GRID ** 3 * count);
	let last: number[] | undefined;
	for (let r = 0; r < GRID; r++)
		for (let g = 0; g < GRID; g++)
			for (let b = 0; b < GRID; b++) {
				last = solve(
					[axis[r]!, axis[g]!, axis[b]!],
					flat,
					lit,
					last,
				);
				table.set(
					last,
					((r * GRID + g) * GRID + b) * count,
				);
			}
	return table;
}

const CORNER = Int32Array.from({ length: 256 }, (_, v) =>
	Math.min(Math.floor((v * (GRID - 1)) / 255), GRID - 2),
);
const FRACTION = Float32Array.from(
	{ length: 256 },
	(_, v) => (v * (GRID - 1)) / 255 - CORNER[v]!,
);

/**
 * Coverages (0 to 255) of pixels `from` to `to` into `planes`, by trilinear
 * reads of `table`. Transparency shows the paper.
 */
export function separateRange(
	rgba: Uint8ClampedArray,
	table: Float32Array,
	paper: Rgb,
	planes: Uint8Array[],
	from: number,
	to: number,
): void {
	const count = planes.length;
	const sums = new Float32Array(count);
	const under = paper.map((v) => v * 255);
	const strideR = GRID * GRID * count;
	const strideG = GRID * count;
	for (let p = from; p < to; p++) {
		const i = p * 4;
		let r = rgba[i]!;
		let g = rgba[i + 1]!;
		let b = rgba[i + 2]!;
		const a = rgba[i + 3]!;
		if (a < 255) {
			const k = a / 255;
			r = Math.round(r * k + under[0]! * (1 - k));
			g = Math.round(g * k + under[1]! * (1 - k));
			b = Math.round(b * k + under[2]! * (1 - k));
		}
		const tr = FRACTION[r]!;
		const tg = FRACTION[g]!;
		const tb = FRACTION[b]!;
		const base =
			CORNER[r]! * strideR +
			CORNER[g]! * strideG +
			CORNER[b]! * count;
		sums.fill(0);
		for (let corner = 0; corner < 8; corner++) {
			const dr = corner >> 2;
			const dg = (corner >> 1) & 1;
			const db = corner & 1;
			const w =
				(dr ? tr : 1 - tr) *
				(dg ? tg : 1 - tg) *
				(db ? tb : 1 - tb);
			if (!w) continue;
			const at =
				base + dr * strideR + dg * strideG + db * count;
			for (let k = 0; k < count; k++)
				sums[k]! += w * table[at + k]!;
		}
		for (let k = 0; k < count; k++)
			planes[k]![p] = Math.round(clamp01(sums[k]!) * 255);
	}
}

/** Coverage through a gamma: above 1 thins the mid tones. */
export function curve(gamma: number): Uint8Array {
	return Uint8Array.from({ length: 256 }, (_, v) =>
		Math.round(255 * (v / 255) ** gamma),
	);
}

// lowbias32
function noise(i: number): number {
	let x = i;
	x ^= x >>> 16;
	x = Math.imul(x, 0x7feb352d);
	x ^= x >>> 15;
	x = Math.imul(x, 0x846ca68b);
	x ^= x >>> 16;
	return (x >>> 0) / 4294967296;
}

const SPOT = 64;
let spot: Float32Array | undefined;

/**
 * Thresholds over one halftone cell, ranked from the Euclidean spot function
 * so a coverage of d inks exactly the share d of the cell.
 */
export function spotThresholds(): Float32Array {
	if (spot) return spot;
	const n = SPOT * SPOT;
	const value = new Float32Array(n);
	for (let y = 0; y < SPOT; y++)
		for (let x = 0; x < SPOT; x++)
			value[y * SPOT + x] =
				Math.cos((2 * Math.PI * (x + 0.5)) / SPOT) +
				Math.cos((2 * Math.PI * (y + 0.5)) / SPOT);
	const order = Array.from({ length: n }, (_, i) => i).sort(
		(a, b) => value[b]! - value[a]! || a - b,
	);
	spot = new Float32Array(n);
	order.forEach((i, rank) => (spot![i] = (rank + 0.5) / n));
	return spot;
}

/**
 * One plate's coverage (0 to 255) after its curve, grain and screen. Halftone
 * and dither give 0 or 255; `dpi` sets the halftone cell from its lines per inch.
 */
export function screen(
	coverage: Uint8Array,
	width: number,
	height: number,
	layer: Layer,
	dpi: number,
	seed: number,
): Uint8Array {
	const n = width * height;
	const shaped = curve(layer.gamma);
	const grain = layer.grain;
	const salt = Math.imul(seed + 1, 0x9e3779b9);
	const density = (i: number) => {
		const d = shaped[coverage[i]!]! / 255;
		return grain ? clamp01(d + grain * (noise(i ^ salt) - 0.5)) : d;
	};
	const out = new Uint8Array(n);
	if (layer.screen === 'solid') {
		for (let i = 0; i < n; i++)
			out[i] = Math.round(density(i) * 255);
		return out;
	}
	if (layer.screen === 'dither') {
		const plane = new Float32Array(n);
		for (let i = 0; i < n; i++) plane[i] = density(i) * 255;
		ditherPlane(plane, width, height, layer.algorithm, 2);
		for (let i = 0; i < n; i++) out[i] = plane[i]! >= 128 ? 255 : 0;
		return out;
	}
	const thresholds = spotThresholds();
	const cell = Math.max(2, dpi / Math.max(1, layer.lpi));
	const turn = (layer.angle * Math.PI) / 180;
	const cos = Math.cos(turn) / cell;
	const sin = Math.sin(turn) / cell;
	for (let y = 0, i = 0; y < height; y++) {
		const cy = y + 0.5;
		for (let x = 0; x < width; x++, i++) {
			const cx = x + 0.5;
			const u = cx * cos + cy * sin;
			const v = cy * cos - cx * sin;
			const fu = Math.min(
				SPOT - 1,
				((u - Math.floor(u)) * SPOT) | 0,
			);
			const fv = Math.min(
				SPOT - 1,
				((v - Math.floor(v)) * SPOT) | 0,
			);
			out[i] =
				density(i) > thresholds[fv * SPOT + fu]!
					? 255
					: 0;
		}
	}
	return out;
}

/** The plates multiplied over the paper, as opaque sRGB pixels. */
export function composite(
	plates: Uint8Array[],
	width: number,
	height: number,
	paper: Rgb,
	inks: readonly Rgb[],
): Uint8ClampedArray<ArrayBuffer> {
	const n = width * height;
	const out = new Uint8ClampedArray(n * 4);
	const [pr, pg, pb] = linear(paper);
	const passes = inks.map((ink) => {
		const lit = linear(ink);
		const table = new Float32Array(256 * 3);
		for (let v = 0; v < 256; v++)
			for (let c = 0; c < 3; c++)
				table[v * 3 + c] =
					1 - (v / 255) * (1 - lit[c]!);
		return table;
	});
	for (let i = 0, o = 0; i < n; i++, o += 4) {
		let r = pr;
		let g = pg;
		let b = pb;
		for (let k = 0; k < plates.length; k++) {
			const at = plates[k]![i]! * 3;
			const table = passes[k]!;
			r *= table[at]!;
			g *= table[at + 1]!;
			b *= table[at + 2]!;
		}
		out[o] = ENCODED_8[(r * ENCODE_STEPS + 0.5) | 0]!;
		out[o + 1] = ENCODED_8[(g * ENCODE_STEPS + 0.5) | 0]!;
		out[o + 2] = ENCODED_8[(b * ENCODE_STEPS + 0.5) | 0]!;
		out[o + 3] = 255;
	}
	return out;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++)
		c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

function chunk(type: string, data: Uint8Array): Uint8Array {
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
	out.set(data, 8);
	let crc = 0xffffffff;
	for (let i = 4; i < 8 + data.length; i++)
		crc = CRC[(crc ^ out[i]!) & 0xff]! ^ (crc >>> 8);
	view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
	return out;
}

/** An 8-bit greyscale PNG of a plate, black where it inks fully, at `dpi`. */
export function greyPng(
	plate: Uint8Array,
	width: number,
	height: number,
	dpi: number,
): Uint8Array<ArrayBuffer> {
	const raw = new Uint8Array((width + 1) * height);
	for (let y = 0; y < height; y++) {
		const row = y * (width + 1);
		for (let x = 0; x < width; x++)
			raw[row + 1 + x] = 255 - plate[y * width + x]!;
	}
	const header = new Uint8Array(13);
	const view = new DataView(header.buffer);
	view.setUint32(0, width);
	view.setUint32(4, height);
	header[8] = 8;
	const physical = new Uint8Array(9);
	const metres = new DataView(physical.buffer);
	const perMetre = Math.round(dpi / 0.0254);
	metres.setUint32(0, perMetre);
	metres.setUint32(4, perMetre);
	physical[8] = 1;
	const parts = [
		Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
		chunk('IHDR', header),
		chunk('pHYs', physical),
		chunk('IDAT', zlibSync(raw, { level: 6 })),
		chunk('IEND', new Uint8Array()),
	];
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

/** A plate's file name: its place, then the ink. */
export function plateName(index: number, ink: string): string {
	const slug = ink
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
	return `${index + 1}-${slug || 'ink'}.png`;
}

/** The centre square of a plane, averaged down to `side` by `side`. */
export function shrinkSquare(
	plane: Uint8Array,
	width: number,
	height: number,
	side: number,
): Uint8Array {
	const s = Math.min(width, height);
	const left = (width - s) >> 1;
	const top = (height - s) >> 1;
	if (s < side)
		return Uint8Array.from({ length: side * side }, (_, i) => {
			const y = ((((i / side) | 0) * s) / side) | 0;
			const x = (((i % side) * s) / side) | 0;
			return plane[(top + y) * width + left + x]!;
		});
	const sums = new Float64Array(side * side);
	const counts = new Uint32Array(side * side);
	for (let y = 0; y < s; y++) {
		const row = (((y * side) / s) | 0) * side;
		const at = (top + y) * width + left;
		for (let x = 0; x < s; x++) {
			const i = row + (((x * side) / s) | 0);
			sums[i]! += plane[at + x]!;
			counts[i]!++;
		}
	}
	return Uint8Array.from(sums, (sum, i) =>
		Math.round(sum / Math.max(1, counts[i]!)),
	);
}

/** The list with the item at `from` taken out and put back at `to`. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
	const next = [...list];
	next.splice(to, 0, ...next.splice(from, 1));
	return next;
}

/** Where the item at `index` sits after `moved(list, from, to)`. */
export function movedIndex(index: number, from: number, to: number) {
	if (index === from) return to;
	if (from < index && index <= to) return index - 1;
	if (to <= index && index < from) return index + 1;
	return index;
}
