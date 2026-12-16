import { linearToSrgb, srgbToLinear } from './colour-maths';

export const SRGB_TO_LINEAR = Float64Array.from({ length: 256 }, (_, i) =>
	srgbToLinear(i),
);

const STEPS = 65535;
const TABLE = Uint8Array.from({ length: STEPS + 1 }, (_, i) =>
	linearToSrgb(i / STEPS),
);

// srgbToLinear(n-0.5) misses ulps
const LOWEST = Float64Array.from({ length: 256 }, (_, n) => {
	let lo = 0;
	let hi = 1;
	for (;;) {
		const mid = (lo + hi) / 2;
		if (mid === lo || mid === hi) return hi;
		if (linearToSrgb(mid) < n) lo = mid;
		else hi = mid;
	}
});

/** linearToSrgb by lookup table: the same byte, without Math.pow. */
export function linearToSrgbFast(linear: number): number {
	const v = Math.min(1, Math.max(0, linear));
	const n = TABLE[Math.floor(v * STEPS)]!;
	return n < 255 && v >= LOWEST[n + 1]! ? n + 1 : n;
}
