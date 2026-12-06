// Static Open Sans Condensed instances for the share cards: satori reads
// neither woff2 nor variable axes. Usage: node scripts/gen-og-fonts.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { woff2 } from 'fonteditor-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEIGHTS = [400, 700];
// hb_subset_sets_t
const GLYPH_INDEX = 0;
const UNICODE = 1;
const NAME_ID = 4;
const NAME_LANG_ID = 5;
const LAYOUT_FEATURE_TAG = 6;
const WGHT = 0x77676874;

await woff2.init();
const variable = woff2.decode(
	readFileSync(join(root, 'public/fonts/OpenSansCondensedV.woff2')),
);

const { instance } = await WebAssembly.instantiate(
	readFileSync(
		join(root, 'node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm'),
	),
);
const hb = instance.exports;
hb._initialize?.();

const at = hb.malloc(variable.byteLength);
new Uint8Array(hb.memory.buffer).set(variable, at);
const blob = hb.hb_blob_create(at, variable.byteLength, 1, 0, 0);
const face = hb.hb_face_create(blob, 0);

for (const weight of WEIGHTS) {
	const input = hb.hb_subset_input_create_or_fail();
	for (const which of [
		GLYPH_INDEX,
		UNICODE,
		NAME_ID,
		NAME_LANG_ID,
		LAYOUT_FEATURE_TAG,
	]) {
		const set = hb.hb_subset_input_set(input, which);
		hb.hb_set_clear(set);
		hb.hb_set_invert(set);
	}
	hb.hb_subset_input_pin_all_axes_to_default(input, face);
	hb.hb_subset_input_pin_axis_location(input, face, WGHT, weight);
	const result = hb.hb_subset_or_fail(face, input);
	if (!result) throw new Error(`instancing ${weight} failed`);
	const out = hb.hb_face_reference_blob(result);
	const bytes = new Uint8Array(
		hb.memory.buffer,
		hb.hb_blob_get_data(out, 0),
		hb.hb_blob_get_length(out),
	).slice();
	const file = join(root, `assets/og/open-sans-condensed-${weight}.ttf`);
	writeFileSync(file, bytes);
	console.log(`wrote ${file} (${bytes.byteLength} bytes)`);
	hb.hb_blob_destroy(out);
	hb.hb_face_destroy(result);
	hb.hb_subset_input_destroy(input);
}
