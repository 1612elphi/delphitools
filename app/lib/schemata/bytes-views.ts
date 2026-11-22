/** Shannon entropy in bits per byte, 0 to 8. */
export function entropy(counts: Uint32Array, total: number): number {
	let bits = 0;
	for (const count of counts) {
		if (!count) continue;
		const p = count / total;
		bits -= p * Math.log2(p);
	}
	return bits;
}

/** Entropy of each `block` bytes of `bytes`; the last block may be short. */
export function blockEntropies(bytes: Uint8Array, block: number): Float32Array {
	const out = new Float32Array(Math.ceil(bytes.length / block));
	const counts = new Uint32Array(256);
	for (let b = 0; b < out.length; b++) {
		counts.fill(0);
		const part = bytes.subarray(b * block, (b + 1) * block);
		for (const byte of part) counts[byte]!++;
		out[b] = entropy(counts, part.length);
	}
	return out;
}

/** The smallest power of two of at least `min` that splits `size` bytes into at most `most` blocks. */
export function blockSize(size: number, min: number, most: number): number {
	let block = min;
	while (Math.ceil(size / block) > most) block *= 2;
	return block;
}
