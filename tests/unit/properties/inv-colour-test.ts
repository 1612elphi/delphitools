import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	contrastRatio as kitContrast,
	hex,
	type Rgb,
} from 'delphicanon/lib/colour';
import { channels, solidSpaces } from 'delphicanon/lib/colour-space';
import { colornames } from 'color-name-list/bestof';
import * as maths from 'delphitools-v2/lib/colour-maths';
import {
	detectColour,
	parseColour,
	type ColourFormat,
} from 'delphitools-v2/lib/colour-parse';
import { MATRICES, applyMatrix } from 'delphitools-v2/lib/colour-vision';
import { formatColour } from 'delphitools-v2/lib/colour-notation';
import { getColourName } from 'delphitools-v2/lib/colour-names';
import { CURATED_PALETTES } from 'delphitools-v2/lib/palette-collection';
import * as notation from 'delphitools-v2/components/tools/colour-converter/notation';
import * as wheel from 'delphitools-v2/components/tools/harmony-genny/harmony';
import * as extractor from 'delphitools-v2/components/tools/palette-extractor/engine';
import * as paint from 'delphitools-v2/components/tools/gradient-genny/paint';
import * as atlas from 'delphitools-v2/components/tools/colour-atlas/atlas';
import { slug } from 'delphitools-v2/components/tools/palette-genny/palette';
import { generateShades } from 'delphitools-v2/components/tools/tailwind-shades/shades';
import {
	suggest,
	targets,
} from 'delphitools-v2/components/tools/contrast-checker/contrast';

const grid: Rgb[] = Array.from(
	{ length: 4096 },
	(_, i) =>
		[
			((i >> 8) * 17) / 255,
			(((i >> 4) & 15) * 17) / 255,
			((i & 15) * 17) / 255,
		] as Rgb,
);
const byte = fc.integer({ min: 0, max: 255 });
const hexCode = fc
	.integer({ min: 0, max: 0xffffff })
	.map((n) => `#${n.toString(16).padStart(6, '0')}`);
const channel = byte.map((v) => v / 255);
const colour = fc.tuple(channel, channel, channel) as fc.Arbitrary<Rgb>;
const negativeZero = /(^|[\s(,])-0(\.0+)?(?=[\s),]|$)/;

const number = fc.oneof(
	fc.double({ noNaN: true, noDefaultInfinity: true }),
	fc.integer({ min: -400, max: 400 }),
	fc.integer({ min: 1, max: 400 }).map((n) => '9'.repeat(n)),
);
const call = fc
	.tuple(
		fc.constantFrom(
			'rgb',
			'rgba',
			'hsl',
			'hsla',
			'hsb',
			'hsv',
			'lab',
			'lch',
			'oklab',
			'oklch',
			'cmyk',
			'device-cmyk',
		),
		fc.array(fc.tuple(number, fc.constantFrom('', '%')), {
			maxLength: 5,
		}),
		fc.constantFrom(', ', ' ', ',', ' / '),
	)
	.map(
		([name, values, sep]) =>
			`${name}(${values.map(([n, p]) => `${n}${p}`).join(sep)})`,
	);
const colourText = fc.oneof(fc.string(), call);

module('Property | invariants colour', function () {
	test('hslToRgb is periodic in the hue, exhaustive over integer hues -1080..1079', function (assert) {
		const bad: string[] = [];
		let count = 0;
		for (let h = -1080; h < 1080; h++)
			for (const s of [0, 40, 100])
				for (const l of [20, 50, 80]) {
					const turned = maths.hslToRgb(h, s, l);
					const home = maths.hslToRgb(
						((h % 360) + 360) % 360,
						s,
						l,
					);
					if (
						turned.some(
							(v, i) =>
								Math.abs(
									v -
										home[
											i
										]!,
								) > 1e-9,
						)
					)
						bad.push(
							`hsl(${h} ${s}% ${l}%)`,
						);
					count++;
				}
		assert.deepEqual(bad, []);
		assert.strictEqual(count, 19440);
	});

	test('every byte survives linearise and back, and linearisation rises, exhaustive over 256 bytes', function (assert) {
		const bad: number[] = [];
		for (let c = 0; c < 256; c++) {
			const linear = maths.srgbToLinear(c);
			if (maths.linearToSrgb(linear) !== c) bad.push(c);
			if (c > 0 && !(linear > maths.srgbToLinear(c - 1)))
				bad.push(c);
			// wcag knee matches srgb
			if (maths.luminance(c, 0, 0) !== 0.2126 * linear)
				bad.push(c);
		}
		assert.deepEqual(bad, []);
	});

	test('contrastRatio is symmetric and lies in [1, 21]', function (assert) {
		holds(
			assert,
			fc.property(hexCode, hexCode, (a, b) => {
				const ratio = maths.contrastRatio(a, b)!;
				return (
					ratio === maths.contrastRatio(b, a) &&
					ratio >= 1 &&
					ratio <= 21
				);
			}),
		);
		assert.strictEqual(
			maths.contrastRatio('#000000', '#ffffff'),
			21,
		);
	});

	test.todo(
		'contrastText picks the ink with more contrast',
		function (assert) {
			// white 2.33:1, black 9.0:1
			const ink = maths.contrastText('#5fbf3a');
			const other = ink === '#000000' ? '#ffffff' : '#000000';
			assert.ok(
				maths.contrastRatio('#5fbf3a', ink)! >=
					maths.contrastRatio('#5fbf3a', other)!,
			);
		},
	);

	test.todo(
		'every sRGB colour has OKLCH chroma within maxOklchChroma at its lightness and hue',
		function (assert) {
			// bisection stops at exit
			const [l, c, h] = maths.rgbToOklch(0, 0, 255);
			assert.ok(c <= maths.maxOklchChroma(l, h) + 1e-4);
		},
	);

	test('every list colour name reads back from its hex in any case, exhaustive over the 5000 names', function (assert) {
		const bad = colornames.filter(
			(c) =>
				getColourName(c.hex) !== c.name ||
				getColourName(c.hex.toUpperCase()) !== c.name ||
				getColourName(c.hex.slice(1)) !== c.name,
		);
		assert.deepEqual(bad, []);
		assert.strictEqual(colornames.length, 5000);
	});

	test('curated palettes have unique ids and names, exhaustive over the collection', function (assert) {
		assert.strictEqual(
			new Set(CURATED_PALETTES.map((p) => p.id)).size,
			CURATED_PALETTES.length,
		);
		assert.strictEqual(
			new Set(CURATED_PALETTES.map((p) => p.name)).size,
			CURATED_PALETTES.length,
		);
	});

	test.todo(
		'every curated palette colour is a six-digit hex',
		function (assert) {
			// glassmorphism carries alpha
			const bad = CURATED_PALETTES.flatMap((p) =>
				p.colors.filter((c) => !maths.hexToRgb(c)),
			);
			assert.deepEqual(bad, []);
		},
	);

	test('parseColour and detectColour give null or three finite channels on any text', function (assert) {
		const formats: ColourFormat[] = [
			'hex',
			'rgb',
			'rgb-decimal',
			'hsl',
			'lab',
			'lch',
			'oklab',
			'oklch',
		];
		holds(
			assert,
			fc.property(
				colourText,
				fc.constantFrom(...formats),
				(text, format) =>
					[
						parseColour(format, text),
						detectColour(text),
					].every(
						(rgb) =>
							rgb === null ||
							(rgb.length === 3 &&
								rgb.every(
									Number.isFinite,
								)),
					),
			),
			1000,
		);
		assert.strictEqual(
			detectColour(`lab(${'9'.repeat(150)} 0 0)`),
			null,
		);
	});

	test('rgb, rgb-decimal, hsl and lab notation read back to the same hex, exhaustive over the 4-bit grid', function (assert) {
		const bad: string[] = [];
		for (const c of grid) {
			const code = hex(c).toLowerCase();
			for (const format of [
				'rgb',
				'rgb-decimal',
				'hsl',
				'lab',
			] as const) {
				const text = formatColour(code, format);
				const back = parseColour(format, text);
				if (!back || maths.rgbToHex(...back) !== code)
					bad.push(text);
			}
			for (const format of ['lab', 'oklab'] as const)
				if (
					negativeZero.test(
						formatColour(code, format),
					)
				)
					bad.push(formatColour(code, format));
		}
		assert.deepEqual(bad, []);
	});

	test.todo(
		'oklab and oklch notation read back to the same hex',
		function (assert) {
			// four decimals lose levels
			assert.strictEqual(
				maths.rgbToHex(
					...parseColour(
						'oklab',
						formatColour(
							'#00a6d2',
							'oklab',
						),
					)!,
				),
				'#00a6d2',
			);
			assert.strictEqual(
				maths.rgbToHex(
					...parseColour(
						'oklch',
						formatColour(
							'#0000d4',
							'oklch',
						),
					)!,
				),
				'#0000d4',
			);
		},
	);

	test('vision matrices keep bytes, greys, normal and achromatopsia, exhaustive over the 4-bit grid x 8 types', function (assert) {
		let bad = 0;
		let count = 0;
		for (const [type, matrix] of Object.entries(MATRICES)) {
			for (let i = 0; i < 4096; i++) {
				const [r, g, b] = [
					(i >> 8) * 17,
					((i >> 4) & 15) * 17,
					(i & 15) * 17,
				];
				const o = applyMatrix(matrix, r, g, b);
				if (o.some((v) => v < 0 || v > 255)) bad++;
				if (
					r === g &&
					g === b &&
					o.some((v) => v !== r)
				)
					bad++;
				if (
					type === 'normal' &&
					(o[0] !== r || o[1] !== g || o[2] !== b)
				)
					bad++;
				if (
					type === 'achromatopsia' &&
					!(o[0] === o[1] && o[1] === o[2])
				)
					bad++;
				count++;
			}
		}
		assert.strictEqual(bad, 0);
		assert.strictEqual(count, 4096 * 8);
	});

	test('wrapped hues lie in [0, 360) and keep in-range hues', function (assert) {
		const hue = fc.oneof(
			fc.double({ noNaN: true, noDefaultInfinity: true }),
			fc.double({ min: -1e-10, max: 1e-10, noNaN: true }),
		);
		holds(
			assert,
			fc.property(
				hue,
				(h) =>
					[maths.wrapped, paint.wrapAngle].every(
						(wrap) => {
							const w = wrap(h);
							return (
								w >= 0 &&
								w < 360
							);
						},
					) &&
					(h < 0 ||
						h >= 360 ||
						maths.wrapped(h) === h),
			),
		);
		assert.strictEqual(maths.wrapped(-1e-14), 0);
	});

	test('converter values and colour round trip in every solid space, exhaustive over the 4-bit grid x 8 spaces', function (assert) {
		const bad: string[] = [];
		for (const space of solidSpaces)
			for (const c of grid)
				if (
					hex(
						notation.colourOf(
							notation.valuesOf(
								c,
								space,
							),
							space,
						),
					) !== hex(c)
				)
					bad.push(`${space} ${hex(c)}`);
		assert.deepEqual(bad, []);
		assert.strictEqual(solidSpaces.length, 8);
	});

	test('converter read gives undefined or finite values of the space on any text', function (assert) {
		holds(
			assert,
			fc.property(
				colourText,
				fc.constantFrom(...solidSpaces),
				(text, space) => {
					const values = notation.read(
						text,
						space,
					);
					return (
						values === undefined ||
						(values.length ===
							channels(space)
								.length &&
							values.every(
								Number.isFinite,
							))
					);
				},
			),
			1000,
		);
		assert.strictEqual(
			notation.read(
				'oklab(0, 5.346467545814826e+103, 0)',
				'rgb',
			),
			undefined,
		);
	});

	test.todo(
		'converter text reads back to the same hex in lch, oklab and oklch',
		function (assert) {
			// printed precision loses levels
			for (const [code, space] of [
				['#0000DD', 'oklch'],
				['#00DD99', 'oklab'],
				['#0000CC', 'lch'],
			] as const) {
				const colour = atlas.readColour(code)!;
				const back = notation.read(
					notation.format(
						notation.valuesOf(
							colour,
							space,
						),
						space,
					),
					space,
				)!;
				assert.strictEqual(
					hex(notation.colourOf(back, space)),
					code,
				);
			}
		},
	);

	test('harmony returns the base at baseIndex outside monochromatic, exhaustive over the 4-bit grid x 3 spaces x 11 modes', function (assert) {
		const bad: string[] = [];
		let count = 0;
		for (const space of wheel.wheelSpaces)
			for (const c of grid) {
				const parts = wheel.partsOf(space, c);
				for (
					let mode = 0;
					mode < wheel.modes.length;
					mode++
				) {
					if (mode === wheel.monochromatic)
						continue;
					const out = wheel.harmony(
						space,
						parts,
						mode,
					);
					if (
						hex(
							out[
								wheel.baseIndex(
									mode,
								)
							]!,
						) !== hex(c)
					)
						bad.push(
							`${space} ${mode} ${hex(c)}`,
						);
					count++;
				}
			}
		assert.deepEqual(bad, []);
		assert.strictEqual(count, 3 * 4096 * (wheel.modes.length - 1));
	});

	test.todo(
		'monochromatic harmony returns the base at baseIndex',
		function (assert) {
			// softens chroma above 0.6
			const c = atlas.readColour('#0088DD')!;
			const out = wheel.harmony(
				'oklch',
				wheel.partsOf('oklch', c),
				wheel.monochromatic,
			);
			assert.strictEqual(
				hex(out[wheel.baseIndex(wheel.monochromatic)]!),
				'#0088DD',
			);
		},
	);

	test('gradient mix returns its ends at t = 0 and 1, exhaustive over the 4-bit grid x 3 spaces', function (assert) {
		const other: Rgb = [0.2, 0.6, 0.9];
		const bad: string[] = [];
		for (const space of paint.spaces)
			for (const c of grid)
				if (
					hex(paint.mix(c, other, 0, space)) !==
						hex(c) ||
					hex(paint.mix(other, c, 1, space)) !==
						hex(c)
				)
					bad.push(`${space} ${hex(c)}`);
		assert.deepEqual(bad, []);
	});

	test('a stop added in the widest gap moves the sRGB picture by at most one level', function (assert) {
		const stops = fc
			.uniqueArray(fc.integer({ min: 0, max: 100 }), {
				minLength: 2,
				maxLength: 5,
			})
			.chain((positions) =>
				fc
					.array(hexCode, {
						minLength: positions.length,
						maxLength: positions.length,
					})
					.map((codes) =>
						positions.map(
							(position, i) => ({
								id: `s${i}`,
								colour: codes[
									i
								]!,
								position,
							}),
						),
					),
			);
		holds(
			assert,
			fc.property(stops, (stops) => {
				const more = [
					...stops,
					paint.stopForWidestGap(stops, 'srgb'),
				];
				for (let q = 0; q <= 100; q++) {
					const a = maths.hexToRgb(
						paint.colourAt(
							stops,
							q,
							'srgb',
						),
					)!;
					const b = maths.hexToRgb(
						paint.colourAt(more, q, 'srgb'),
					)!;
					if (
						a.some(
							(v, i) =>
								Math.abs(
									v -
										b[
											i
										]!,
								) > 1,
						)
					)
						return false;
				}
				return true;
			}),
			200,
		);
	});

	test('pigment blend puts three steps in each gap and is allowed for 2 to 5 stops, exhaustive over 0..20 stops', function (assert) {
		for (let n = 0; n <= 20; n++) {
			const stops = Array.from({ length: n }, (_, i) => ({
				id: `p${i}`,
				colour: '#123456',
				position: i * 5,
			}));
			const blendable = n >= 2 && n <= 5;
			assert.strictEqual(
				paint.pigmentBlend(stops).length,
				n === 0 ? 0 : 4 * (n - 1) + 1,
				`${n} stops`,
			);
			assert.strictEqual(
				paint.canBlend(stops),
				blendable,
				`${n} stops`,
			);
		}
	});

	test('atlas harmony at 0 degrees is the colour and lamps nest, exhaustive over the 4-bit grid', function (assert) {
		const bad: string[] = [];
		for (const c of grid) {
			if (
				hex(atlas.harmony(c, [0])[0]!) !== hex(c) ||
				hex(atlas.harmony(c, [360])[0]!) !== hex(c)
			)
				bad.push(hex(c));
			for (const row of atlas.contrastRows(c)) {
				const [aa, aaa, large] = row.lamps.map(
					(lamp) => lamp.on,
				);
				if ((aaa && !aa) || (aa && !large))
					bad.push(`${hex(c)} ${row.against}`);
			}
		}
		assert.deepEqual(bad, []);
	});

	test('the contrast checker finds an AA suggestion for every pair below AA', function (assert) {
		const aaTargets = targets.filter(
			(target) => target.level === 'AA',
		);
		holds(
			assert,
			fc.property(
				colour,
				colour,
				(fg, bg) =>
					kitContrast(fg, bg) >= 4.5 ||
					aaTargets.every(
						(target) =>
							suggest(
								target,
								fg,
								bg,
							) !== undefined,
					),
			),
			200,
		);
	});

	test('extractor clusters keep every pixel and coverage shares sum to one', function (assert) {
		const pixel = fc
			.tuple(byte, byte, byte)
			.map(([r, g, b]) => maths.rgbToOklab(r, g, b));
		holds(
			assert,
			fc.property(
				fc.array(pixel, {
					minLength: 1,
					maxLength: 200,
				}),
				fc.integer({ min: 1, max: 12 }),
				fc.integer(),
				(pixels, k, seed) => {
					let state = seed >>> 0;
					const random = () =>
						(state =
							(state * 1103515245 +
								12345) >>>
							0) /
						2 ** 32;
					const clusters =
						extractor.clusterPixels(
							pixels,
							k,
							random,
						);
					const shares = extractor.coverage(
						clusters,
						extractor.rankClusters(
							clusters,
							'vibrant',
							4,
						),
					);
					return (
						clusters.reduce(
							(sum, c) =>
								sum + c.count,
							0,
						) === pixels.length &&
						Math.abs(
							shares.reduce(
								(a, b) => a + b,
								0,
							) - 1,
						) < 1e-9
					);
				},
			),
			100,
		);
	});

	test('painting leaves transparent pixels and gives every other pixel a palette ink', function (assert) {
		const data = fc.array(
			fc.tuple(byte, byte, byte, fc.constantFrom(0, 1, 255)),
			{ minLength: 1, maxLength: 50 },
		);
		holds(
			assert,
			fc.property(
				data,
				fc.array(hexCode, {
					minLength: 1,
					maxLength: 6,
				}),
				(pixels, inks) => {
					const before = new Uint8ClampedArray(
						pixels.flat(),
					);
					const after = before.slice();
					extractor.paintPixels(after, inks);
					return pixels.every(
						([r, g, b, a], i) => {
							const out = [
								...after.subarray(
									i * 4,
									i * 4 +
										4,
								),
							];
							if (a === 0)
								return (
									out.join() ===
									[
										r,
										g,
										b,
										a,
									].join()
								);
							return (
								out[3] === a &&
								inks.includes(
									maths.rgbToHex(
										out[0]!,
										out[1]!,
										out[2]!,
									),
								)
							);
						},
					);
				},
			),
			50,
		);
	});

	test.todo(
		'painting gives each pixel its nearest palette colour',
		function (assert) {
			// 5-bit lookup paints black
			const data = new Uint8ClampedArray([7, 7, 7, 255]);
			extractor.paintPixels(data, ['#000000', '#070707']);
			assert.deepEqual([...data], [7, 7, 7, 255]);
		},
	);

	test('palette slugs are lowercase words joined by single hyphens and slugging is idempotent', function (assert) {
		holds(
			assert,
			fc.property(fc.string(), (name) => {
				const s = slug(name);
				return (
					/^[a-z0-9-]*$/.test(s) &&
					!s.includes('--') &&
					slug(s) === s
				);
			}),
		);
	});

	test.todo('palette slugs carry no edge hyphen', function (assert) {
		// trim runs after hyphenation
		assert.strictEqual(slug(' a'), 'a');
	});

	test.todo('a grey gives a grey shade ramp', function (assert) {
		// near-zero max reads saturated
		const shades = generateShades('#ffffff', 'classic')!;
		assert.ok(
			shades.every(
				({ hex }) =>
					hex.slice(1, 3) === hex.slice(3, 5) &&
					hex.slice(3, 5) === hex.slice(5, 7),
			),
		);
	});
});
