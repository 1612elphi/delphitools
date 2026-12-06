function table(view: DataView, wanted: string): number | undefined {
	const count = view.getUint16(4);
	for (let i = 0; i < count; i++) {
		const at = 12 + i * 16;
		let name = '';
		for (let c = 0; c < 4; c++)
			name += String.fromCharCode(view.getUint8(at + c));
		if (name === wanted) return view.getUint32(at + 8);
	}
	return undefined;
}

/** Code point to glyph id from the sfnt's Unicode cmap, format 12 over format 4; unmapped code points are left out. */
export function glyphMap(sfnt: ArrayBuffer): Map<number, number> {
	const view = new DataView(sfnt);
	const map = new Map<number, number>();
	const cmap = table(view, 'cmap');
	if (cmap === undefined) return map;
	let best: { offset: number; format: number } | undefined;
	for (let i = 0; i < view.getUint16(cmap + 2); i++) {
		const at = cmap + 4 + i * 8;
		const platform = view.getUint16(at);
		const encoding = view.getUint16(at + 2);
		const offset = cmap + view.getUint32(at + 4);
		const format = view.getUint16(offset);
		const unicode =
			platform === 0 ||
			(platform === 3 && (encoding === 1 || encoding === 10));
		if (!unicode || (format !== 4 && format !== 12)) continue;
		if (!best || format > best.format) best = { offset, format };
	}
	if (!best) return map;
	const { offset } = best;
	if (best.format === 12) {
		for (let i = 0; i < view.getUint32(offset + 12); i++) {
			const at = offset + 16 + i * 12;
			const first = view.getUint32(at);
			const last = Math.min(view.getUint32(at + 4), 0x10ffff);
			const glyph = view.getUint32(at + 8);
			for (let code = first; code <= last; code++)
				map.set(code, glyph + code - first);
		}
		return map;
	}
	const segments = view.getUint16(offset + 6) / 2;
	const ends = offset + 14;
	const starts = ends + segments * 2 + 2;
	const deltas = starts + segments * 2;
	const rangeOffsets = deltas + segments * 2;
	for (let i = 0; i < segments; i++) {
		const end = view.getUint16(ends + i * 2);
		const start = view.getUint16(starts + i * 2);
		const delta = view.getUint16(deltas + i * 2);
		const at = rangeOffsets + i * 2;
		const rangeOffset = view.getUint16(at);
		if (start === 0xffff) continue;
		for (let code = start; code <= end; code++) {
			let glyph: number;
			if (rangeOffset === 0) glyph = (code + delta) & 0xffff;
			else {
				const index = view.getUint16(
					at + rangeOffset + (code - start) * 2,
				);
				glyph = index ? (index + delta) & 0xffff : 0;
			}
			if (glyph) map.set(code, glyph);
		}
	}
	return map;
}

/** fvar axis tag to [min, max]. */
function axes(view: DataView): Map<string, [number, number]> {
	const found = new Map<string, [number, number]>();
	const fvar = table(view, 'fvar');
	if (fvar === undefined) return found;
	const first = fvar + view.getUint16(fvar + 4);
	const size = view.getUint16(fvar + 10);
	for (let i = 0; i < view.getUint16(fvar + 8); i++) {
		const at = first + i * size;
		let tag = '';
		for (let c = 0; c < 4; c++)
			tag += String.fromCharCode(view.getUint8(at + c));
		found.set(tag, [
			view.getInt32(at + 4) / 65536,
			view.getInt32(at + 12) / 65536,
		]);
	}
	return found;
}

/** The @font-face descriptors: OS/2 usWeightClass, or the wght axis range of a variable font; the wdth axis as a stretch range; the italic bit of fsSelection. */
export function faceStyle(sfnt: ArrayBuffer): {
	weight: string;
	stretch?: string;
	italic: boolean;
} {
	const view = new DataView(sfnt);
	const os2 = table(view, 'OS/2');
	const found = axes(view);
	const wght = found.get('wght');
	const wdth = found.get('wdth');
	return {
		weight: wght
			? `${wght[0]} ${wght[1]}`
			: String(
					(os2 !== undefined &&
						view.getUint16(os2 + 4)) ||
						400,
				),
		stretch: wdth ? `${wdth[0]}% ${wdth[1]}%` : undefined,
		italic:
			os2 !== undefined &&
			(view.getUint16(os2 + 62) & 1) === 1,
	};
}
