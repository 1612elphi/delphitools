import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';

const wasm = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm');
await prepareZXingModule({
	overrides: { wasmBinary: readFileSync(wasm).buffer },
	fireImmediately: true,
});

/** The text in the PNG captureObjectUrl caught, read by zxing; null when it reads none. */
export async function readExport(page) {
	const bytes = await page.evaluate(async () => {
		const blob = window.__result;
		return blob && [...new Uint8Array(await blob.arrayBuffer())];
	});
	if (!bytes) return null;
	const [code] = await readBarcodes(new Uint8Array(bytes), { tryHarder: true });
	return code?.text ?? null;
}
