import { module, test } from 'qunit';
import { qrMatrix } from 'delphitools-v2/components/tools/qr-genny/qr';
import { encodeSettingsQR } from 'delphitools-v2/lib/settings-qr';
import {
	decodeSettingsFromImage,
	loadDecoder,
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
