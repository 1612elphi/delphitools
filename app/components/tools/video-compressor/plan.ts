import type { Codec } from './encode';

// decimal megabytes: a target holds under both MB and MiB limits
export const MB = 1_000_000;
export const OVERHEAD = 0.03;
export const MIN_VIDEO_BITRATE = 64_000;
// retry aims this far under the measured overshoot
export const RETRY_MARGIN = 0.95;
// bits per pixel per frame below which each codec's picture falls apart
const MIN_BPP: Record<Codec, number> = {
	avc: 0.06,
	hevc: 0.04,
	av1: 0.03,
};
// short sides Auto steps down through when the fit-to-size encoder cannot land a size
const RUNGS = [2160, 1440, 1080, 720, 540, 480, 360, 240, 144];

export function formatMB(bytes: number): string {
	// floored so a result under its target never reads as at or over it
	const places = bytes < 10 * MB ? 2 : 1;
	const scale = 10 ** places;
	return `${(Math.floor((bytes / MB) * scale) / scale).toFixed(places)} MB`;
}

/** Fallback when packet stats are missing: the whole file's rate less its audio. */
export function sourceVideoBitrate(
	fileBytes: number,
	seconds: number,
	audioBitrate: number,
): number {
	if (!(seconds > 0)) return Infinity;
	return Math.floor((fileBytes * 8) / seconds - audioBitrate);
}

/** The target's video bitrate, never above the source's own. */
export function planBitrate(
	targetBytes: number,
	seconds: number,
	audioBitrate: number,
	sourceBitrate: number,
): { bitrate: number; capped: boolean } {
	const fromTarget = videoBitrate(targetBytes, seconds, audioBitrate);
	return fromTarget > sourceBitrate
		? { bitrate: Math.floor(sourceBitrate), capped: true }
		: { bitrate: fromTarget, capped: false };
}

export function videoBitrate(
	targetBytes: number,
	seconds: number,
	audioBitrate: number,
): number {
	if (!(seconds > 0)) return 0;
	const bits = targetBytes * 8 * (1 - OVERHEAD);
	return Math.floor(bits / seconds - audioBitrate);
}

export function retryBitrate(
	bitrate: number,
	targetBytes: number,
	actualBytes: number,
): number {
	return Math.floor(bitrate * (targetBytes / actualBytes) * RETRY_MARGIN);
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Scales so the short side is at most `cap` (null keeps the size), aspect kept, both sides even. */
export function capSize(
	width: number,
	height: number,
	cap: number | null,
): { width: number; height: number } {
	const short = Math.min(width, height);
	const scale = cap && short > cap ? cap / short : 1;
	return { width: even(width * scale), height: even(height * scale) };
}

export interface Source {
	width: number;
	height: number;
	fps: number;
}

/** Short sides to try, largest first: the source's own, then each rung clearly under it. */
function ladder(width: number, height: number): number[] {
	const short = Math.min(width, height);
	// a rung within 5% of the source is the source: a step there saves nothing
	return [short, ...RUNGS.filter((r) => r < short * 0.95)];
}

/** The largest size with a short side under `below` whose share of the bitrate meets the codec's floor; else the smallest. */
export function autoSize(
	source: Source,
	bitrate: number,
	codec: Codec,
	below = Infinity,
): { width: number; height: number } {
	const sizes = ladder(source.width, source.height).map((s) =>
		capSize(source.width, source.height, s),
	);
	const open = sizes.filter((s) => Math.min(s.width, s.height) < below);
	return (
		open.find(
			(s) =>
				bitrate / (s.width * s.height * source.fps) >=
				MIN_BPP[codec],
		) ??
		open.at(-1) ??
		sizes.at(-1)!
	);
}
