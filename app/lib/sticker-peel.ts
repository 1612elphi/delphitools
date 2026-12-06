export interface Point {
	x: number;
	y: number;
}

/** CSS `matrix()` arguments */
export type Matrix = [number, number, number, number, number, number];

/** Share of the diagonal the fold travels before the sticker lifts free. */
export const FOLD_REACH = 0.55;
// a curled corner is shorter than a flat fold
const CURL = 0.9;

/** The part of `polygon` where (q - p) · normal ≥ 0. */
export function clip(polygon: Point[], p: Point, normal: Point): Point[] {
	const side = (q: Point) =>
		(q.x - p.x) * normal.x + (q.y - p.y) * normal.y;
	const result: Point[] = [];
	polygon.forEach((a, index) => {
		const b = polygon[(index + 1) % polygon.length]!;
		const sa = side(a);
		const sb = side(b);
		if (sa >= 0) result.push(a);
		if (sa >= 0 !== sb >= 0) {
			const t = sa / (sa - sb);
			result.push({
				x: a.x + (b.x - a.x) * t,
				y: a.y + (b.y - a.y) * t,
			});
		}
	});
	return result;
}

/** Mirror across the line through `p` normal to `u`, then shorten along `u` towards that line. */
export function turnOver(p: Point, u: Point, curl: number): Matrix {
	// shorten (I + (curl - 1)uuᵀ) after mirror (I - 2uuᵀ) is I - (1 + curl)uuᵀ
	const s = 1 + curl;
	const a = 1 - s * u.x * u.x;
	const b = -s * u.x * u.y;
	const d = 1 - s * u.y * u.y;
	return [a, b, b, d, p.x - a * p.x - b * p.y, p.y - b * p.x - d * p.y];
}

/** The fold `progress` of the way along the diagonal from the lower right corner. */
export function peelGeometry(width: number, height: number, progress: number) {
	const length = Math.max(Math.hypot(width, height), 1);
	// unit vector from the corner inwards
	const u = { x: -width / length, y: -height / length };
	const fold = {
		x: width + u.x * length * progress,
		y: height + u.y * length * progress,
	};
	const rect = [
		{ x: 0, y: 0 },
		{ x: width, y: 0 },
		{ x: width, y: height },
		{ x: 0, y: height },
	];
	return {
		fold,
		/** still stuck down: the side of the fold away from the corner */
		stuck: clip(rect, fold, u),
		/** past the fold, before it turns over */
		flap: clip(rect, fold, { x: -u.x, y: -u.y }),
		matrix: turnOver(fold, u, CURL),
	};
}
