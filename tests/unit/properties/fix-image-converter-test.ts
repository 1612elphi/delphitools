import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { encodeBmp } from 'delphitools-v2/components/tools/image-converter/encode';
import { uniqueName } from 'delphitools-v2/lib/zip-files';

// matches holds() seed
const SEED = 0x64656c70;

module('Property | fix image-converter', function () {
	// 82a90fcf
	test('encodeBmp: every pixel sits at its row-relative offset, padding is zero', async function (assert) {
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 1, max: 9 }),
				fc.integer({ min: 1, max: 6 }),
				fc.constantFrom<24 | 32>(24, 32),
				fc.infiniteStream(
					fc.integer({ min: 1, max: 255 }),
				),
				async (width, height, depth, stream) => {
					const data = Uint8ClampedArray.from(
						stream.take(width * height * 4),
					);
					const bytes = new Uint8Array(
						await encodeBmp(
							{
								width,
								height,
								data,
							} as ImageData,
							depth,
						).arrayBuffer(),
					);
					const bpp = depth / 8;
					const rowSize =
						Math.ceil((width * bpp) / 4) *
						4;
					if (
						bytes.length !==
						54 + rowSize * height
					)
						return false;
					for (let y = 0; y < height; y++) {
						const row = 54 + y * rowSize;
						for (
							let x = 0;
							x < width;
							x++
						) {
							const i =
								(y * width +
									x) *
								4;
							const at =
								row + x * bpp;
							if (
								bytes[at] !==
									data[
										i +
											2
									] ||
								bytes[
									at + 1
								] !==
									data[
										i +
											1
									] ||
								bytes[
									at + 2
								] !== data[i] ||
								(bpp === 4 &&
									bytes[
										at +
											3
									] !==
										data[
											i +
												3
										])
							)
								return false;
						}
						for (
							let p = width * bpp;
							p < rowSize;
							p++
						)
							if (
								bytes[
									row + p
								] !== 0
							)
								return false;
					}
					return true;
				},
			),
			{ seed: SEED, numRuns: 300 },
		);
		assert.ok(true);
	});

	// 4380c10b, 34e7a721
	test('uniqueName: archive names never repeat and keep their extension', function (assert) {
		const name = fc.oneof(
			fc.constantFrom(
				'a.png',
				'a (2).png',
				'a (3).png',
				'a',
				'a (2)',
				'.png',
				'a.b.png',
			),
			fc.stringMatching(/^[ab .()2]{0,6}$/),
		);
		holds(
			assert,
			fc.property(
				fc.array(name, { maxLength: 12 }),
				(names) => {
					const taken = new Set<string>();
					const seen = new Set<string>();
					return names.every((n) => {
						const out = uniqueName(
							n,
							taken,
						);
						const dot = n.lastIndexOf('.');
						const ok =
							!seen.has(out) &&
							(seen.has(n) ||
								out === n) &&
							(dot <= 0 ||
								out.endsWith(
									n.slice(
										dot,
									),
								));
						seen.add(out);
						return ok;
					});
				},
			),
		);
	});
});
