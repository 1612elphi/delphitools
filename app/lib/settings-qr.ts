import {
	qrMatrix,
	versionOf,
	type ErrorLevel,
} from 'delphitools-v2/components/tools/qr-genny/qr';

// upper case: the whole payload stays in QR alphanumeric mode
const PREFIX = 'DTS1:';
const LEVEL: ErrorLevel = 'L';

async function pipe(
	bytes: Uint8Array,
	stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
	const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
	return new Uint8Array(await new Response(out).arrayBuffer());
}

// RFC 9285 base45: qr alphanumeric mode, 5.5 bits a char
const B45 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

function toBase45(bytes: Uint8Array): string {
	let out = '';
	for (let i = 0; i < bytes.length; i += 2) {
		let n =
			i + 1 < bytes.length
				? bytes[i]! * 256 + bytes[i + 1]!
				: bytes[i]!;
		const digits = i + 1 < bytes.length ? 3 : 2;
		for (let d = 0; d < digits; d++) {
			out += B45[n % 45];
			n = Math.floor(n / 45);
		}
	}
	return out;
}

/** throws on a character outside the alphabet or a value over 16 bits */
function fromBase45(text: string): Uint8Array {
	const out: number[] = [];
	for (let i = 0; i < text.length; i += 3) {
		const chunk = text.slice(i, i + 3);
		let n = 0;
		for (let d = chunk.length - 1; d >= 0; d--) {
			const v = B45.indexOf(chunk[d]!);
			if (v < 0) throw new Error('base45');
			n = n * 45 + v;
		}
		if (chunk.length === 3) {
			if (n > 0xffff) throw new Error('base45');
			out.push(n >> 8, n & 0xff);
		} else {
			if (chunk.length !== 2 || n > 0xff)
				throw new Error('base45');
			out.push(n);
		}
	}
	return Uint8Array.from(out);
}

/** exportJSON() text, minified and deflated, as `DTS1:<base45>` */
export async function settingsPayload(json: string): Promise<string> {
	const minified = JSON.stringify(JSON.parse(json));
	const packed = await pipe(
		new TextEncoder().encode(minified),
		new CompressionStream('deflate-raw'),
	);
	return PREFIX + toBase45(packed);
}

export interface SettingsQR {
	payload: string;
	/** undefined when the payload is over QR version 40 */
	matrix: boolean[][] | undefined;
	version: number | undefined;
}

export async function encodeSettingsQR(json: string): Promise<SettingsQR> {
	const payload = await settingsPayload(json);
	const matrix = qrMatrix(payload, LEVEL);
	return {
		payload,
		matrix,
		version: matrix && versionOf(matrix.length),
	};
}

/** export JSON for settings.importJSON from a scanned payload; null when it does not unpack */
export async function decodeSettingsQR(text: string): Promise<string | null> {
	const scanned = text.trim();
	if (!scanned.startsWith(PREFIX)) return null;
	try {
		const bytes = await pipe(
			fromBase45(scanned.slice(PREFIX.length)),
			new DecompressionStream('deflate-raw'),
		);
		return new TextDecoder().decode(bytes);
	} catch {
		return null;
	}
}
