import { latin1 } from './shared';

/** A second file inside a file, from `offset` to `offset + length`, or the PDF attachment named `embedded`. */
export interface Part {
	mime: string;
	label: string;
	offset: number;
	length: number;
	/** set for an attachment; offset is its dictionary */
	embedded?: string;
}

/** ATA_MIME in errata/write/ata.ts, which identify should not load. */
export const ERRATA_MIME = 'application/x-errata-document';
const ERRATA_ATTACHMENT = 'document.ata';

type Bytes = Uint8Array;

const u32le = (b: Bytes, at: number) =>
	(b[at]! |
		(b[at + 1]! << 8) |
		(b[at + 2]! << 16) |
		(b[at + 3]! << 24)) >>>
	0;
const u32be = (b: Bytes, at: number) =>
	((b[at]! << 24) |
		(b[at + 1]! << 16) |
		(b[at + 2]! << 8) |
		b[at + 3]!) >>>
	0;

const has = (b: Bytes, at: number, pattern: number[]) =>
	pattern.every((byte, i) => b[at + i] === byte);

function find(b: Bytes, pattern: number[], from: number, to: number): number {
	for (let at = from; at < Math.min(to, b.length); at++)
		if (has(b, at, pattern)) return at;
	return -1;
}

// libmagic reads head only
export const SNIFF_BYTES = 1 << 20;

// yields position, receives bytes
type Scan = Generator<number, number, Bytes>;

interface Seen {
	view: Bytes;
	base: number;
}

// false past the end
function* cover(
	w: Seen,
	at: number,
	n: number,
): Generator<number, boolean, Bytes> {
	if (at >= w.base && at + n <= w.base + w.view.length) return true;
	w.view = yield at;
	w.base = at;
	return w.view.length >= n;
}

function scanBytes(b: Bytes, scan: Scan): number {
	let step = scan.next();
	while (!step.done) step = scan.next(b.subarray(step.value));
	return step.value;
}

const WINDOW = 4 << 20;

async function scanFile(file: File, scan: Scan): Promise<number> {
	let step = scan.next();
	while (!step.done)
		step = scan.next(
			new Uint8Array(
				await file
					.slice(step.value, step.value + WINDOW)
					.arrayBuffer(),
			),
		);
	return step.value;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IEND = [0x49, 0x45, 0x4e, 0x44];

function* pngScan(): Scan {
	const w: Seen = { view: new Uint8Array(), base: 0 };
	if (!(yield* cover(w, 0, 8)) || !has(w.view, 0, PNG)) return -1;
	for (let at = 8; yield* cover(w, at, 12);) {
		const end = at + 12 + u32be(w.view, at - w.base);
		if (has(w.view, at + 4 - w.base, IEND))
			return (yield* cover(w, end - 1, 1)) ? end : -1;
		at = end;
	}
	return -1;
}

const isRst = (marker: number) => marker >= 0xd0 && marker <= 0xd7;

function* jpegScan(): Scan {
	const w: Seen = { view: new Uint8Array(), base: 0 };
	const byte = (at: number) => w.view[at - w.base]!;
	if (!(yield* cover(w, 0, 2)) || byte(0) !== 0xff || byte(1) !== 0xd8)
		return -1;
	let at = 2;
	while (yield* cover(w, at, 2)) {
		if (byte(at) !== 0xff) {
			// libjpeg skips junk bytes
			const found = w.view.indexOf(0xff, at - w.base);
			at = w.base + (found < 0 ? w.view.length : found);
			continue;
		}
		const marker = byte(at + 1);
		if (marker === 0xd9) return at + 2;
		if (marker === 0xff) {
			at++;
			continue;
		}
		if (isRst(marker) || marker === 0x01) {
			at += 2;
			continue;
		}
		if (!(yield* cover(w, at, 4))) return -1;
		at += 2 + ((byte(at + 2) << 8) | byte(at + 3));
		if (marker !== 0xda) continue;
		// scan data ends at a marker
		for (;;) {
			const found = w.view.indexOf(0xff, at - w.base);
			if (found < 0) {
				at = Math.max(at, w.base + w.view.length);
				if (!(yield* cover(w, at, 1))) return -1;
				continue;
			}
			at = w.base + found;
			// generators cost per call
			if (
				found + 2 > w.view.length &&
				!(yield* cover(w, at, 2))
			)
				return -1;
			const next = byte(at + 1);
			if (next === 0xff) at++;
			else if (next === 0 || isRst(next)) at += 2;
			else break;
		}
	}
	return -1;
}

/** The byte after the PNG's IEND chunk, or -1 when the PNG has none. */
export const pngEnd = (b: Bytes) => scanBytes(b, pngScan());

/** The byte after the JPEG's EOI marker, or -1 when the JPEG has none (ITU T.81, annex B). */
export const jpegEnd = (b: Bytes) => scanBytes(b, jpegScan());

/** `pngEnd` and `jpegEnd` over a file, read a window at a time. */
export const pngFileEnd = (file: File) => scanFile(file, pngScan());
export const jpegFileEnd = (file: File) => scanFile(file, jpegScan());

const EOCD = [0x50, 0x4b, 5, 6];
const CENTRAL = [0x50, 0x4b, 1, 2];
const LOCAL = [0x50, 0x4b, 3, 4];
// eocd plus longest comment
const TAIL_BYTES = 22 + 0xffff;

type ReadAt = (at: number, length: number) => Promise<Bytes>;

/** A ZIP whose central directory ends the file: where its first entry starts and where its offsets count from. */
export async function zipAtEnd(
	tail: Bytes,
	tailAt: number,
	readAt: ReadAt,
): Promise<{ first: number; base: number } | null> {
	for (let i = tail.length - 22; i >= 0; i--) {
		if (!has(tail, i, EOCD)) continue;
		const size = u32le(tail, i + 12);
		const central = tailAt + i - size;
		// cat leaves offsets unshifted
		const base = central - u32le(tail, i + 16);
		if (base < 0) continue;
		const entry = await readAt(central, 46);
		if (!has(entry, 0, CENTRAL)) continue;
		const first = base + u32le(entry, 42);
		if (!has(await readAt(first, 4), 0, LOCAL)) continue;
		return { first, base };
	}
	return null;
}

const readerOf =
	(file: File): ReadAt =>
	async (at, length) =>
		new Uint8Array(await file.slice(at, at + length).arrayBuffer());

/** Where the offsets of the ZIP at the end of `file` count from. */
export async function zipBase(file: File): Promise<number> {
	const tailAt = Math.max(0, file.size - TAIL_BYTES);
	const read = readerOf(file);
	const zip = await zipAtEnd(
		await read(tailAt, TAIL_BYTES),
		tailAt,
		read,
	);
	return zip?.base ?? 0;
}

// streams never in objstm
const ERRATA_SUBTYPE = /\/Subtype\s*\/application#2Fx-errata-document/;
const NAME = new TextEncoder().encode('x-errata-document');
const CHUNK = 8 << 20;
// ponytail: larger files scan both ends only
const SCAN_LIMIT = 256 << 20;
const SCAN_ENDS = 32 << 20;

/** Where the dictionary of an embedded Errata document stream starts, or -1. */
export function errataSubtype(b: Bytes): number {
	for (
		let at = b.indexOf(NAME[0]!);
		at >= 0;
		at = b.indexOf(NAME[0]!, at + 1)
	) {
		if (!NAME.every((byte, i) => b[at + i] === byte)) continue;
		const from = Math.max(0, at - 40);
		const before = latin1(b.subarray(from, at + NAME.length));
		const match = ERRATA_SUBTYPE.exec(before);
		if (match) return from + match.index;
	}
	return -1;
}

async function errataIn(file: File, head: Bytes): Promise<number> {
	const found = errataSubtype(head);
	if (found >= 0 || file.size <= head.length) return found;
	const ranges: [number, number][] =
		file.size <= SCAN_LIMIT
			? [[0, file.size]]
			: [
					[0, SCAN_ENDS],
					[file.size - SCAN_ENDS, file.size],
				];
	for (const [start, end] of ranges)
		for (let at = start; at < end; at += CHUNK) {
			// overlap catches a split match
			const from = Math.max(start, at - 64);
			const bytes = new Uint8Array(
				await file
					.slice(from, Math.min(end, at + CHUNK))
					.arrayBuffer(),
			);
			const hit = errataSubtype(bytes);
			if (hit >= 0) return from + hit;
		}
	return -1;
}

const EOF = '%%EOF';

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
// readers search this far
const PDF_WINDOW = 1024;

/**
 * The files hidden in `file` after or inside the format its head is (`type`):
 * a ZIP at the end, a PDF header in the first KiB, data after a PNG IEND or JPEG EOI,
 * and the Errata document a hybrid PDF carries.
 * `sniff` names a part from its head, or returns null for data with no signature.
 */
export async function hiddenParts(
	file: File,
	head: Bytes,
	type: string,
	textual: boolean,
	sniff: (bytes: Bytes) => string | null,
	label: (mime: string) => string,
): Promise<Part[]> {
	const parts: Part[] = [];
	const add = (mime: string, offset: number) => {
		if (offset > 0 && !parts.some((p) => p.offset === offset))
			parts.push({
				mime,
				label: label(mime),
				offset,
				length: file.size - offset,
			});
	};
	const whole = file.size <= head.length;
	const read = readerOf(file);

	if (
		type === 'image/png' ||
		type === 'image/apng' ||
		type === 'image/jpeg'
	) {
		const jpeg = type === 'image/jpeg';
		const scan = jpeg ? jpegScan() : pngScan();
		const end = whole
			? scanBytes(head, scan)
			: await scanFile(file, scan);
		const mime =
			end > 0 &&
			end < file.size &&
			sniff(await read(end, SNIFF_BYTES));
		// gain maps append jpegs
		if (mime && !(jpeg && mime === type)) add(mime, end);
	}

	const tailAt = Math.max(0, file.size - TAIL_BYTES);
	const tail = whole
		? head.subarray(tailAt)
		: await read(tailAt, TAIL_BYTES);
	const zip = await zipAtEnd(tail, tailAt, read);
	const errata =
		type === 'application/pdf' ? await errataIn(file, head) : -1;
	if (errata >= 0)
		parts.push({
			mime: ERRATA_MIME,
			label: label(ERRATA_MIME),
			offset: errata,
			length: 0,
			embedded: ERRATA_ATTACHMENT,
		});
	// inner zip is attachment
	const eof = latin1(tail).lastIndexOf(EOF);
	const inside =
		errata >= 0 && !!zip && eof >= 0 && zip.first < tailAt + eof;
	if (zip && !inside) add('application/zip', zip.first);

	if (type !== 'application/pdf' && !textual) {
		const at = find(head, PDF, 1, PDF_WINDOW);
		if (at > 0) add('application/pdf', at);
	}
	return parts.sort((a, b) => a.offset - b.offset);
}
