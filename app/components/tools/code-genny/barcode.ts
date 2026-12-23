export type BarcodeType =
	| 'microqr'
	| 'datamatrix'
	| 'azteccode'
	| 'pdf417'
	| 'code128'
	| 'code39'
	| 'ean13'
	| 'upca';

export interface BarcodeInfo {
	name: string;
	category: '2d' | '1d';
	allowedPattern: RegExp;
	/** Takes ASCII, or any text as UTF-8 where `extends` is set and asked for. */
	ascii?: true;
	extends?: true;
	placeholder: string;
	validate?: (value: string) => string | null;
}

// eslint rejects ascii range
const ASCII = /^\p{ASCII}*$/u;
const ANY = /^[^]*$/;
const CODE39 = /^[A-Z0-9\-. $/+%]*$/;
const DIGITS = /^\d*$/;

export function mod10CheckDigit(
	digits: string,
	evenWeight: number,
	oddWeight: number,
): number {
	let sum = 0;
	for (let i = 0; i < digits.length; i++) {
		sum +=
			(digits.charCodeAt(i) - 48) *
			(i % 2 === 0 ? evenWeight : oddWeight);
	}
	return (10 - (sum % 10)) % 10;
}

export const BARCODE_TYPES: Record<BarcodeType, BarcodeInfo> = {
	microqr: {
		name: 'Micro QR',
		category: '2d',
		allowedPattern: ANY,
		ascii: true,
		extends: true,
		placeholder: 'Short text or URL',
	},
	datamatrix: {
		name: 'Data Matrix',
		category: '2d',
		allowedPattern: ANY,
		ascii: true,
		extends: true,
		placeholder: 'Product ID or serial number',
	},
	azteccode: {
		name: 'Aztec Code',
		category: '2d',
		allowedPattern: ANY,
		ascii: true,
		extends: true,
		placeholder: 'Boarding pass or ticket data',
	},
	pdf417: {
		name: 'PDF417',
		category: '2d',
		allowedPattern: ANY,
		ascii: true,
		extends: true,
		placeholder: 'ID or licence data',
	},
	code128: {
		name: 'Code 128',
		category: '1d',
		allowedPattern: ANY,
		ascii: true,
		placeholder: 'ABC-12345',
	},
	code39: {
		name: 'Code 39',
		category: '1d',
		allowedPattern: CODE39,
		placeholder: 'CODE39TEST',
		validate: (value) =>
			CODE39.test(value)
				? null
				: 'Code 39 only supports: A-Z (uppercase), 0-9, - . $ / + % and space',
	},
	ean13: {
		name: 'EAN-13',
		category: '1d',
		allowedPattern: DIGITS,
		placeholder: '5901234123457',
		validate: (value) => {
			if (value.length === 0) return null;
			if (!/^\d{12,13}$/.test(value)) {
				return 'EAN-13 requires exactly 12 or 13 digits';
			}
			if (value.length === 13) {
				const expected = mod10CheckDigit(
					value.slice(0, 12),
					1,
					3,
				);
				if (value.charCodeAt(12) - 48 !== expected) {
					return `Check digit should be ${expected} — or enter just the first 12 digits to auto-fill it`;
				}
			}
			return null;
		},
	},
	upca: {
		name: 'UPC-A',
		category: '1d',
		allowedPattern: DIGITS,
		placeholder: '012345678905',
		validate: (value) => {
			if (value.length === 0) return null;
			if (!/^\d{11,12}$/.test(value)) {
				return 'UPC-A requires exactly 11 or 12 digits';
			}
			if (value.length === 12) {
				const expected = mod10CheckDigit(
					value.slice(0, 11),
					3,
					1,
				);
				if (value.charCodeAt(11) - 48 !== expected) {
					return `Check digit should be ${expected} — or enter just the first 11 digits to auto-fill it`;
				}
			}
			return null;
		},
	},
};

export const TYPE_LIST = Object.entries(BARCODE_TYPES) as [
	BarcodeType,
	BarcodeInfo,
][];

export const BWIP_BCID: Record<BarcodeType, string> = {
	microqr: 'microqrcode',
	datamatrix: 'datamatrix',
	azteccode: 'azteccode',
	pdf417: 'pdf417',
	code128: 'code128',
	code39: 'code39',
	ean13: 'ean13',
	upca: 'upca',
};

export function isContentCompatible(
	content: string,
	type: BarcodeType,
): boolean {
	if (!content) return true;
	return BARCODE_TYPES[type].allowedPattern.test(content);
}

export function filterContent(content: string, type: BarcodeType): string {
	const text = type === 'code39' ? content.toUpperCase() : content;
	const pattern = BARCODE_TYPES[type].allowedPattern;
	return text
		.split('')
		.filter((char) => pattern.test(char))
		.join('');
}

export function contentError(
	content: string,
	type: BarcodeType,
	extended: boolean,
): string | null {
	const info = BARCODE_TYPES[type];
	if (info.ascii && !(extended && info.extends)) {
		const unsupported = new Set(
			[...content].filter((char) => !ASCII.test(char)),
		);
		if (unsupported.size)
			return `Unsupported characters: ${[...unsupported].slice(0, 8).join(' ')}`;
	}
	return info.validate?.(content) ?? null;
}

export function friendlyBwipError(err: unknown): string {
	const raw =
		err instanceof Error
			? err.message
			: 'Failed to generate barcode';
	return raw.replace(/^(bwipp\.[^:]*|bwip-js):\s*/, '');
}
