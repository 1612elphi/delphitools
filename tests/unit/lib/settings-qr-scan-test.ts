import { module, test } from 'qunit';
import { qrMatrix } from 'delphitools-v2/components/tools/qr-genny/qr';
import { encodeSettingsQR } from 'delphitools-v2/lib/settings-qr';
import {
	decodeSettingsFromImage,
	loadDecoder,
	nativeQR,
	progressShare,
	readWithProgress,
	zxingDecoder,
	type Detect,
} from 'delphitools-v2/lib/settings-qr-scan';

function filler(length: number): string {
	let out = '';
	let x = 1;
	for (let i = 0; i < length; i++) {
		x = (x * 48271) % 2147483647;
		out += 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36];
	}
	return out;
}

const json = (author: string) =>
	JSON.stringify({ v: 1, values: { 'tools.commentAuthor': author } });

const TYPICAL = json('Ruby');
// incompressible filler, 2587 payload chars: version 31 at level L
const WORST = json(filler(2500));

/** codes side by side, 4 px a module, 4-module quiet zones */
async function png(...matrices: boolean[][][]): Promise<Blob> {
	const scale = 4;
	const quiet = 4;
	const sizes = matrices.map((m) => m.length + 2 * quiet);
	const canvas = new OffscreenCanvas(
		sizes.reduce((a, b) => a + b, 0) * scale,
		Math.max(...sizes) * scale,
	);
	const ctx = canvas.getContext('2d')!;
	ctx.fillStyle = '#fff';
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.fillStyle = '#000';
	let left = 0;
	for (const [i, matrix] of matrices.entries()) {
		matrix.forEach((row, y) =>
			row.forEach((dark, x) => {
				if (dark)
					ctx.fillRect(
						(left + quiet + x) * scale,
						(quiet + y) * scale,
						scale,
						scale,
					);
			}),
		);
		left += sizes[i]!;
	}
	return canvas.convertToBlob({ type: 'image/png' });
}

async function settingsMatrix(text: string) {
	const qr = await encodeSettingsQR(text);
	return { matrix: qr.matrix!, version: qr.version };
}

module('Unit | lib | settings-qr-scan', function () {
	for (const [name, decoder] of [
		['zxing', zxingDecoder],
		['default', loadDecoder],
	] as [string, () => Promise<Detect>][]) {
		test(`${name}: typical and worst-case payloads`, async function (assert) {
			const typical = await settingsMatrix(TYPICAL);
			const worst = await settingsMatrix(WORST);
			assert.strictEqual(worst.version, 31);
			assert.strictEqual(
				await decodeSettingsFromImage(
					await png(typical.matrix),
					decoder(),
				),
				TYPICAL,
			);
			assert.strictEqual(
				await decodeSettingsFromImage(
					await png(worst.matrix),
					decoder(),
				),
				WORST,
			);
		});

		test(`${name}: other QR codes are skipped`, async function (assert) {
			const foreign = qrMatrix('https://example.test', 'L')!;
			assert.strictEqual(
				await decodeSettingsFromImage(
					await png(foreign),
					decoder(),
				),
				null,
			);
			const { matrix } = await settingsMatrix(TYPICAL);
			assert.strictEqual(
				await decodeSettingsFromImage(
					await png(foreign, matrix),
					decoder(),
				),
				TYPICAL,
			);
		});
	}
});

module('Unit | lib | settings-qr-scan progress', function () {
	const body = (chunks: number[], headers: HeadersInit = {}) =>
		new Response(
			new ReadableStream<Uint8Array>({
				start(controller) {
					for (const n of chunks)
						controller.enqueue(
							new Uint8Array(n),
						);
					controller.close();
				},
			}),
			{ headers },
		);

	test('readWithProgress reports each chunk against content-length', async function (assert) {
		const seen: [number, number][] = [];
		const bytes = await readWithProgress(
			body([3, 4, 5], { 'content-length': '12' }),
			(loaded, total) => seen.push([loaded, total]),
		);
		assert.strictEqual(bytes.byteLength, 12);
		assert.deepEqual(seen, [
			[3, 12],
			[7, 12],
			[12, 12],
		]);
	});

	test('readWithProgress without content-length reports total 0', async function (assert) {
		const seen: number[] = [];
		await readWithProgress(body([2, 2]), (_, total) =>
			seen.push(total),
		);
		assert.deepEqual(seen, [0, 0]);
	});

	test('readWithProgress: a compressed body has no known total', async function (assert) {
		const seen: number[] = [];
		await readWithProgress(
			body([5, 5], {
				'content-length': '4',
				'content-encoding': 'gzip',
			}),
			(_, total) => seen.push(total),
		);
		assert.deepEqual(seen, [0, 0]);
	});

	test('readWithProgress rejects a failed response', async function (assert) {
		await assert.rejects(
			readWithProgress(new Response('', { status: 404 })),
		);
	});

	test('progressShare: null for unknown or exceeded totals', function (assert) {
		assert.strictEqual(progressShare(0, 0), null, 'no length');
		assert.strictEqual(
			progressShare(500, 400),
			null,
			'compressed length',
		);
		assert.strictEqual(progressShare(200, 400), 50);
		assert.strictEqual(progressShare(400, 400), 100);
	});

	test('nativeQR matches BarcodeDetector support', async function (assert) {
		const detector = (
			globalThis as {
				BarcodeDetector?: {
					getSupportedFormats(): Promise<
						string[]
					>;
				};
			}
		).BarcodeDetector;
		const expected = detector
			? (await detector.getSupportedFormats()).includes(
					'qr_code',
				)
			: false;
		assert.strictEqual(await nativeQR(), expected);
	});
});
