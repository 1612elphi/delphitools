import { module, test } from 'qunit';
import {
	clampOklch,
	hexToOklch,
	hexToRgb,
	linearToSrgb,
	oklabToOklch,
	oklabToRgb,
	oklchToHex,
	oklchToOklab,
	oklchToRgb,
	rgbToHex,
	rgbToOklab,
	rgbToOklch,
	srgbToLinear,
	type RGB,
} from 'delphitools-v2/lib/substrata/colour-convert';
import { hsvToRgb, rgbToHsv } from 'delphitools-v2/lib/substrata/colour-hsv';

function near(
	assert: Assert,
	actual: number,
	expected: number,
	epsilon: number,
	message: string,
): void {
	assert.true(
		Math.abs(actual - expected) <= epsilon,
		`${message}: ${actual} within ${epsilon} of ${expected}`,
	);
}

// every 17th byte; covers 255
const BYTE_SWEEP = Array.from({ length: 16 }, (_, i) => i * 17);

module('Unit | Substrata | colour-convert', function () {
	test('parses six-digit hex with or without the hash, in any case', function (assert) {
		const blue: RGB = { r: 59, g: 130, b: 246 };
		assert.deepEqual(hexToRgb('#3b82f6'), blue);
		assert.deepEqual(hexToRgb('3b82f6'), blue);
		assert.deepEqual(hexToRgb('#3B82F6'), blue);
		assert.deepEqual(hexToRgb('  #3b82f6  '), blue);
	});

	test('rejects hex that is not exactly six digits', function (assert) {
		for (const junk of [
			'',
			'#fff',
			'#3b82f6ff',
			'#3b82f',
			'zzzzzz',
			'#12345g',
			'rgb(1,2,3)',
		]) {
			assert.strictEqual(
				hexToRgb(junk),
				null,
				JSON.stringify(junk),
			);
		}
	});

	test('rounds and clamps out-of-gamut channels when writing hex', function (assert) {
		assert.strictEqual(
			rgbToHex({ r: 300, g: -20, b: 127.5 }),
			'#ff0080',
		);
		assert.strictEqual(rgbToHex({ r: 0, g: 0, b: 0 }), '#000000');
		assert.strictEqual(
			rgbToHex({ r: 255, g: 255, b: 255 }),
			'#ffffff',
		);
		// zero pad else loses a byte
		assert.strictEqual(rgbToHex({ r: 1, g: 2, b: 3 }), '#010203');
	});

	test('the sRGB transfer function and its inverse agree, and meet at the kink', function (assert) {
		assert.strictEqual(srgbToLinear(0), 0);
		assert.strictEqual(srgbToLinear(1), 1);
		assert.strictEqual(linearToSrgb(0), 0);
		near(assert, linearToSrgb(1), 1, 1e-12, 'linear 1 is sRGB 1');
		near(
			assert,
			srgbToLinear(0.5),
			Math.pow((0.5 + 0.055) / 1.055, 2.4),
			1e-15,
			'the curve branch is the IEC 61966-2-1 power law',
		);

		let worst = 0;
		for (let i = 0; i <= 100; i++) {
			const c = i / 100;
			worst = Math.max(
				worst,
				Math.abs(linearToSrgb(srgbToLinear(c)) - c),
			);
		}
		near(
			assert,
			worst,
			0,
			1e-12,
			'round trip over the whole 0..1 sweep',
		);

		// port mismatch shows as step at threshold
		near(
			assert,
			linearToSrgb(srgbToLinear(0.04045)),
			0.04045,
			1e-6,
			'the piecewise branches join at the threshold',
		);
	});

	test('white and black sit on the OKLab poles', function (assert) {
		const white = rgbToOklab({ r: 255, g: 255, b: 255 });
		near(assert, white.L, 1, 1e-6, 'white L');
		near(assert, white.a, 0, 1e-6, 'white a');
		near(assert, white.b, 0, 1e-6, 'white b');
		assert.deepEqual(rgbToOklab({ r: 0, g: 0, b: 0 }), {
			L: 0,
			a: 0,
			b: 0,
		});
	});

	test('every sampled sRGB triple survives the OKLab round trip byte-exact', function (assert) {
		let worst = 0;
		let offender = '';
		for (const r of BYTE_SWEEP) {
			for (const g of BYTE_SWEEP) {
				for (const b of BYTE_SWEEP) {
					const back = oklabToRgb(
						rgbToOklab({ r, g, b }),
					);
					const drift = Math.max(
						Math.abs(back.r - r),
						Math.abs(back.g - g),
						Math.abs(back.b - b),
					);
					if (drift > worst) {
						worst = drift;
						offender = `${r},${g},${b} -> ${back.r},${back.g},${back.b}`;
					}
				}
			}
		}
		assert.strictEqual(
			worst,
			0,
			`worst drift over 4096 triples ${offender}`,
		);
	});

	test('hex survives the OKLCH round trip byte-exact', function (assert) {
		for (const hex of [
			'#000000',
			'#ffffff',
			'#ff0000',
			'#00ff00',
			'#0000ff',
			'#808080',
			'#3b82f6',
			'#fa5f3c',
			'#1a2744',
		]) {
			assert.strictEqual(oklchToHex(hexToOklch(hex)!), hex);
		}
	});

	test('OKLab to OKLCH is the polar form of (a, b)', function (assert) {
		const polar = oklabToOklch({ L: 0.5, a: 0.3, b: 0.4 });
		assert.strictEqual(polar.L, 0.5, 'L passes through');
		near(assert, polar.C, 0.5, 1e-15, 'C is hypot(0.3, 0.4)');
		near(
			assert,
			polar.h,
			(Math.atan2(0.4, 0.3) * 180) / Math.PI,
			1e-12,
			'h is 53.13 degrees',
		);

		// atan2 returns negatives; hue must be 270 not -90
		near(
			assert,
			oklabToOklch({ L: 0.5, a: 0.1, b: 0 }).h,
			0,
			1e-12,
			'a+',
		);
		near(
			assert,
			oklabToOklch({ L: 0.5, a: 0, b: 0.1 }).h,
			90,
			1e-12,
			'b+',
		);
		near(
			assert,
			oklabToOklch({ L: 0.5, a: -0.1, b: 0 }).h,
			180,
			1e-12,
			'a-',
		);
		near(
			assert,
			oklabToOklch({ L: 0.5, a: 0, b: -0.1 }).h,
			270,
			1e-12,
			'b-',
		);
	});

	test('OKLCH back to OKLab is the inverse of the polar form', function (assert) {
		const lab = { L: 0.62, a: -0.05, b: -0.17 };
		const back = oklchToOklab(oklabToOklch(lab));
		near(assert, back.L, lab.L, 1e-12, 'L');
		near(assert, back.a, lab.a, 1e-12, 'a');
		near(assert, back.b, lab.b, 1e-12, 'b');
	});

	test('clampOklch bounds L and C and wraps hue into [0, 360)', function (assert) {
		assert.deepEqual(clampOklch({ L: 2, C: 0.9, h: 370 }), {
			L: 1,
			C: 0.4,
			h: 10,
		});
		assert.deepEqual(clampOklch({ L: -1, C: -0.1, h: -10 }), {
			L: 0,
			C: 0,
			h: 350,
		});
		assert.strictEqual(clampOklch({ L: 0.5, C: 0.1, h: 360 }).h, 0);
		assert.strictEqual(clampOklch({ L: 0.5, C: 0.1, h: 720 }).h, 0);
		assert.strictEqual(
			clampOklch({ L: 0.5, C: 0.1, h: -370 }).h,
			350,
		);
	});

	test('oklchToRgb clamps its input first', function (assert) {
		assert.deepEqual(
			oklchToRgb({ L: 0.7, C: 0.15, h: 420 }),
			oklchToRgb({ L: 0.7, C: 0.15, h: 60 }),
			'hue past 360 wraps rather than falling off the end',
		);
		assert.deepEqual(
			oklchToRgb({ L: 0.7, C: 5, h: 60 }),
			oklchToRgb({ L: 0.7, C: 0.4, h: 60 }),
			'chroma above the cap is the capped colour',
		);
		assert.deepEqual(oklchToRgb({ L: 1, C: 0, h: 0 }), {
			r: 255,
			g: 255,
			b: 255,
		});
		assert.deepEqual(oklchToRgb({ L: 0, C: 0, h: 0 }), {
			r: 0,
			g: 0,
			b: 0,
		});
	});

	// matrices don't cancel for grey; picker stores HSV (colour-hsv.ts)
	test('grey has no chroma, and therefore no meaningful hue', function (assert) {
		for (const v of [0, 64, 128, 200, 255]) {
			const oklch = rgbToOklch({ r: v, g: v, b: v });
			near(assert, oklch.C, 0, 1e-6, `grey ${v} chroma`);
		}
		near(
			assert,
			rgbToOklch({ r: 255, g: 255, b: 255 }).h,
			rgbToOklch({ r: 128, g: 128, b: 128 }).h,
			1e-6,
			'the phantom hue is at least the same for every grey',
		);
	});

	test('hexToOklch reports unparsable hex as null', function (assert) {
		assert.strictEqual(hexToOklch('#fff'), null);
		assert.strictEqual(hexToOklch('nope'), null);
		assert.ok(hexToOklch('#3b82f6'));
	});
});

module('Unit | Substrata | colour-hsv', function () {
	const CORNERS: [number, RGB][] = [
		[0, { r: 255, g: 0, b: 0 }],
		[60, { r: 255, g: 255, b: 0 }],
		[120, { r: 0, g: 255, b: 0 }],
		[180, { r: 0, g: 255, b: 255 }],
		[240, { r: 0, g: 0, b: 255 }],
		[300, { r: 255, g: 0, b: 255 }],
	];

	test('full saturation at the six hue corners gives the pure sRGB corners', function (assert) {
		for (const [h, rgb] of CORNERS) {
			assert.deepEqual(
				hsvToRgb({ h, s: 1, v: 1 }),
				rgb,
				`hsv ${h}`,
			);
		}
	});

	test('hue wraps at 360 in both directions', function (assert) {
		assert.deepEqual(hsvToRgb({ h: 360, s: 1, v: 1 }), {
			r: 255,
			g: 0,
			b: 0,
		});
		assert.deepEqual(hsvToRgb({ h: -60, s: 1, v: 1 }), {
			r: 255,
			g: 0,
			b: 255,
		});
		assert.deepEqual(hsvToRgb({ h: 840, s: 1, v: 1 }), {
			r: 0,
			g: 255,
			b: 0,
		});
	});

	test('zero saturation is grey at the value, and zero value is black', function (assert) {
		assert.deepEqual(hsvToRgb({ h: 200, s: 0, v: 0.5 }), {
			r: 128,
			g: 128,
			b: 128,
		});
		assert.deepEqual(hsvToRgb({ h: 200, s: 1, v: 0 }), {
			r: 0,
			g: 0,
			b: 0,
		});
	});

	test('achromatic sRGB reads as zero saturation and hue zero', function (assert) {
		for (const v of [0, 64, 128, 255]) {
			const hsv = rgbToHsv({ r: v, g: v, b: v });
			assert.strictEqual(
				hsv.s,
				0,
				`grey ${v} hsv saturation`,
			);
			assert.strictEqual(hsv.h, 0, `grey ${v} hsv hue`);
			assert.strictEqual(hsv.v, v / 255, `grey ${v} value`);
		}
	});

	test('every sampled sRGB triple survives the HSV round trip byte-exact', function (assert) {
		let worst = 0;
		let offender = '';
		for (const r of BYTE_SWEEP) {
			for (const g of BYTE_SWEEP) {
				for (const b of BYTE_SWEEP) {
					const via = hsvToRgb(
						rgbToHsv({ r, g, b }),
					);
					const drift = Math.max(
						Math.abs(via.r - r),
						Math.abs(via.g - g),
						Math.abs(via.b - b),
					);
					if (drift > worst) {
						worst = drift;
						offender = `${r},${g},${b}`;
					}
				}
			}
		}
		assert.strictEqual(worst, 0, `worst drift at ${offender}`);
	});

	test('reads a mid-tone blue as hand-computed HSV', function (assert) {
		const navy: RGB = { r: 0x1a, g: 0x27, b: 0x44 };

		const hsv = rgbToHsv(navy);
		near(assert, hsv.h, ((26 - 39) / 42 + 4) * 60, 1e-12, 'hue');
		near(assert, hsv.s, 42 / 68, 1e-15, 'saturation is d/max');
		near(assert, hsv.v, 68 / 255, 1e-15, 'value is max');
	});

	test('reads the hue of a colour whose maximum is red and whose blue exceeds green', function (assert) {
		// (g-b)/d % 6 negative; +360 avoids hue wrap
		assert.strictEqual(rgbToHsv({ r: 255, g: 0, b: 255 }).h, 300);
		near(
			assert,
			rgbToHsv({ r: 255, g: 0, b: 128 }).h,
			360 - (128 / 255) * 60,
			1e-12,
			'a rose lands between magenta and red',
		);
	});

	// converters do no range checking; callers clamp
	test('out-of-range input is passed through, not clamped', function (assert) {
		assert.deepEqual(hsvToRgb({ h: 0, s: 1, v: 2 }), {
			r: 510,
			g: 0,
			b: 0,
		});
		near(
			assert,
			rgbToHsv({ r: 300, g: 0, b: 0 }).v,
			300 / 255,
			1e-15,
			'value above 1',
		);
	});
});
