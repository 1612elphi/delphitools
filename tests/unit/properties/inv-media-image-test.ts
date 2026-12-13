import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { applyFades, peakDb } from 'delphitools-v2/lib/audio';
import {
	encodeWav,
	extractPeaks,
	wavHeader,
} from 'delphitools-v2/lib/audio-dsp';
import { dbToGain, planGain } from 'delphitools-v2/lib/normalise';
import { DITHER_ALGORITHMS, dither } from 'delphitools-v2/lib/dither';
import {
	AnimatedGifEncoder,
	encodeGif,
	type GifQuantisation,
} from 'delphitools-v2/lib/gif';
import { buildIco } from 'delphitools-v2/lib/ico';
import { encodeTiff } from 'delphitools-v2/lib/tiff';
import { parseMetadata, stripMetadata } from 'delphitools-v2/lib/metadata';
import {
	diffPixels,
	share,
} from 'delphitools-v2/components/tools/image-diff/diff';
import { clampSpan } from 'delphitools-v2/components/tools/media/trim-span';
import { overview } from 'delphitools-v2/components/tools/media/capture';
import { spread } from 'delphitools-v2/components/tools/media/frames';
import { bars } from 'delphitools-v2/components/tools/waveform-genny/bars';
import {
	composite,
	separateRange,
	separationTable,
} from 'delphitools-v2/components/tools/riso-separator/separate';

class Sweep {
	cases = 0;
	failure: string | null = null;

	check(ok: boolean, describe: () => string) {
		this.cases++;
		if (!ok && this.failure === null) this.failure = describe();
	}

	settle(assert: Assert, count: number) {
		assert.strictEqual(this.failure, null, 'no counterexample');
		assert.strictEqual(this.cases, count, 'domain size');
	}
}

interface GifFrame {
	palette: Uint8Array;
	indices: number[];
	transparent: number | null;
}

function decodeGif(bytes: Uint8Array): GifFrame[] {
	const fail = (why: string) => {
		throw new Error(why);
	};
	const width = bytes[6]! | (bytes[7]! << 8);
	const height = bytes[8]! | (bytes[9]! << 8);
	let i = 13;
	const flags = bytes[10]!;
	const global =
		flags & 0x80
			? bytes.subarray(i, (i += 3 * (2 << (flags & 7))))
			: null;
	const frames: GifFrame[] = [];
	let transparent: number | null = null;
	const chain = () => {
		const parts: number[] = [];
		for (;;) {
			if (i >= bytes.length)
				fail('sub-blocks run past the file');
			const size = bytes[i++]!;
			if (!size) break;
			if (i + size > bytes.length)
				fail('sub-block longer than the file');
			parts.push(...bytes.subarray(i, (i += size)));
		}
		return Uint8Array.from(parts);
	};
	for (;;) {
		const block = bytes[i++];
		if (block === 0x3b) break;
		if (block === 0x21) {
			const label = bytes[i++];
			const body = chain();
			if (label === 0xf9)
				transparent = body[0]! & 1 ? body[3]! : null;
			continue;
		}
		if (block !== 0x2c) fail(`unknown block ${block} at ${i - 1}`);
		const local = bytes[i + 8]!;
		i += 9;
		const palette =
			local & 0x80
				? bytes.subarray(
						i,
						(i += 3 * (2 << (local & 7))),
					)
				: global;
		if (!palette) fail('no colour table');
		const minCodeSize = bytes[i++]!;
		const indices = lzwDecode(chain(), minCodeSize, width * height);
		frames.push({ palette: palette!, indices, transparent });
		transparent = null;
	}
	if (i !== bytes.length) fail('bytes after the trailer');
	return frames;
}

function lzwDecode(data: Uint8Array, minCodeSize: number, pixels: number) {
	const clear = 1 << minCodeSize;
	const end = clear + 1;
	const prefix = new Int32Array(4096).fill(-1);
	const suffix = new Uint8Array(4096);
	for (let c = 0; c < clear; c++) suffix[c] = c;
	const expand = (code: number) => {
		const s: number[] = [];
		for (let c = code; c >= 0; c = prefix[c]!) s.push(suffix[c]!);
		return s.reverse();
	};
	let size = minCodeSize + 1;
	let avail = end + 1;
	let previous = -1;
	let at = 0;
	const out: number[] = [];
	for (;;) {
		if (at + size > data.length * 8)
			throw new Error(`code runs past the data at bit ${at}`);
		let code = 0;
		for (let k = 0; k < size; k++, at++)
			code |= ((data[at >> 3]! >> (at & 7)) & 1) << k;
		if (code === clear) {
			size = minCodeSize + 1;
			avail = end + 1;
			previous = -1;
			continue;
		}
		if (code === end) break;
		if (code > avail || (previous < 0 && code >= clear))
			throw new Error(`bad code ${code}`);
		const s =
			code < avail
				? expand(code)
				: [...expand(previous), expand(previous)[0]!];
		if (previous >= 0 && avail < 4096) {
			prefix[avail] = previous;
			suffix[avail] = s[0]!;
			avail++;
			if (avail === 1 << size && size < 12) size++;
		}
		out.push(...s);
		previous = code;
	}
	if (data.length * 8 - at >= 8)
		throw new Error('whole bytes after the end code');
	for (; at < data.length * 8; at++)
		if ((data[at >> 3]! >> (at & 7)) & 1)
			throw new Error('padding not zero');
	if (out.length !== pixels)
		throw new Error(`${out.length} pixels, expected ${pixels}`);
	return out;
}

const MASKS: Record<GifQuantisation, number[]> = {
	rgb565: [0xf8, 0xfc, 0xf8],
	rgb444: [0xf0, 0xf0, 0xf0],
	rgba4444: [0xf0, 0xf0, 0xf0],
};

// few colours: exact palette
const fewColourImage = fc
	.record({
		width: fc.integer({ min: 1, max: 12 }),
		height: fc.integer({ min: 1, max: 12 }),
		maxColours: fc.integer({ min: 2, max: 40 }),
		mode: fc.constantFrom<GifQuantisation>(
			'rgb565',
			'rgb444',
			'rgba4444',
		),
		seed: fc.array(fc.integer({ min: 0, max: 0xffffffff }), {
			minLength: 1,
			maxLength: 39,
		}),
		picks: fc.array(fc.nat(), { minLength: 144, maxLength: 144 }),
		holes: fc.array(fc.boolean(), {
			minLength: 144,
			maxLength: 144,
		}),
	})
	.map(({ width, height, maxColours, mode, seed, picks, holes }) => {
		const colours = seed.slice(0, maxColours - 1);
		const rgba = new Uint8ClampedArray(width * height * 4);
		for (let p = 0; p < width * height; p++) {
			const c = colours[picks[p]! % colours.length]!;
			rgba.set(
				[
					c >>> 24,
					(c >>> 16) & 255,
					(c >>> 8) & 255,
					mode === 'rgba4444' && holes[p]
						? c & 127
						: 255,
				],
				p * 4,
			);
		}
		return { width, height, maxColours, mode, rgba };
	});

function decodesToSource(
	frame: GifFrame,
	rgba: Uint8ClampedArray,
	mode: GifQuantisation,
): boolean {
	const mask = MASKS[mode];
	return frame.indices.every((index, p) => {
		if (mode === 'rgba4444' && rgba[p * 4 + 3]! < 128)
			return index === frame.transparent;
		return [0, 1, 2].every(
			(c) =>
				frame.palette[index * 3 + c] ===
				(rgba[p * 4 + c]! & mask[c]!),
		);
	});
}

function gifWithComment(frames: Uint8ClampedArray[], text: string) {
	const encoder = new AnimatedGifEncoder(2, 2, 16, 'rgba4444');
	for (const frame of frames) encoder.addFrame(frame, 100);
	const gif = encoder.finish();
	const comment = [
		0x21,
		0xfe,
		text.length,
		...[...text].map((c) => c.charCodeAt(0)),
		0,
	];
	return Uint8Array.from([
		...gif.subarray(0, gif.length - 1),
		...comment,
		0x3b,
	]);
}

const sameBytes = (
	a: Uint8Array | Uint8ClampedArray,
	b: Uint8Array | Uint8ClampedArray,
) => a.length === b.length && a.every((v, i) => v === b[i]);

module('Property | media and image invariants', function () {
	test('wavHeader sizes match the payload: RIFF = 36 + data, byte rate = rate x block align', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 0, max: 2 ** 31 }),
				fc.integer({ min: 1, max: 384000 }),
				fc.integer({ min: 1, max: 8 }),
				fc.constantFrom<8 | 16>(8, 16),
				(bytes, rate, channels, bits) => {
					const view = wavHeader(
						bytes,
						rate,
						channels,
						bits,
					);
					const align = (channels * bits) / 8;
					return (
						view.getUint32(4, true) ===
							36 + bytes &&
						view.getUint32(40, true) ===
							bytes &&
						view.getUint16(32, true) ===
							align &&
						view.getUint32(28, true) ===
							rate * align &&
						view.getUint16(22, true) ===
							channels
					);
				},
			),
		);
	});

	test('encodeWav: file length = 44 + data size field = RIFF size + 8', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 4 }),
				fc.integer({ min: 0, max: 64 }),
				(channels, frames) => {
					const out = encodeWav(
						Array.from(
							{ length: channels },
							() =>
								new Float32Array(
									frames,
								),
						),
						44100,
					);
					const view = new DataView(out.buffer);
					return (
						out.length ===
							44 +
								frames *
									channels *
									2 &&
						view.getUint32(40, true) ===
							out.length - 44 &&
						view.getUint32(4, true) ===
							out.length - 8
					);
				},
			),
		);
	});

	test('encodeWav keeps every 16-bit sample in range with its sign and no louder than sample x gain', function (assert) {
		const samples = new Float32Array(65536);
		for (let v = -32768; v < 32768; v++)
			samples[v + 32768] = v / 32768;
		const sweep = new Sweep();
		for (const gain of [0, 0.5, 1, 2, 1000]) {
			const view = new DataView(
				encodeWav([samples], 44100, gain).buffer,
			);
			for (let v = -32768; v < 32768; v++) {
				const out = view.getInt16(
					44 + (v + 32768) * 2,
					true,
				);
				sweep.check(
					Math.sign(out) ===
						Math.sign(v * gain) ||
						out === 0,
					() => `gain ${gain} v ${v} -> ${out}`,
				);
				sweep.check(
					Math.abs(out) <= Math.abs(v * gain),
					() => `gain ${gain} v ${v} -> ${out}`,
				);
			}
		}
		sweep.settle(assert, 5 * 65536 * 2);
	});

	test.todo(
		'encodeWav then the 1/32768 decode scale is identity on every 16-bit sample',
		function (assert) {
			const view = new DataView(
				encodeWav([Float32Array.of(1 / 32768)], 44100)
					.buffer,
			);
			assert.strictEqual(view.getInt16(44, true), 1);
		},
	);

	test('extractPeaks buckets tile the clip: every index lands in a bucket, none past the ends', function (assert) {
		const sweep = new Sweep();
		for (let length = 1; length <= 48; length++) {
			const ramp = Float32Array.from({ length }, (_, i) => i);
			for (let buckets = 1; buckets <= 64; buckets++) {
				const { min, max } = extractPeaks(
					[ramp],
					buckets,
				);
				const seen = new Uint8Array(length);
				let ok = true;
				for (let b = 0; b < buckets; b++) {
					ok &&=
						min[b]! >= 0 &&
						max[b]! <= length - 1;
					ok &&= min[b]! <= max[b]!;
					for (let i = min[b]!; i <= max[b]!; i++)
						seen[i] = 1;
				}
				sweep.check(
					ok && seen.every(Boolean),
					() =>
						`length ${length} buckets ${buckets}`,
				);
			}
		}
		sweep.settle(assert, 48 * 64);
	});

	test('extractPeaks never exceeds the source extremes and reaches them', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(
					fc.array(
						fc.float({
							min: -4,
							max: 4,
							noNaN: true,
						}),
						{
							minLength: 40,
							maxLength: 40,
						},
					),
					{ minLength: 1, maxLength: 3 },
				),
				fc.integer({ min: 1, max: 60 }),
				(rows, buckets) => {
					const channels = rows.map((row) =>
						Float32Array.from(row),
					);
					const { min, max } = extractPeaks(
						channels,
						buckets,
					);
					const all = channels.flatMap((c) => [
						...c,
					]);
					const hi = Math.max(...all);
					const lo = Math.min(...all);
					return (
						Math.max(...max) === hi &&
						Math.min(...min) === lo
					);
				},
			),
			200,
		);
	});

	test('capture overview: mirrored, at most `buckets` columns, top equals the loudest peak', function (assert) {
		const sweep = new Sweep();
		for (let length = 0; length <= 48; length++) {
			const peaks = Array.from({ length }, (_, i) => i / 48);
			for (let buckets = 0; buckets <= 64; buckets++) {
				const { min, max } = overview(peaks, buckets);
				const top = length ? (length - 1) / 48 : 0;
				sweep.check(
					max.length ===
						Math.max(
							1,
							Math.min(
								buckets,
								length,
							),
						) &&
						max.every(
							(v, i) =>
								v ===
									-min[
										i
									]! &&
								v >= 0,
						) &&
						Math.max(...max) ===
							Math.fround(top),
					() =>
						`length ${length} buckets ${buckets}`,
				);
			}
		}
		sweep.settle(assert, 49 * 65);
	});

	test('frames spread: indices inside 0..total-1, rising, distinct when count <= total', function (assert) {
		const sweep = new Sweep();
		for (let count = 1; count <= 64; count++)
			for (let total = 1; total <= 64; total++) {
				const picks = spread(count, total);
				sweep.check(
					picks.length === count &&
						picks.every(
							(v, i) =>
								v >= 0 &&
								v < total &&
								(i === 0 ||
									(count <=
									total
										? v >
											picks[
												i -
													1
											]!
										: v >=
											picks[
												i -
													1
											]!)),
						),
					() => `count ${count} total ${total}`,
				);
			}
		sweep.settle(assert, 64 * 64);
	});

	test('applyFades keeps samples in range, never louder, silent at faded ends, rising through a fade-in clear of the fade-out', function (assert) {
		const sweep = new Sweep();
		let count = 0;
		for (let frames = 0; frames <= 32; frames++)
			for (let fadeIn = 0; fadeIn <= frames; fadeIn++)
				for (
					let fadeOut = 0;
					fadeOut <= frames;
					fadeOut++
				) {
					const up = new Float32Array(
						frames,
					).fill(1);
					const down = new Float32Array(
						frames,
					).fill(-1);
					applyFades(
						[up, down],
						1,
						fadeIn,
						fadeOut,
					);
					sweep.check(
						up.every(
							(v, i) =>
								v >= 0 &&
								v <= 1 &&
								down[i] ===
									-v &&
								(i === 0 ||
									i >=
										fadeIn ||
									i >=
										frames -
											fadeOut ||
									v >=
										up[
											i -
												1
										]!),
						) &&
							(!fadeIn ||
								up[0] === 0) &&
							(!fadeOut ||
								up[
									frames -
										1
								] === 0),
						() =>
							`frames ${frames} in ${fadeIn} out ${fadeOut}`,
					);
					count++;
				}
		sweep.settle(assert, count);
	});

	test('normalise: the planned gain never takes the 16-bit export past the ceiling', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(
					fc.float({
						min: -1,
						max: 1,
						noNaN: true,
					}),
					{
						minLength: 1,
						maxLength: 64,
					},
				),
				fc.double({ min: -70, max: 0, noNaN: true }),
				fc.double({ min: -40, max: 0, noNaN: true }),
				fc.double({ min: -12, max: 0, noNaN: true }),
				(row, lufs, target, ceiling) => {
					const channels = [
						Float32Array.from(row),
					];
					const peak = peakDb(channels);
					const plan = planGain(
						lufs,
						peak,
						target,
						ceiling,
					);
					const view = new DataView(
						encodeWav(
							channels,
							48000,
							dbToGain(plan.gainDb),
						).buffer,
					);
					let loudest = 0;
					for (
						let i = 44;
						i < view.byteLength;
						i += 2
					)
						loudest = Math.max(
							loudest,
							Math.abs(
								view.getInt16(
									i,
									true,
								),
							),
						);
					return (
						peak <= 0 &&
						plan.outPeakDb <=
							ceiling + 1e-9 &&
						loudest <=
							32768 *
								dbToGain(
									ceiling,
								) *
								(1 + 1e-9)
					);
				},
			),
			200,
		);
	});

	test('dither: every algorithm at every level count 2..256 puts all 256 greys on the palette, alpha kept', function (assert) {
		const sweep = new Sweep();
		for (const { id } of DITHER_ALGORITHMS)
			for (let levels = 2; levels <= 256; levels++) {
				const data = new Uint8ClampedArray(256 * 4);
				for (let v = 0; v < 256; v++)
					data.set([v, v, v, v], v * 4);
				dither(data, 16, 16, {
					algorithm: id,
					colour: false,
					levels,
					scale: 1,
				});
				const step = 255 / (levels - 1);
				const used = new Set<number>();
				let ok = true;
				for (let p = 0; p < 256; p++) {
					const x = data[p * 4]!;
					const k = Math.round(x / step);
					used.add(x);
					ok &&=
						Math.abs(x - k * step) <=
							0.5 + 1e-9 &&
						data[p * 4 + 1] === x &&
						data[p * 4 + 2] === x &&
						data[p * 4 + 3] === p;
				}
				sweep.check(
					ok && used.size <= levels,
					() => `${id} levels ${levels}`,
				);
			}
		sweep.settle(assert, DITHER_ALGORITHMS.length * 255);
	});

	test('dither in colour puts every channel on the palette at any cell scale', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 10 }),
				fc.integer({ min: 1, max: 10 }),
				fc.integer({ min: 2, max: 16 }),
				fc.integer({ min: 1, max: 4 }),
				fc.constantFrom(
					...DITHER_ALGORITHMS.map((a) => a.id),
				),
				fc.array(fc.integer({ min: 0, max: 255 }), {
					minLength: 400,
					maxLength: 400,
				}),
				(
					width,
					height,
					levels,
					scale,
					algorithm,
					bytes,
				) => {
					const data = Uint8ClampedArray.from(
						bytes.slice(
							0,
							width * height * 4,
						),
					);
					dither(data, width, height, {
						algorithm,
						colour: true,
						levels,
						scale,
					});
					const step = 255 / (levels - 1);
					return data.every(
						(x, i) =>
							(i & 3) === 3 ||
							Math.abs(
								x -
									Math.round(
										x /
											step,
									) *
										step,
							) <=
								0.5 + 1e-9,
					);
				},
			),
			200,
		);
	});

	test('gif: an image with few enough colours decodes back to its masked colours under a strict decoder', function (assert) {
		holds(
			assert,
			fc.property(
				fewColourImage,
				({ width, height, maxColours, mode, rgba }) => {
					const [frame] = decodeGif(
						encodeGif(
							rgba,
							width,
							height,
							maxColours,
							mode,
						),
					);
					return decodesToSource(
						frame!,
						rgba,
						mode,
					);
				},
			),
			150,
		);
	});

	test('gif: animated frames decode back to their masked colours, through LZW table resets', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 0, max: 0xffffffff }),
				fc.integer({ min: 128, max: 255 }),
				(seed, colours) => {
					let state = seed;
					const next = () => {
						state =
							(Math.imul(
								state,
								1664525,
							) +
								1013904223) >>>
							0;
						return state;
					};
					const palette = Array.from(
						{ length: colours },
						next,
					);
					const frames = [0, 1].map(() => {
						const rgba =
							new Uint8ClampedArray(
								80 * 80 * 4,
							);
						for (
							let p = 0;
							p < 80 * 80;
							p++
						) {
							const c =
								palette[
									next() %
										colours
								]!;
							rgba.set(
								[
									c >>>
										24,
									(c >>>
										16) &
										255,
									(c >>>
										8) &
										255,
									255,
								],
								p * 4,
							);
						}
						return rgba;
					});
					const encoder = new AnimatedGifEncoder(
						80,
						80,
						256,
					);
					for (const rgba of frames)
						encoder.addFrame(rgba, 40);
					const decoded = decodeGif(
						encoder.finish(),
					);
					return (
						decoded.length === 2 &&
						decoded.every((frame, k) =>
							decodesToSource(
								frame,
								frames[k]!,
								'rgb565',
							),
						)
					);
				},
			),
			4,
		);
	});

	test('metadata: a GIF comment after a frame is reported, stripped, and stripping is idempotent and keeps the pixels', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(
					fc
						.array(
							fc.integer({
								min: 0,
								max: 255,
							}),
							{
								minLength: 16,
								maxLength: 16,
							},
						)
						.map((v) =>
							Uint8ClampedArray.from(
								v,
							),
						),
					{ minLength: 1, maxLength: 3 },
				),
				fc.stringMatching(/^[a-z]{1,20}$/),
				(frames, text) => {
					const gif = gifWithComment(
						frames,
						text,
					);
					const once = stripMetadata(gif)!;
					const twice = stripMetadata(once.data)!;
					const pixels = (bytes: Uint8Array) =>
						decodeGif(bytes).map((f) =>
							f.indices.join(),
						);
					return (
						parseMetadata(gif).entries.some(
							(e) =>
								e.label ===
									'Comment' &&
								e.detail ===
									text,
						) &&
						once.removed.includes(
							'Comment',
						) &&
						parseMetadata(once.data).entries
							.length === 0 &&
						twice.removed.length === 0 &&
						sameBytes(
							twice.data,
							once.data,
						) &&
						pixels(once.data).join('|') ===
							pixels(gif).join('|')
					);
				},
			),
			100,
		);
	});

	test('ico: the directory tiles the file, each entry pointing at its own frame, sorted by size', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(
					fc.record({
						size: fc.integer({
							min: 1,
							max: 512,
						}),
						data: fc.uint8Array({
							maxLength: 40,
						}),
					}),
					{ maxLength: 8 },
				),
				(frames) => {
					const bytes = new Uint8Array(
						buildIco(frames),
					);
					const view = new DataView(bytes.buffer);
					const count = view.getUint16(4, true);
					let offset = 6 + count * 16;
					let last = 0;
					const seen: string[] = [];
					for (let k = 0; k < count; k++) {
						const entry = 6 + k * 16;
						const length = view.getUint32(
							entry + 8,
							true,
						);
						if (
							view.getUint32(
								entry + 12,
								true,
							) !== offset
						)
							return false;
						const dim =
							view.getUint8(entry);
						const size = dim || 256;
						if (size < last && dim)
							return false;
						last = Math.max(last, size);
						seen.push(
							`${dim}:${bytes.subarray(offset, offset + length).join()}`,
						);
						offset += length;
					}
					const expected = frames
						.map(
							(f) =>
								`${f.size < 256 ? f.size : 0}:${f.data.join()}`,
						)
						.sort();
					return (
						count === frames.length &&
						offset === bytes.length &&
						seen.sort().join('|') ===
							expected.join('|')
					);
				},
			),
		);
	});

	test('tiff: tags ascend, the strip holds width x height x 4 bytes, and reading it back gives the pixels', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 9 }),
				fc.integer({ min: 1, max: 9 }),
				fc.uint8Array({
					minLength: 324,
					maxLength: 324,
				}),
				(width, height, source) => {
					const rgba = Uint8ClampedArray.from(
						source.subarray(
							0,
							width * height * 4,
						),
					);
					const buffer = encodeTiff(
						rgba,
						width,
						height,
					);
					const view = new DataView(buffer);
					const ifd = view.getUint32(4, true);
					const count = view.getUint16(ifd, true);
					const tags = new Map<number, number>();
					let previous = -1;
					for (let k = 0; k < count; k++) {
						const entry = ifd + 2 + k * 12;
						const tag = view.getUint16(
							entry,
							true,
						);
						if (tag <= previous)
							return false;
						previous = tag;
						const short =
							view.getUint16(
								entry + 2,
								true,
							) === 3 &&
							view.getUint32(
								entry + 4,
								true,
							) === 1;
						tags.set(
							tag,
							short
								? view.getUint16(
										entry +
											8,
										true,
									)
								: view.getUint32(
										entry +
											8,
										true,
									),
						);
					}
					const start = tags.get(273)!;
					const length = tags.get(279)!;
					return (
						tags.get(256) === width &&
						tags.get(257) === height &&
						length === width * height * 4 &&
						start + length ===
							buffer.byteLength &&
						sameBytes(
							new Uint8Array(
								buffer,
								start,
								length,
							),
							rgba,
						)
					);
				},
			),
		);
	});

	test('image diff of any image with itself is empty at every threshold', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 12 }),
				fc.uint8Array({ minLength: 4, maxLength: 576 }),
				fc.integer({ min: 0, max: 255 }),
				(width, bytes, threshold) => {
					const a = Uint8ClampedArray.from(
						bytes.subarray(
							0,
							bytes.length -
								(bytes.length %
									4),
						),
					);
					const stats = diffPixels(
						a,
						a.slice(),
						width,
						threshold,
					);
					return (
						stats.changed === 0 &&
						stats.max === 0 &&
						stats.box === null &&
						share(stats) === '0%'
					);
				},
			),
		);
	});

	test('image diff box is exactly the bounding box of the changed pixels, every 4 x 4 change mask', function (assert) {
		const sweep = new Sweep();
		const a = new Uint8ClampedArray(64);
		for (let mask = 0; mask < 1 << 16; mask++) {
			const b = new Uint8ClampedArray(64);
			let left = 4;
			let top = 4;
			let right = -1;
			let bottom = -1;
			for (let p = 0; p < 16; p++)
				if ((mask >> p) & 1) {
					b[p * 4 + (p & 3)] = 1 + (p & 7);
					left = Math.min(left, p & 3);
					right = Math.max(right, p & 3);
					top = Math.min(top, p >> 2);
					bottom = Math.max(bottom, p >> 2);
				}
			const { box, changed } = diffPixels(a, b, 4, 0);
			const expected = mask
				? {
						x: left,
						y: top,
						width: right - left + 1,
						height: bottom - top + 1,
					}
				: null;
			sweep.check(
				JSON.stringify(box) ===
					JSON.stringify(expected) &&
					changed ===
						[...mask.toString(2)].filter(
							(c) => c === '1',
						).length,
				() =>
					`mask ${mask.toString(2)}: ${JSON.stringify(box)}`,
			);
		}
		sweep.settle(assert, 1 << 16);
	});

	test.todo(
		'image diff share reads 100% only when every pixel changed',
		function (assert) {
			assert.notStrictEqual(
				share({
					changed: 99999,
					total: 100000,
					max: 1,
					box: null,
				}),
				'100%',
			);
		},
	);

	test.todo(
		'trim span ends inside the clip: to <= duration',
		function (assert) {
			const [, to] = clampSpan(0, 2, 1.0006);
			assert.ok(to <= 1.0006, `to ${to}`);
		},
	);

	test.todo(
		'waveform bars stay inside the image even when a column sits at full negative scale',
		function (assert) {
			const [bar] = bars(
				{
					min: Float32Array.of(-1),
					max: Float32Array.of(-1),
				},
				10,
				10,
			);
			assert.ok(
				bar!.y + bar!.height <= 10,
				`y ${bar!.y} height ${bar!.height}`,
			);
		},
	);

	test('riso: black ink on white paper separates and recombines all 256 greys within 6 levels', function (assert) {
		const white = [1, 1, 1] as const;
		const inks = [[0, 0, 0] as const];
		const table = separationTable(white, inks);
		const rgba = new Uint8ClampedArray(256 * 4);
		for (let v = 0; v < 256; v++) rgba.set([v, v, v, 255], v * 4);
		const plates = [new Uint8Array(256)];
		separateRange(rgba, table, white, plates, 0, 256);
		const out = composite(plates, 256, 1, white, inks);
		const sweep = new Sweep();
		for (let v = 0; v < 256; v++)
			for (let c = 0; c < 3; c++)
				sweep.check(
					Math.abs(out[v * 4 + c]! - v) <= 6,
					() => `grey ${v} -> ${out[v * 4 + c]}`,
				);
		sweep.settle(assert, 768);
	});
});
