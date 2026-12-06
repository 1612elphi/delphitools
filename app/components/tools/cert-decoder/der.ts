/** One DER element: its identifier byte, its contents and the whole encoding. */
export interface Tlv {
	tag: number;
	body: Uint8Array;
	whole: Uint8Array;
}

export const SEQUENCE = 0x30;
export const OID = 0x06;
export const BOOLEAN = 0x01;
export const INTEGER = 0x02;
export const BIT_STRING = 0x03;
export const OCTET_STRING = 0x04;

/** The element starting at `at`; strict DER lengths, single-byte tags. */
export function readTlv(bytes: Uint8Array, at = 0): Tlv {
	if (at + 2 > bytes.length) throw new Error('Truncated DER');
	const tag = bytes[at]!;
	if ((tag & 0x1f) === 0x1f) throw new Error('Unsupported tag');
	let length = bytes[at + 1]!;
	let start = at + 2;
	if (length & 0x80) {
		const count = length & 0x7f;
		if (count === 0 || count > 4) throw new Error('Bad DER length');
		if (start + count > bytes.length)
			throw new Error('Truncated DER');
		length = 0;
		for (let i = 0; i < count; i++)
			length = length * 256 + bytes[start + i]!;
		start += count;
	}
	const end = start + length;
	if (end > bytes.length) throw new Error('Truncated DER');
	return {
		tag,
		body: bytes.subarray(start, end),
		whole: bytes.subarray(at, end),
	};
}

export function children(tlv: Tlv): Tlv[] {
	const out: Tlv[] = [];
	for (let at = 0; at < tlv.body.length;) {
		const child = readTlv(tlv.body, at);
		out.push(child);
		at += child.whole.length;
	}
	return out;
}

/** The single element a body wraps: an OCTET STRING's value, an explicit tag's content. */
export const inner = (tlv: Tlv) => readTlv(tlv.body);

export function oid(body: Uint8Array): string {
	if (!body.length) throw new Error('Bad OID');
	const parts: number[] = [];
	let value = 0;
	for (const byte of body) {
		value = value * 128 + (byte & 0x7f);
		if (byte & 0x80) continue;
		if (!parts.length) {
			const first = Math.min(2, Math.floor(value / 40));
			parts.push(first, value - first * 40);
		} else parts.push(value);
		value = 0;
	}
	return parts.join('.');
}

export const hex = (bytes: Uint8Array, separator = ':') =>
	Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
		.join(separator)
		.toUpperCase();

/** An INTEGER's magnitude bytes, without the sign pad. */
export const unsigned = (body: Uint8Array) =>
	body.length > 1 && body[0] === 0 ? body.subarray(1) : body;

export function bitLength(body: Uint8Array): number {
	const bytes = unsigned(body);
	const top = bytes[0] ?? 0;
	return top ? (bytes.length - 1) * 8 + (32 - Math.clz32(top)) : 0;
}

/** UTCTime (0x17) or GeneralizedTime (0x18), both UTC as DER requires. */
export function time(tlv: Tlv): Date {
	const text = String.fromCharCode(...tlv.body);
	const match =
		tlv.tag === 0x17
			? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(
					text,
				)
			: /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.\d+)?Z$/.exec(
					text,
				);
	if (!match) throw new Error('Bad time');
	const [y = 0, mo = 1, d, h, mi, s] = match.slice(1).map(Number);
	const year = tlv.tag === 0x17 ? (y >= 50 ? 1900 + y : 2000 + y) : y;
	return new Date(Date.UTC(year, mo - 1, d, h, mi, s));
}

const decoders: Record<number, string> = {
	0x0c: 'utf-8',
	0x1e: 'utf-16be',
};

/** Any of the directory string types as text. */
export function text(tlv: Tlv): string {
	if (tlv.tag === 0x1c) {
		const view = new DataView(
			tlv.body.buffer,
			tlv.body.byteOffset,
			tlv.body.byteLength,
		);
		let out = '';
		for (let i = 0; i + 4 <= tlv.body.length; i += 4)
			out += String.fromCodePoint(view.getUint32(i));
		return out;
	}
	const encoding = decoders[tlv.tag];
	return encoding
		? new TextDecoder(encoding).decode(tlv.body)
		: String.fromCharCode(...tlv.body);
}

export function fromBase64(text: string): Uint8Array {
	const clean = text.replace(/\s+/g, '');
	if (!clean || /[^A-Za-z0-9+/=]/.test(clean))
		throw new Error('Not base64');
	try {
		return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
	} catch {
		throw new Error('Not base64');
	}
}

export function toPem(der: Uint8Array, label: string): string {
	let binary = '';
	for (let i = 0; i < der.length; i += 0x8000)
		binary += String.fromCharCode(...der.subarray(i, i + 0x8000));
	const lines = btoa(binary).match(/.{1,64}/g) ?? [];
	return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}
