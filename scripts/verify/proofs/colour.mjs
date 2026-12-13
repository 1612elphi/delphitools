// usage: bun scripts/verify/proofs/colour.mjs
import * as maths from '../../../app/lib/colour-maths.ts';
import { parseColour } from '../../../app/lib/colour-parse.ts';
import { formatColour } from '../../../app/lib/colour-notation.ts';
import { MATRICES, applyMatrix } from '../../../app/lib/colour-vision.ts';
import { simulatePixels } from '../../../app/components/tools/colorblind-sim/vision.ts';
import { generateShades, GENERATION_MODES } from '../../../app/components/tools/tailwind-shades/shades.ts';
import { contrastRatio } from 'delphicanon/lib/colour';

// dynamic imports follow stub
Bun.plugin({
	name: 'ember-stubs',
	setup(build) {
		build.module('ember-modifier', () => ({ exports: { modifier: (f) => f }, loader: 'object' }));
	},
});
const query = await import('../../../app/lib/colour-query.ts');

const N = 1 << 24;
let failures = 0;
const show = (value) => JSON.stringify(value);

function claim(name, run) {
	const started = performance.now();
	try {
		const count = run();
		console.log(`ok ${name} [${count}] ${Math.round(performance.now() - started)} ms`);
	} catch (error) {
		failures++;
		console.log(`FAIL ${name}: ${error.message}`);
	}
}

function check(condition, ...detail) {
	if (!condition) throw new Error(detail.map(show).join(' '));
}

function each(f) {
	for (let i = 0; i < N; i++) f(i >> 16, (i >> 8) & 255, i & 255, i);
	return N;
}

const same = (a, r, g, b) => a[0] === r && a[1] === g && a[2] === b;
const sameRounded = (a, r, g, b) => Math.round(a[0]) === r && Math.round(a[1]) === g && Math.round(a[2]) === b;
const negativeZero = /(^|[\s(,])-0(\.0+)?(?=[\s),]|$)/;

claim('rgbToHex and hexToRgb are inverse bijections between bytes and #rrggbb', () => {
	const seen = new Set();
	const count = each((r, g, b) => {
		const code = maths.rgbToHex(r, g, b);
		check(/^#[\da-f]{6}$/.test(code) && same(maths.hexToRgb(code), r, g, b), r, g, b, code);
		seen.add(code);
	});
	check(seen.size === N, seen.size);
	return count;
});

claim('rgb -> hsl -> rgb rounds back; hsl and hsv hue in [0, 360), s, l, v in [0, 100]; hsv hue equals hsl hue', () =>
	each((r, g, b) => {
		const [h, s, l] = maths.rgbToHsl(r, g, b);
		const [h2, s2, v] = maths.rgbToHsv(r, g, b);
		check(h >= 0 && h < 360 && s >= 0 && s <= 100 && l >= 0 && l <= 100, r, g, b);
		check(h2 === h && s2 >= 0 && s2 <= 100 && v >= 0 && v <= 100, r, g, b);
		check(sameRounded(maths.hslToRgb(h, s, l), r, g, b), r, g, b);
	}),
);

claim('rgb -> xyz -> rgb, rgb -> lab -> rgb and rgb -> lch -> rgb are exact; lab L in [0, 100 + 4e-6], lch C < 134, hue in [0, 360)', () =>
	each((r, g, b) => {
		const xyz = maths.rgbToXyz(r, g, b);
		check(same(maths.xyzToRgb(...xyz), r, g, b), 'xyz', r, g, b);
		const lab = maths.xyzToLab(...xyz);
		check(lab[0] >= 0 && lab[0] <= 100 + 4e-6, 'L', r, g, b, lab[0]);
		check(same(maths.xyzToRgb(...maths.labToXyz(...lab)), r, g, b), 'lab', r, g, b);
		const lch = maths.labToLch(...lab);
		check(lch[1] < 134 && lch[2] >= 0 && lch[2] < 360, 'lch', r, g, b, lch);
		check(same(maths.xyzToRgb(...maths.labToXyz(...maths.lchToLab(...lch))), r, g, b), 'lch', r, g, b);
	}),
);

claim('rgb -> oklab -> rgb and rgb -> oklch -> rgb are exact; L in [0, 1], C < 0.33, hue in [0, 360)', () =>
	each((r, g, b) => {
		const lab = maths.rgbToOklab(r, g, b);
		check(lab[0] >= 0 && lab[0] <= 1, 'L', r, g, b, lab[0]);
		check(same(maths.oklabToRgb(...lab), r, g, b), 'oklab', r, g, b);
		const lch = maths.rgbToOklch(r, g, b);
		check(lch[1] < 0.33 && lch[2] >= 0 && lch[2] < 360, 'oklch', r, g, b, lch);
		check(same(maths.oklabToRgb(...maths.lchToLab(...lch)), r, g, b), 'oklch', r, g, b);
	}),
);

claim('ycbcr channels are integers in studio range [16, 235] x [16, 240]^2; cmyk channels are integers in [0, 100]', () =>
	each((r, g, b) => {
		const [y, cb, cr] = maths.rgbToYcbcr(r, g, b);
		check([y, cb, cr].every(Number.isInteger) && y >= 16 && y <= 235 && cb >= 16 && cb <= 240 && cr >= 16 && cr <= 240, r, g, b);
		check(maths.rgbToCmyk(r, g, b).every((v) => Number.isInteger(v) && v >= 0 && v <= 100), r, g, b);
	}),
);

claim('black or white reaches AA 4.5:1 against every colour, by colour-maths and by the kit; ratio(white) x ratio(black) = 21', () => {
	const white = [1, 1, 1];
	const black = [0, 0, 0];
	const c = [0, 0, 0];
	return each((r, g, b) => {
		const L = maths.luminance(r, g, b);
		const onWhite = 1.05 / (L + 0.05);
		const onBlack = (L + 0.05) / 0.05;
		check(Math.max(onWhite, onBlack) >= 4.5 && Math.abs(onWhite * onBlack - 21) < 1e-12, r, g, b);
		c[0] = r / 255;
		c[1] = g / 255;
		c[2] = b / 255;
		check(Math.max(contrastRatio(c, white), contrastRatio(c, black)) >= 4.5, 'kit', r, g, b);
	});
});

for (const format of ['rgb', 'rgb-decimal', 'hsl', 'lab'])
	claim(`formatColour ${format} reads back through parseColour to the same bytes; no negative zero, no hue printed as 360`, () =>
		each((r, g, b) => {
			const text = formatColour(maths.rgbToHex(r, g, b), format);
			check(!negativeZero.test(text) && !/\(360\.0/.test(text), text);
			const back = parseColour(format, text);
			check(back && sameRounded(back, r, g, b), r, g, b, text, back);
		}),
	);

claim('formatColour oklab and hsv print no negative zero and no hue of 360', () =>
	each((r, g, b) => {
		const code = maths.rgbToHex(r, g, b);
		const oklab = formatColour(code, 'oklab');
		const hsv = formatColour(code, 'hsv');
		check(!negativeZero.test(oklab) && !negativeZero.test(hsv) && !/\(360\.0/.test(hsv), oklab, hsv);
	}),
);

claim('vision matrices keep bytes in [0, 255] and greys fixed; normal is the identity; achromatopsia gives greys; simulatePixels equals applyMatrix and keeps alpha', () => {
	const pixels = new Uint8ClampedArray(N * 4);
	for (let i = 0; i < N; i++) {
		pixels[i * 4] = i >> 16;
		pixels[i * 4 + 1] = (i >> 8) & 255;
		pixels[i * 4 + 2] = i & 255;
		pixels[i * 4 + 3] = (i * 7) & 255;
	}
	let count = 0;
	for (const [type, matrix] of Object.entries(MATRICES)) {
		const out = simulatePixels(pixels, type);
		count += each((r, g, b, i) => {
			const o = applyMatrix(matrix, r, g, b);
			check(o.every((v) => v >= 0 && v <= 255), type, r, g, b, o);
			if (r === g && g === b) check(same(o, r, r, r), type, r, o);
			if (type === 'normal') check(same(o, r, g, b), type, r, g, b);
			if (type === 'achromatopsia') check(o[0] === o[1] && o[1] === o[2], type, r, g, b);
			check(same(out.subarray(i * 4, i * 4 + 3), ...o) && out[i * 4 + 3] === pixels[i * 4 + 3], 'pixels', type, r, g, b);
		});
	}
	return count;
});

claim('colourFromQuery reads back every colour colourToQuery writes', () =>
	each((r, g, b) => {
		const code = maths.rgbToHex(r, g, b);
		check(query.colourFromQuery(`?color=${query.colourToQuery(code)}`) === code, code);
	}),
);

claim('every shade mode on the 4-bit grid gives eleven #rrggbb shades of falling lightness, hue in [0, 360), chroma within maxOklchChroma', () => {
	let count = 0;
	for (const { value: mode } of GENERATION_MODES)
		for (let i = 0; i < 4096; i++) {
			const code = maths.rgbToHex((i >> 8) * 17, ((i >> 4) & 15) * 17, (i & 15) * 17);
			const shades = generateShades(code, mode);
			check(shades.length === 11, mode, code);
			let previous = Infinity;
			for (const { hex, oklch } of shades) {
				const L = maths.rgbToOklab(...maths.hexToRgb(hex))[0];
				check(/^#[\da-f]{6}$/.test(hex) && L < previous, mode, code, hex);
				check(oklch[2] >= 0 && oklch[2] < 360 && oklch[1] <= maths.maxOklchChroma(oklch[0], oklch[2]), mode, code, oklch);
				previous = L;
			}
			count++;
		}
	return count;
});

console.log(failures ? `FAILURES (${failures})` : 'ALL PASS');
process.exit(failures ? 1 : 0);
