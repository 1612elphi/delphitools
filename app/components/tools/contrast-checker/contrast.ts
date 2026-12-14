import { htmlSafe } from '@ember/template';
import {
	contrastLevels,
	hex,
	contrastRatio,
	fromHsl,
	hsl,
	luminance,
	rgb255,
	type Rgb,
} from 'delphicanon/lib/colour';
import { apcaContrast } from 'delphitools-v2/lib/colour-maths';

const { aaLarge, aa, aaa } = contrastLevels;

export const swatch = (colour: Rgb) => htmlSafe(`background: ${hex(colour)}`);
export const pair = (foreground: Rgb, background: Rgb) =>
	htmlSafe(`color: ${hex(foreground)}; background: ${hex(background)}`);

/** The thresholds marked on the scale. */
export const notches = [aaLarge, aa, aaa];

// wcag 1.4.3, 1.4.6, 1.4.11
export const rules: { name: string; aa: number; aaa?: number }[] = [
	{ name: 'Normal', aa, aaa },
	{ name: 'Large', aa: aaLarge, aaa: aa },
	{ name: 'Controls', aa: aaLarge },
];

/** A contrast score of text on a ground, higher is more legible. */
export type Score = (text: Rgb, ground: Rgb) => number;

/** Signed APCA Lc, negative for light text on a dark ground. */
export const lightness = (text: Rgb, ground: Rgb) =>
	apcaContrast(rgb255(text), rgb255(ground));

export const apcaScore: Score = (text, ground) =>
	Math.abs(lightness(text, ground));

export interface Target {
	background: boolean;
	ratio: number;
	level: string;
}

export const targets: Target[] = [
	{ background: false, ratio: aa, level: 'AA' },
	{ background: false, ratio: aaa, level: 'AAA' },
	{ background: true, ratio: aa, level: 'AA' },
	{ background: true, ratio: aaa, level: 'AAA' },
];

// apca-w3 bronze: Lc 75 body text minimum, Lc 90 preferred
export const apcaTargets: Target[] = [
	{ background: false, ratio: 75, level: 'Lc 75' },
	{ background: false, ratio: 90, level: 'Lc 90' },
	{ background: true, ratio: 75, level: 'Lc 75' },
	{ background: true, ratio: 90, level: 'Lc 90' },
];

export const apcaMax = 106;

/** The marks on the APCA scale. */
export const apcaMarks = [15, 30, 45, 60, 75, 90];

export interface ApcaUse {
	name: string;
	lc: number;
	/** lit below `lc`: content meant to stay unseen */
	below?: boolean;
}

export const apcaUses: ApcaUse[] = [
	{ name: 'Body text', lc: 75 },
	{ name: 'Large text', lc: 60 },
	{ name: 'Controls', lc: 45 },
	{ name: 'Decoration', lc: 30 },
	{ name: 'Hidden', lc: 15, below: true },
];

/** Whether a signed Lc meets a use; the sign only gives the polarity. */
export function meets(use: ApcaUse, lc: number): boolean {
	return use.below ? Math.abs(lc) < use.lc : Math.abs(lc) >= use.lc;
}

/** The first use a signed Lc meets, Fail below Decoration. */
export function apcaGrade(lc: number): string {
	const use = apcaUses.find((use) => !use.below && meets(use, lc));
	return use?.name ?? 'Fail';
}

/** Lc to one decimal, cut toward zero so it never reads past a threshold. */
export function lcFigure(lc: number): string {
	const cut = Math.trunc(Math.abs(lc) * 10) / 10;
	return `${lc < 0 && cut > 0 ? '\u2212' : ''}${cut.toFixed(1)}`;
}

/** Where a ratio sits on a log scale from 1 to 21, 0 to 1. */
export function share(ratio: number): number {
	return Math.log(Math.max(ratio, 1)) / Math.log(21);
}

/**
 * The lightness of `moving`'s hue and saturation nearest to its own that
 * reaches `target` against `fixed`, searched darker first on a light
 * `fixed`; `moving` itself when none does (ContrastCheckerViewModel).
 */
export function adjust(
	moving: Rgb,
	fixed: Rgb,
	target: number,
	reach: (candidate: Rgb) => number = (candidate) =>
		contrastRatio(candidate, fixed),
): Rgb {
	const [h, s, l] = hsl(moving);
	const directions = luminance(fixed) > 0.5 ? [-1, 1] : [1, -1];
	for (const direction of directions) {
		for (let step = 0; step <= 100; step++) {
			const candidate = fromHsl(
				h,
				s,
				Math.min(
					Math.max(l + direction * step, 0),
					100,
				),
			);
			if (reach(candidate) >= target) return candidate;
		}
	}
	return moving;
}

/** The colour a suggestion moves to, undefined when the level passes already or no lightness reaches it. */
export function suggest(
	target: Target,
	foreground: Rgb,
	background: Rgb,
	score: Score = contrastRatio,
): Rgb | undefined {
	const [moving, fixed] = target.background
		? [background, foreground]
		: [foreground, background];
	if (score(foreground, background) >= target.ratio) return undefined;
	const reach = (candidate: Rgb) =>
		target.background
			? score(fixed, candidate)
			: score(candidate, fixed);
	const candidate = adjust(moving, fixed, target.ratio, reach);
	return reach(candidate) >= target.ratio ? candidate : undefined;
}

/** The best WCAG level a ratio reaches for normal text, then large text. */
export function grade(ratio: number): string {
	if (ratio >= aaa) return 'AAA';
	if (ratio >= aa) return 'AA';
	return ratio >= aaLarge ? 'AA Large' : 'Fail';
}
