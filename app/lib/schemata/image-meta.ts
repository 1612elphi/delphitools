import {
	jpegSegments,
	pngChunks,
	riffChunks,
	TIFF_TYPE_SIZE,
} from 'delphitools-v2/lib/metadata';
import { latin1, perFile } from './shared';

// caps zlib bombs
const INFLATE_LIMIT = 8 << 20;
// caps one xmp or icc
const PAYLOAD_LIMIT = 4 << 20;
// caps kept head bytes
const HEAD_LIMIT = 16 << 20;

/** zlib data inflated, rejecting output over `limit` bytes. */
export async function inflate(
	bytes: Uint8Array<ArrayBuffer>,
	limit = INFLATE_LIMIT,
): Promise<Uint8Array<ArrayBuffer>> {
	const reader = new Blob([bytes])
		.stream()
		.pipeThrough(new DecompressionStream('deflate'))
		.getReader();
	const parts: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > limit) {
			await reader.cancel();
			throw new Error('too large');
		}
		parts.push(value);
	}
	return new Uint8Array(await new Blob(parts).arrayBuffer());
}

const ascii = (bytes: Uint8Array) => String.fromCharCode(...bytes);
const startsWith = (bytes: Uint8Array, text: string) =>
	ascii(bytes.subarray(0, text.length)) === text;
const viewOf = (bytes: Uint8Array) =>
	new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const CHUNK_TYPE = /^[A-Za-z]{4}$/;
const WINDOW = 1 << 20;

// skipped bytes never read
async function gather(
	file: Blob,
	start: number,
	head: number,
	step: (bytes: Uint8Array) => { size: number; keep: boolean } | null,
): Promise<Uint8Array<ArrayBuffer>> {
	const parts: BlobPart[] = [await file.slice(0, start).arrayBuffer()];
	let kept = 0;
	let base = 0;
	let window = new Uint8Array(0);
	const bytes = async (at: number, size: number) => {
		if (at < base || at + size > base + window.length) {
			base = at;
			window = new Uint8Array(
				await file
					.slice(at, at + Math.max(size, WINDOW))
					.arrayBuffer(),
			);
		}
		return window.subarray(at - base, at - base + size);
	};
	for (let at = start; at + head <= file.size;) {
		const part = step(await bytes(at, head));
		if (!part || at + part.size > file.size) break;
		if (part.keep && part.size <= PAYLOAD_LIMIT) {
			kept += part.size;
			if (kept > HEAD_LIMIT) break;
			parts.push((await bytes(at, part.size)).slice());
		}
		at += part.size;
	}
	return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** A PNG up to IEND without IDAT; data appended after the image is never read. */
export const pngHead = perFile((file: Blob) =>
	gather(file, 8, 8, (bytes) => {
		const type = ascii(bytes.subarray(4, 8));
		if (!CHUNK_TYPE.test(type)) return null;
		return {
			size: 12 + viewOf(bytes).getUint32(0),
			keep: type !== 'IDAT',
		};
	}),
);

const utf8 = new TextDecoder();

// png spec 11.3.3
async function textChunk(
	type: string,
	body: Uint8Array<ArrayBuffer>,
	limit = INFLATE_LIMIT,
) {
	const nul = body.indexOf(0);
	if (nul < 0) return null;
	const keyword = latin1(body.subarray(0, nul));
	if (type === 'tEXt') return { keyword, text: body.slice(nul + 1) };
	if (type === 'zTXt')
		return {
			keyword,
			text: await inflate(body.slice(nul + 2), limit),
		};
	if (type !== 'iTXt') return null;
	// flags, language, translated keyword
	const tag = body.indexOf(0, nul + 3);
	const rest = body.slice(body.indexOf(0, tag + 1) + 1);
	return {
		keyword,
		text: body[nul + 1] === 1 ? await inflate(rest, limit) : rest,
	};
}

const chunkBodies = (data: Uint8Array<ArrayBuffer>) =>
	pngChunks(data).map(({ type, dataStart, dataLength }) => ({
		type,
		body: data.subarray(dataStart, dataStart + dataLength),
	}));

/** The tEXt, zTXt and iTXt chunks as `keyword: text` blocks; iTXt is UTF-8, the others Latin-1. */
export async function pngText(data: Uint8Array<ArrayBuffer>): Promise<string> {
	const out: string[] = [];
	let left = INFLATE_LIMIT;
	for (const { type, body } of chunkBodies(data)) {
		if (left <= 0) break;
		try {
			const found = await textChunk(type, body, left);
			if (!found) continue;
			left -= found.text.length;
			out.push(
				`${found.keyword}: ${type === 'iTXt' ? utf8.decode(found.text) : latin1(found.text)}\n`,
			);
		} catch (error) {
			// text budget spent
			if ((error as Error).message === 'too large') break;
			// a bad chunk is skipped
		}
	}
	return out.join('\n');
}

export interface Embedded {
	xmp?: Uint8Array<ArrayBuffer>;
	icc?: Uint8Array<ArrayBuffer>;
}

const XMP_JPEG = 'http://ns.adobe.com/xap/1.0/\0';
const ICC_JPEG = 'ICC_PROFILE\0';

async function jpeg(file: Blob): Promise<Embedded> {
	const data = await gather(file, 2, 4, (bytes) =>
		// metadata precedes scan data
		bytes[0] !== 0xff || bytes[1] === 0xda || bytes[1] === 0xd9
			? null
			: {
					size:
						2 +
						((bytes[2]! << 8) | bytes[3]!),
					keep:
						bytes[1] === 0xe1 ||
						bytes[1] === 0xe2,
				},
	);
	const out: Embedded = {};
	const icc: Uint8Array<ArrayBuffer>[] = [];
	for (const { marker, payloadStart, end } of jpegSegments(data)) {
		if (payloadStart < 0) continue;
		const body = data.subarray(payloadStart, end);
		if (marker === 0xe1 && !out.xmp && startsWith(body, XMP_JPEG))
			out.xmp = body.slice(XMP_JPEG.length);
		// sequence number from 1
		if (marker === 0xe2 && startsWith(body, ICC_JPEG))
			icc[body[ICC_JPEG.length]! - 1] = body.subarray(
				ICC_JPEG.length + 2,
			);
	}
	// holes read as undefined
	const parts = Array.from(icc);
	if (parts.length && parts.every(Boolean))
		out.icc = new Uint8Array(await new Blob(parts).arrayBuffer());
	return out;
}

async function png(file: Blob): Promise<Embedded> {
	const out: Embedded = {};
	for (const { type, body } of chunkBodies(await pngHead(file))) {
		try {
			if (type === 'iCCP' && !out.icc)
				out.icc = await inflate(
					body.slice(body.indexOf(0) + 2),
				);
			if (type === 'iTXt') {
				const found = await textChunk(type, body);
				if (found?.keyword === 'XML:com.adobe.xmp')
					out.xmp = found.text;
			}
		} catch {
			// a bad chunk is skipped
		}
	}
	return out;
}

async function webp(file: Blob): Promise<Embedded> {
	const data = await gather(file, 12, 8, (bytes) => {
		const type = ascii(bytes.subarray(0, 4));
		const length = viewOf(bytes).getUint32(4, true);
		return {
			size: 8 + length + (length & 1),
			keep: type === 'ICCP' || type === 'XMP ',
		};
	});
	const out: Embedded = {};
	for (const { fourcc, dataStart, dataLength } of riffChunks(data)) {
		const body = data.slice(dataStart, dataStart + dataLength);
		if (fourcc === 'ICCP') out.icc = body;
		if (fourcc === 'XMP ') out.xmp = body;
	}
	return out;
}

// ifd0 only
async function tiff(file: Blob): Promise<Embedded> {
	const read = async (at: number, size: number) =>
		new Uint8Array(await file.slice(at, at + size).arrayBuffer());
	const head = await read(0, 8);
	const le = head[0] === 0x49;
	const ifd = viewOf(head).getUint32(4, le);
	const count = viewOf(await read(ifd, 2)).getUint16(0, le);
	const entries = await read(ifd + 2, count * 12);
	const view = viewOf(entries);
	const out: Embedded = {};
	for (let at = 0; at + 12 <= entries.length; at += 12) {
		const tag = view.getUint16(at, le);
		if (tag !== 700 && tag !== 34675) continue;
		const size =
			(TIFF_TYPE_SIZE[view.getUint16(at + 2, le)] ?? 1) *
			view.getUint32(at + 4, le);
		if (size > PAYLOAD_LIMIT) continue;
		const body =
			size > 4
				? await read(view.getUint32(at + 8, le), size)
				: entries.slice(at + 8, at + 8 + size);
		if (tag === 700) out.xmp = body;
		else out.icc = body;
	}
	return out;
}

const READERS: Record<string, (file: Blob) => Promise<Embedded>> = {
	'image/jpeg': jpeg,
	'image/png': png,
	'image/apng': png,
	'image/webp': webp,
	'image/tiff': tiff,
};

/** The XMP packet and ICC profile embedded in a JPEG, PNG, WebP or TIFF; a file of another type is not read. */
export async function embedded(file: Blob, mime: string): Promise<Embedded> {
	try {
		return (await READERS[mime]?.(file)) ?? {};
	} catch {
		// malformed: nothing embedded
		return {};
	}
}
