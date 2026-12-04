import {
	ValidationErrorsBIC,
	ValidationErrorsIBAN,
	countrySpecs,
	extractBIC,
	friendlyFormatIBAN,
	validateBIC,
	validateIBAN,
} from 'ibantools';

export type PartKind =
	'country' | 'check' | 'bank' | 'branch' | 'account' | 'other';

export interface Part {
	kind: PartKind;
	label: string;
	text: string;
	/** offsets into the electronic form, end exclusive */
	start: number;
	end: number;
}

const LABELS: Record<PartKind, string> = {
	country: 'Country',
	check: 'Check digits',
	bank: 'Bank code',
	branch: 'Branch',
	account: 'Account',
	other: 'Other',
};

const IBAN_ERRORS: Record<number, string> = {
	[ValidationErrorsIBAN.NoIBANProvided]: 'Empty',
	[ValidationErrorsIBAN.NoIBANCountry]: 'Unknown country',
	[ValidationErrorsIBAN.WrongBBANLength]: 'Wrong length',
	[ValidationErrorsIBAN.WrongBBANFormat]: 'Wrong format',
	[ValidationErrorsIBAN.ChecksumNotNumber]: 'Check not digits',
	[ValidationErrorsIBAN.WrongIBANChecksum]: 'Wrong check digits',
	[ValidationErrorsIBAN.WrongAccountBankBranchChecksum]:
		'National check fails',
	[ValidationErrorsIBAN.QRIBANNotAllowed]: 'QR-IBAN',
};

const BIC_ERRORS: Record<number, string> = {
	[ValidationErrorsBIC.NoBICProvided]: 'Empty',
	[ValidationErrorsBIC.NoBICCountry]: 'Unknown country',
	[ValidationErrorsBIC.WrongBICFormat]: 'Wrong format',
};

const regions = new Intl.DisplayNames(['en-GB'], { type: 'region' });

export const countryName = (code: string) => {
	try {
		return regions.of(code) ?? code;
	} catch {
		return code;
	}
};

/** Characters people type between groups; never part of an IBAN or BIC. */
export const SEPARATOR = /[\s.-]/;

/** Upper case, without spaces, dashes or dots. */
export const electronic = (text: string) =>
	text.toUpperCase().replace(new RegExp(SEPARATOR, 'g'), '');

type Kind = 'empty' | 'iban' | 'bic' | 'search';

export function kindOf(text: string): Kind {
	const raw = electronic(text);
	if (!raw) return 'empty';
	if (/^[A-Z]{2}[0-9]{2}[A-Z0-9]{5,}$/.test(raw)) return 'iban';
	// mixed case: bank name
	const named = /[a-z]/.test(text) && /[A-Z]/.test(text);
	if (!named && validateBIC(raw).valid) return 'bic';
	return 'search';
}

/** ISO 7064 mod 97-10 over the IBAN rearranged, letters as 10 to 35. */
export function mod97(iban: string): number {
	const moved = iban.slice(4) + iban.slice(0, 4);
	let rest = 0;
	for (const char of moved) {
		const value = Number.parseInt(char, 36);
		if (Number.isNaN(value)) return Number.NaN;
		rest = (rest * (value > 9 ? 100 : 10) + value) % 97;
	}
	return rest;
}

/** The check digits this IBAN's country and BBAN need. */
export function expectedCheck(iban: string): string | undefined {
	if (iban.length < 5) return undefined;
	const rest = mod97(`${iban.slice(0, 2)}00${iban.slice(4)}`);
	return Number.isNaN(rest)
		? undefined
		: String(98 - rest).padStart(2, '0');
}

const range = (spec: string | undefined) => {
	const [from, to] = (spec ?? '').split('-').map(Number);
	return from === undefined || to === undefined || Number.isNaN(to)
		? undefined
		: { from, to: to + 1 };
};

/** Country, check digits, then the BBAN cut at the registry's bank and branch ranges; the rest is the account. */
export function partsOf(iban: string): Part[] {
	const part = (kind: PartKind, start: number, end: number): Part => ({
		kind,
		label: LABELS[kind],
		text: iban.slice(start, end),
		start,
		end,
	});
	const parts = [part('country', 0, 2)];
	if (iban.length > 2)
		parts.push(part('check', 2, Math.min(4, iban.length)));
	if (iban.length <= 4) return parts;
	const spec = countrySpecs[iban.slice(0, 2)];
	const cuts = (
		[
			['bank', range(spec?.bank_identifier)],
			['branch', range(spec?.branch_indentifier)],
		] as const
	)
		.filter(([, r]) => r)
		.map(([kind, r]) => ({
			kind,
			from: 4 + r!.from,
			to: 4 + r!.to,
		}))
		.sort((a, b) => a.from - b.from);
	let at = 4;
	for (const cut of cuts) {
		if (cut.from >= iban.length) break;
		if (cut.from > at) parts.push(part('other', at, cut.from));
		const end = Math.min(cut.to, iban.length);
		parts.push(part(cut.kind, cut.from, end));
		at = end;
	}
	if (at < iban.length) parts.push(part('account', at, iban.length));
	return parts;
}

export interface IbanReport {
	iban: string;
	print: string;
	country: string;
	countryName: string;
	known: boolean;
	sepa: boolean;
	length: number;
	expectedLength?: number;
	check: string;
	expectedCheck?: string;
	valid: boolean;
	errors: string[];
	parts: Part[];
	bank?: string;
}

export function ibanReport(text: string): IbanReport {
	const iban = electronic(text);
	const country = iban.slice(0, 2);
	const spec = countrySpecs[country];
	const { valid, errorCodes } = validateIBAN(iban);
	const parts = partsOf(iban);
	return {
		iban,
		print: friendlyFormatIBAN(iban) ?? iban,
		country,
		countryName: countryName(country),
		known: !!spec?.chars,
		sepa: !!spec?.SEPA,
		length: iban.length,
		expectedLength: spec?.chars,
		check: iban.slice(2, 4),
		expectedCheck: expectedCheck(iban),
		valid,
		errors: errorCodes.map(
			(code) => IBAN_ERRORS[code] ?? 'Invalid',
		),
		parts,
		bank: parts.find((p) => p.kind === 'bank')?.text,
	};
}

export interface BicReport {
	bic: string;
	valid: boolean;
	errors: string[];
	bank: string;
	country: string;
	countryName: string;
	location: string;
	branch: string;
	test: boolean;
	parts: Part[];
}

export function bicReport(text: string): BicReport {
	const bic = electronic(text);
	const { valid, errorCodes } = validateBIC(bic);
	const facts = extractBIC(bic);
	const cut = (
		kind: PartKind,
		label: string,
		start: number,
		end: number,
	) => ({
		kind,
		label,
		text: bic.slice(start, end),
		start,
		end,
	});
	const parts = [
		cut('bank', 'Bank', 0, 4),
		cut('country', 'Country', 4, 6),
		cut('other', 'Location', 6, 8),
		...(bic.length > 8 ? [cut('branch', 'Branch', 8, 11)] : []),
	].filter((p) => p.text);
	return {
		bic,
		valid,
		errors: errorCodes.map((code) => BIC_ERRORS[code] ?? 'Invalid'),
		bank: bic.slice(0, 4),
		country: bic.slice(4, 6),
		countryName: countryName(bic.slice(4, 6)),
		location: bic.slice(6, 8),
		branch: bic.slice(8, 11) || 'XXX',
		test: !!facts.testBIC,
		parts,
	};
}

/** Bank code, BIC, full name, town. */
export type Bank = [code: string, bic: string, name: string, city: string];

/** Germany only: the Bundesbank publishes its bank code file for free use. */
export const LOOKUP_COUNTRY = 'DE';

let table: Promise<Bank[]> | undefined;

export function banks(): Promise<Bank[]> {
	table ??= fetch('/data/de-banks.json')
		.then((r) => r.json() as Promise<{ banks: Bank[] }>)
		.then((data) => data.banks)
		.catch((error: unknown) => {
			table = undefined;
			throw error;
		});
	return table;
}

/** Banks whose code, BIC, name or town holds every word of the query. */
export function search(all: Bank[], query: string): Bank[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) return [];
	return all.filter((bank) => {
		const hay = bank.join(' ').toLowerCase();
		return words.every((w) => hay.includes(w));
	});
}

/** Banks with this BIC, or with its first eight letters when the branch is XXX or missing. */
export function byBic(all: Bank[], bic: string): Bank[] {
	const head = bic.slice(0, 8);
	const primary = bic.length === 8 || bic.endsWith('XXX');
	return all.filter(([, b]) =>
		primary ? b.slice(0, 8) === head : b === bic,
	);
}
