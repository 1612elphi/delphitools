// usage: bun scripts/verify/proofs/media-image.mjs
import { encodeGif } from '../../../app/lib/gif.ts';
import { MB, formatMB } from '../../../app/components/tools/video-compressor/plan.ts';
import {
	clampSpan,
	minimumSpan,
	roundMs,
} from '../../../app/components/tools/media/trim-span.ts';
import {
	composite,
	separateRange,
	separationTable,
} from '../../../app/components/tools/riso-separator/separate.ts';

let failures = 0;

function claim(name, run) {
	const started = performance.now();
	try {
		const count = run();
		console.log(
			`ok ${name} [${count}] ${Math.round(performance.now() - started)} ms`,
		);
	} catch (error) {
		failures++;
		console.log(`FAIL ${name}: ${error.message}`);
	}
}

function check(condition, ...detail) {
	if (!condition) throw new Error(detail.map((v) => JSON.stringify(v)).join(' '));
}

function decodeGif(bytes) {
	let i = 13;
	const flags = bytes[10];
	const global = flags & 0x80 ? bytes.subarray(i, (i += 3 * (2 << (flags & 7)))) : null;
	const frames = [];
	let transparent = null;
	const chain = () => {
		const parts = [];
		for (;;) {
			check(i < bytes.length, 'sub-blocks run past the file');
			const size = bytes[i++];
			if (!size) break;
			check(i + size <= bytes.length, 'sub-block longer than the file');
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
			if (label === 0xf9) transparent = body[0] & 1 ? body[3] : null;
			continue;
		}
		check(block === 0x2c, 'unknown block', block, 'at', i - 1);
		const width = bytes[i + 4] | (bytes[i + 5] << 8);
		const height = bytes[i + 6] | (bytes[i + 7] << 8);
		const local = bytes[i + 8];
		i += 9;
		const palette = local & 0x80 ? bytes.subarray(i, (i += 3 * (2 << (local & 7)))) : global;
		const minCodeSize = bytes[i++];
		const indices = lzwDecode(chain(), minCodeSize, width * height);
		frames.push({ width, height, palette, indices, transparent });
		transparent = null;
	}
	check(i === bytes.length, 'bytes after the trailer');
	return frames;
}

function lzwDecode(data, minCodeSize, pixels) {
	const clear = 1 << minCodeSize;
	const end = clear + 1;
	const prefix = new Int32Array(4096).fill(-1);
	const suffix = new Uint8Array(4096);
	for (let c = 0; c < clear; c++) suffix[c] = c;
	const expand = (code) => {
		const s = [];
		for (let c = code; c >= 0; c = prefix[c]) s.push(suffix[c]);
		return s.reverse();
	};
	let size = minCodeSize + 1;
	let avail = end + 1;
	let previous = -1;
	let at = 0;
	const out = [];
	for (;;) {
		check(at + size <= data.length * 8, 'code runs past the data at bit', at, 'width', size);
		let code = 0;
		for (let k = 0; k < size; k++, at++) code |= ((data[at >> 3] >> (at & 7)) & 1) << k;
		if (code === clear) {
			size = minCodeSize + 1;
			avail = end + 1;
			previous = -1;
			continue;
		}
		if (code === end) break;
		check(code <= avail && (previous >= 0 || code < clear), 'bad code', code);
		const s = code < avail ? expand(code) : [...expand(previous), expand(previous)[0]];
		if (previous >= 0 && avail < 4096) {
			prefix[avail] = previous;
			suffix[avail] = s[0];
			avail++;
			if (avail === 1 << size && size < 12) size++;
		}
		out.push(...s);
		previous = code;
	}
	check(data.length * 8 - at < 8, 'whole bytes after the end code');
	for (; at < data.length * 8; at++) check(!((data[at >> 3] >> (at & 7)) & 1), 'padding not zero');
	check(out.length === pixels, 'pixel count', out.length, pixels);
	return out;
}

claim('gif: every black and white row of 1..18 px decodes back to itself under a strict decoder', () => {
	let count = 0;
	for (let length = 1; length <= 18; length++)
		for (let mask = 0; mask < 1 << length; mask++) {
			const rgba = new Uint8ClampedArray(length * 4);
			for (let p = 0; p < length; p++) {
				const v = (mask >> p) & 1 ? 255 : 0;
				rgba.set([v, v, v, 255], p * 4);
			}
			let frame;
			try {
				[frame] = decodeGif(encodeGif(rgba, length, 1, 256, 'rgb565'));
			} catch (error) {
				throw new Error(`length ${length} mask ${mask.toString(2)}: ${error.message}`);
			}
			for (let p = 0; p < length; p++)
				check(frame.palette[frame.indices[p] * 3] === (rgba[p * 4] & 0xf8), 'pixel', p, 'length', length, 'mask', mask);
			count++;
		}
	return `${count} images`;
});

claim('formatMB: every byte count 0..12e6 shows floor(bytes / unit) units, 0.01 MB under 10 MB, 0.1 MB above', () => {
	for (let bytes = 0; bytes <= 12_000_000; bytes++) {
		const text = formatMB(bytes);
		const places = bytes < 10 * MB ? 2 : 1;
		const unit = MB / 10 ** places;
		const shown = Number(text.slice(0, -3).replace('.', ''));
		check(shown * unit <= bytes && bytes < (shown + 1) * unit, bytes, text);
	}
	return '12000001 byte counts';
});

claim('trim span: 0 <= from <= to <= roundMs(duration), to - from >= min(0.01, duration) less 1 ms rounding, on a 0.1 ms duration grid', () => {
	let count = 0;
	for (let d = 0; d <= 300; d++) {
		const duration = d / 10000;
		for (let s = -20; s <= 320; s += 10)
			for (let e = -20; e <= 320; e += 10)
				for (const moved of [undefined, 'start', 'end']) {
					const [from, to] = clampSpan(s / 10000, e / 10000, duration, moved);
					const ok =
						from >= 0 &&
						from <= to &&
						to <= roundMs(duration) &&
						to - from >= Math.min(minimumSpan, duration) - 0.001 - 1e-12;
					check(ok, { start: s / 10000, end: e / 10000, duration, moved, from, to });
					count++;
				}
	}
	return `${count} cases`;
});

claim('riso: ideal cyan, magenta and yellow on white recombine every 24-bit colour within 6 levels per channel', () => {
	const white = [1, 1, 1];
	const inks = [
		[0, 1, 1],
		[1, 0, 1],
		[1, 1, 0],
	];
	const table = separationTable(white, inks);
	const n = 1 << 24;
	const rgba = new Uint8ClampedArray(n * 4);
	for (let p = 0; p < n; p++) rgba.set([p >> 16, (p >> 8) & 255, p & 255, 255], p * 4);
	const planes = inks.map(() => new Uint8Array(n));
	separateRange(rgba, table, white, planes, 0, n);
	const out = composite(planes, 4096, 4096, white, inks);
	let worst = 0;
	for (let i = 0; i < n * 4; i++)
		if ((i & 3) !== 3) worst = Math.max(worst, Math.abs(out[i] - rgba[i]));
	check(worst <= 6, 'worst', worst);
	return `${n} colours, worst ${worst}`;
});

console.log(failures ? `FAILURES (${failures})` : 'ALL PASS');
process.exit(failures ? 1 : 0);
