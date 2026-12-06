/** The C exports of harfbuzzjs' standalone `harfbuzz-subset.wasm`. */
interface HbSubset {
	memory: WebAssembly.Memory;
	_initialize: () => void;
	malloc: (size: number) => number;
	free: (at: number) => void;
	hb_blob_create: (
		at: number,
		length: number,
		mode: number,
		user: number,
		destroy: number,
	) => number;
	hb_blob_destroy: (blob: number) => void;
	hb_blob_get_data: (blob: number, length: number) => number;
	hb_blob_get_length: (blob: number) => number;
	hb_face_create: (blob: number, index: number) => number;
	hb_face_destroy: (face: number) => void;
	hb_face_reference_blob: (face: number) => number;
	hb_set_add: (set: number, value: number) => void;
	hb_set_clear: (set: number) => void;
	hb_set_invert: (set: number) => void;
	hb_subset_input_create_or_fail: () => number;
	hb_subset_input_destroy: (input: number) => void;
	hb_subset_input_unicode_set: (input: number) => number;
	hb_subset_input_set: (input: number, which: number) => number;
	hb_subset_or_fail: (face: number, input: number) => number;
}

const MEMORY_MODE_READONLY = 1;
// hb_subset_sets_t
const NAME_ID = 4;
const NAME_LANG_ID = 5;
const LAYOUT_FEATURE_TAG = 6;

/** Table tag to byte length, from an sfnt's directory. */
export function tableLengths(sfnt: Uint8Array): Map<string, number> {
	const view = new DataView(
		sfnt.buffer,
		sfnt.byteOffset,
		sfnt.byteLength,
	);
	const lengths = new Map<string, number>();
	for (let i = 0; i < view.getUint16(4); i++) {
		const at = 12 + i * 16;
		lengths.set(
			String.fromCharCode(...sfnt.subarray(at, at + 4)),
			view.getUint32(at + 12),
		);
	}
	return lengths;
}

function run(hb: HbSubset, font: Uint8Array, codes: number[]) {
	const at = hb.malloc(font.byteLength);
	if (!at) throw new Error('font too large');
	new Uint8Array(hb.memory.buffer).set(font, at);
	const blob = hb.hb_blob_create(
		at,
		font.byteLength,
		MEMORY_MODE_READONLY,
		0,
		0,
	);
	const face = hb.hb_face_create(blob, 0);
	hb.hb_blob_destroy(blob);
	const input = hb.hb_subset_input_create_or_fail();
	if (!input) throw new Error('subset failed');
	const unicodes = hb.hb_subset_input_unicode_set(input);
	for (const code of codes) hb.hb_set_add(unicodes, code);
	for (const which of [NAME_ID, NAME_LANG_ID, LAYOUT_FEATURE_TAG]) {
		const set = hb.hb_subset_input_set(input, which);
		hb.hb_set_clear(set);
		hb.hb_set_invert(set);
	}
	const subset = hb.hb_subset_or_fail(face, input);
	if (!subset) throw new Error('subset failed');
	const out = hb.hb_face_reference_blob(subset);
	return new Uint8Array(
		hb.memory.buffer,
		hb.hb_blob_get_data(out, 0),
		hb.hb_blob_get_length(out),
	).slice();
}

/**
 * The font cut to `codes` and whatever its layout reaches from them, keeping
 * every OpenType feature, name and variation axis; HarfBuzz's default drop list
 * still removes what it cannot subset (legacy kern, AAT morx/kerx, DSIG, LTSH).
 * A fresh instance per call: the build's heap is a fixed 65 MB and never grows.
 */
export function subsetFont(
	module: WebAssembly.Module,
	font: Uint8Array,
	codes: number[],
): Uint8Array<ArrayBuffer> {
	const hb = new WebAssembly.Instance(module)
		.exports as unknown as HbSubset;
	hb._initialize();
	const out = run(hb, font, codes);
	// out of heap, hb writes empty tables instead of failing
	const before = tableLengths(font);
	for (const [tag, length] of tableLengths(out))
		if (!length && before.get(tag))
			throw new Error('font too large');
	return out;
}
