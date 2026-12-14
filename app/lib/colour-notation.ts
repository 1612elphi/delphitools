import {
	fixed,
	hexToRgb,
	rgbToHsl,
	rgbToHsv,
	rgbToXyz,
	xyzToLab,
	rgbToOklab,
	rgbToOklch,
	rgbToYcbcr,
} from './colour-maths';

export type ColourNotation =
	| 'hex'
	| 'rgb'
	| 'hsl'
	| 'hsv'
	| 'rgb-decimal'
	| 'lab'
	| 'oklab'
	| 'oklch'
	| 'ycbcr';

export const COLOUR_NOTATIONS: {
	id: ColourNotation;
	label: string;
	example: string;
}[] = [
	{ id: 'hex', label: 'HEX', example: '#3b82f6' },
	{ id: 'rgb', label: 'RGB', example: 'rgb(59, 130, 246)' },
	{
		id: 'rgb-decimal',
		label: 'Decimal RGB',
		example: 'rgb(0.2314, 0.5098, 0.9647)',
	},
	{ id: 'hsl', label: 'HSL', example: 'hsl(217.0, 91.2%, 59.8%)' },
	{ id: 'hsv', label: 'HSV', example: 'hsv(217.0, 76.0%, 96.5%)' },
	{ id: 'lab', label: 'LAB', example: 'lab(54.50 8.50 -65.50)' },
	{
		id: 'oklab',
		label: 'OKLAB',
		example: 'oklab(0.6400 -0.0100 -0.1500)',
	},
	{ id: 'oklch', label: 'OKLCH', example: 'oklch(0.6400 0.1500 264.0)' },
	{ id: 'ycbcr', label: 'YCbCr', example: 'ycbcr(131, 186, 68)' },
];

export type ColourPrecision = Record<
	'rgb-decimal' | 'hsl' | 'hsv' | 'lab' | 'oklab' | 'oklch' | 'oklch-hue',
	number
>;

export const DEFAULT_COLOUR_PRECISION: ColourPrecision = {
	'rgb-decimal': 4,
	hsl: 1,
	hsv: 1,
	lab: 2,
	oklab: 4,
	oklch: 4,
	'oklch-hue': 1,
};

export interface ColourFormatOptions {
	/** 'auto' or unset keeps the input's own case. */
	hexCase?: 'auto' | 'upper' | 'lower';
	/** Unset keeps the input's own `#` or its absence. */
	hexHash?: boolean;
	colourPrecision?: Partial<ColourPrecision>;
}

export function wrappedHue(h: number, digits: number): string {
	const text = h.toFixed(digits);
	return Number(text) >= 360 ? (0).toFixed(digits) : text;
}

export function formatColour(
	hex: string,
	notation: ColourNotation,
	options: ColourFormatOptions = {},
): string {
	const rgb = hexToRgb(hex);
	if (!rgb) return hex;

	const p = { ...DEFAULT_COLOUR_PRECISION, ...options.colourPrecision };

	switch (notation) {
		case 'hex': {
			let digits = hex.replace(/^#/, '');
			if (options.hexCase === 'upper')
				digits = digits.toUpperCase();
			if (options.hexCase === 'lower')
				digits = digits.toLowerCase();
			const hash = options.hexHash ?? hex.startsWith('#');
			return hash ? `#${digits}` : digits;
		}
		case 'rgb':
			return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
		case 'rgb-decimal': {
			const d = p['rgb-decimal'];
			return `rgb(${(rgb[0] / 255).toFixed(d)}, ${(rgb[1] / 255).toFixed(d)}, ${(rgb[2] / 255).toFixed(d)})`;
		}
		case 'hsl': {
			const [h, s, l] = rgbToHsl(...rgb);
			return `hsl(${wrappedHue(h, p.hsl)}, ${s.toFixed(p.hsl)}%, ${l.toFixed(p.hsl)}%)`;
		}
		case 'hsv': {
			const [h, s, v] = rgbToHsv(...rgb);
			return `hsv(${wrappedHue(h, p.hsv)}, ${s.toFixed(p.hsv)}%, ${v.toFixed(p.hsv)}%)`;
		}
		case 'lab': {
			const [l, a, b] = xyzToLab(...rgbToXyz(...rgb));
			return `lab(${fixed(l, p.lab)} ${fixed(a, p.lab)} ${fixed(b, p.lab)})`;
		}
		case 'oklab': {
			const [l, a, b] = rgbToOklab(...rgb);
			return `oklab(${fixed(l, p.oklab)} ${fixed(a, p.oklab)} ${fixed(b, p.oklab)})`;
		}
		case 'oklch': {
			const [l, c, h] = rgbToOklch(...rgb);
			return `oklch(${l.toFixed(p.oklch)} ${c.toFixed(p.oklch)} ${wrappedHue(h, p['oklch-hue'])})`;
		}
		case 'ycbcr': {
			const [y, cb, cr] = rgbToYcbcr(...rgb);
			return `ycbcr(${y}, ${cb}, ${cr})`;
		}
	}
}

/** The colour settings as formatColour options; 'auto' keeps today's output. */
export function colourOptions(settings: {
	hexCase: 'auto' | 'upper' | 'lower';
	hexHash: boolean;
	precision: 'auto' | number;
}): ColourFormatOptions {
	const { hexCase, hexHash, precision } = settings;
	return {
		hexCase,
		hexHash,
		colourPrecision:
			precision === 'auto'
				? undefined
				: {
						'rgb-decimal': precision,
						hsl: precision,
						hsv: precision,
						lab: precision,
						oklab: precision,
						oklch: precision,
						'oklch-hue': precision,
					},
	};
}
