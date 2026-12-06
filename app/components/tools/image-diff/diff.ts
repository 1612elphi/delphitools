export interface Size {
	width: number;
	height: number;
}

export interface Rect extends Size {
	x: number;
	y: number;
}

export type Align = 'top-left' | 'centre' | 'scale';

export const aligns: Align[] = ['top-left', 'centre', 'scale'];

/** Where A and B sit in the shared frame both are compared in. */
export interface Frame extends Size {
	a: Rect;
	b: Rect;
}

export interface DiffStats {
	changed: number;
	total: number;
	/** Largest per-pixel delta, 0 to 255. */
	max: number;
	/** Smallest rectangle holding every changed pixel; null when none changed. */
	box: Rect | null;
}

export function frameFor(a: Size, b: Size, align: Align): Frame {
	if (align === 'scale')
		return {
			...a,
			a: { x: 0, y: 0, ...a },
			b: { x: 0, y: 0, ...a },
		};
	const width = Math.max(a.width, b.width);
	const height = Math.max(a.height, b.height);
	const place = (size: Size): Rect =>
		align === 'centre'
			? {
					x: Math.floor((width - size.width) / 2),
					y: Math.floor(
						(height - size.height) / 2,
					),
					...size,
				}
			: { x: 0, y: 0, ...size };
	return { width, height, a: place(a), b: place(b) };
}

export const sameSize = (a: Size, b: Size) =>
	a.width === b.width && a.height === b.height;

/** Side by side: landscape and square frames stack, portrait ones sit in a row. */
export const stacks = ({ width, height }: Size) => width >= height;

export const sideAspect = (frame: Size) =>
	stacks(frame)
		? frame.width / (frame.height * 2)
		: (frame.width * 2) / frame.height;

/** Changed pixels as a share of the frame, as a percentage string. */
export function share({ changed, total }: DiffStats) {
	if (!total) return '0%';
	const percent = (changed / total) * 100;
	if (changed && percent < 0.01) return '<0.01%';
	return `${Number(percent.toFixed(2))}%`;
}

/**
 * Compares two RGBA buffers of one frame `width` wide. A pixel changed when
 * the largest channel delta (alpha included) is over `threshold`. `out`, when
 * given, takes the heatmap: changed pixels yellow to red by delta, the rest
 * A's grey at a third of its alpha.
 */
export function diffPixels(
	a: Uint8ClampedArray,
	b: Uint8ClampedArray,
	width: number,
	threshold: number,
	out?: Uint8ClampedArray,
): DiffStats {
	const total = a.length / 4;
	let changed = 0;
	let max = 0;
	let left = width;
	let top = Infinity;
	let right = -1;
	let bottom = -1;
	for (let p = 0, i = 0; p < total; p++, i += 4) {
		const delta = Math.max(
			Math.abs(a[i]! - b[i]!),
			Math.abs(a[i + 1]! - b[i + 1]!),
			Math.abs(a[i + 2]! - b[i + 2]!),
			Math.abs(a[i + 3]! - b[i + 3]!),
		);
		if (delta > max) max = delta;
		if (delta > threshold) {
			changed++;
			const x = p % width;
			const y = (p - x) / width;
			if (x < left) left = x;
			if (x > right) right = x;
			if (y < top) top = y;
			bottom = y;
			if (out) {
				out[i] = 255;
				out[i + 1] =
					220 - Math.round((delta * 220) / 255);
				out[i + 2] = 0;
				out[i + 3] = 255;
			}
		} else if (out) {
			const grey = Math.round(
				0.299 * a[i]! +
					0.587 * a[i + 1]! +
					0.114 * a[i + 2]!,
			);
			out[i] = grey;
			out[i + 1] = grey;
			out[i + 2] = grey;
			out[i + 3] = Math.round(a[i + 3]! / 3);
		}
	}
	return {
		changed,
		total,
		max,
		box: changed
			? {
					x: left,
					y: top,
					width: right - left + 1,
					height: bottom - top + 1,
				}
			: null,
	};
}
