import { hexToRgb, rgbToHex, type Triple } from './colour-maths';
import {
	linearToSrgbFast as encode,
	SRGB_TO_LINEAR as decode,
} from './srgb-lut';

export type SimulationType =
	| 'normal'
	| 'protanopia'
	| 'deuteranopia'
	| 'tritanopia'
	| 'protanomaly'
	| 'deuteranomaly'
	| 'tritanomaly'
	| 'achromatopsia';

export type Matrix = readonly [Triple, Triple, Triple];

// machado 2009, anomaly 0.6
// https://www.inf.ufrgs.br/~oliveira/pubs_files/CVD_Simulation/CVD_Simulation.html
export const MATRICES: Record<SimulationType, Matrix> = {
	normal: [
		[1, 0, 0],
		[0, 1, 0],
		[0, 0, 1],
	],
	protanopia: [
		[0.152286, 1.052583, -0.204868],
		[0.114503, 0.786281, 0.099216],
		[-0.003882, -0.048116, 1.051998],
	],
	deuteranopia: [
		[0.367322, 0.860646, -0.227968],
		[0.280085, 0.672501, 0.047413],
		[-0.01182, 0.04294, 0.968881],
	],
	tritanopia: [
		[1.255528, -0.076749, -0.178779],
		[-0.078411, 0.930809, 0.147602],
		[0.004733, 0.691367, 0.3039],
	],
	protanomaly: [
		[0.38545, 0.769005, -0.154455],
		[0.100526, 0.829802, 0.069673],
		[-0.007442, -0.02219, 1.029632],
	],
	deuteranomaly: [
		[0.498864, 0.674741, -0.173604],
		[0.205199, 0.754872, 0.039929],
		[-0.011131, 0.030969, 0.980162],
	],
	tritanomaly: [
		[1.104996, -0.046633, -0.058363],
		[-0.032137, 0.971635, 0.060503],
		[0.001336, 0.317922, 0.680742],
	],
	// bt.709 relative luminance
	achromatopsia: [
		[0.2126, 0.7152, 0.0722],
		[0.2126, 0.7152, 0.0722],
		[0.2126, 0.7152, 0.0722],
	],
};

function transform(
	pixels: Uint8ClampedArray,
	matrix: Matrix,
): Uint8ClampedArray<ArrayBuffer> {
	const [[a, b, c], [d, e, f], [g, h, i]] = matrix;
	const out = new Uint8ClampedArray(pixels.length);
	for (let p = 0; p < pixels.length; p += 4) {
		const r = decode[pixels[p]!]!;
		const gr = decode[pixels[p + 1]!]!;
		const bl = decode[pixels[p + 2]!]!;
		out[p] = encode(a * r + b * gr + c * bl);
		out[p + 1] = encode(d * r + e * gr + f * bl);
		out[p + 2] = encode(g * r + h * gr + i * bl);
		out[p + 3] = pixels[p + 3]!;
	}
	return out;
}

/** RGBA pixels through a vision matrix in linear RGB; alpha kept. */
export function simulatePixels(
	pixels: Uint8ClampedArray,
	type: SimulationType,
): Uint8ClampedArray<ArrayBuffer> {
	return transform(pixels, MATRICES[type]);
}

export function applyMatrix(
	matrix: Matrix,
	r: number,
	g: number,
	b: number,
): Triple {
	const [x, y, z] = transform(Uint8ClampedArray.of(r, g, b, 255), matrix);
	return [x!, y!, z!];
}

export function simulateHex(hex: string, type: SimulationType): string | null {
	const rgb = hexToRgb(hex);
	if (!rgb) return null;
	return rgbToHex(...applyMatrix(MATRICES[type], ...rgb));
}
