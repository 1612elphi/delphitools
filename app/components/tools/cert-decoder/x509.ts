import {
	BIT_STRING,
	BOOLEAN,
	INTEGER,
	OCTET_STRING,
	OID,
	bitLength,
	children,
	fromBase64,
	hex,
	inner,
	oid,
	readTlv,
	text,
	time,
	toPem,
	unsigned,
	type Tlv,
} from './der';

const NAMES: Record<string, string> = {
	// name attributes
	'2.5.4.3': 'CN',
	'2.5.4.4': 'SN',
	'2.5.4.5': 'serialNumber',
	'2.5.4.6': 'C',
	'2.5.4.7': 'L',
	'2.5.4.8': 'ST',
	'2.5.4.9': 'street',
	'2.5.4.10': 'O',
	'2.5.4.11': 'OU',
	'2.5.4.12': 'title',
	'2.5.4.15': 'businessCategory',
	'2.5.4.17': 'postalCode',
	'2.5.4.42': 'GN',
	'2.5.4.97': 'organizationIdentifier',
	'1.2.840.113549.1.9.1': 'emailAddress',
	'0.9.2342.19200300.100.1.1': 'UID',
	'0.9.2342.19200300.100.1.25': 'DC',
	'1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionC',
	// signature algorithms
	'1.2.840.113549.1.1.4': 'md5WithRSAEncryption',
	'1.2.840.113549.1.1.5': 'sha1WithRSAEncryption',
	'1.2.840.113549.1.1.10': 'RSASSA-PSS',
	'1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
	'1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
	'1.2.840.113549.1.1.13': 'sha512WithRSAEncryption',
	'1.2.840.113549.1.1.14': 'sha224WithRSAEncryption',
	'1.2.840.10045.4.1': 'ecdsa-with-SHA1',
	'1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
	'1.2.840.10045.4.3.3': 'ecdsa-with-SHA384',
	'1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
	'1.2.840.10040.4.3': 'dsa-with-SHA1',
	'2.16.840.1.101.3.4.3.2': 'dsa-with-SHA256',
	'1.3.101.112': 'Ed25519',
	'1.3.101.113': 'Ed448',
	// key algorithms and curves
	'1.2.840.113549.1.1.1': 'RSA',
	'1.2.840.10045.2.1': 'EC',
	'1.2.840.10040.4.1': 'DSA',
	'1.3.101.110': 'X25519',
	'1.3.101.111': 'X448',
	'1.2.840.10045.3.1.7': 'P-256',
	'1.3.132.0.34': 'P-384',
	'1.3.132.0.35': 'P-521',
	'1.3.132.0.10': 'secp256k1',
	'1.3.36.3.3.2.8.1.1.7': 'brainpoolP256r1',
	'1.3.36.3.3.2.8.1.1.11': 'brainpoolP384r1',
	'1.3.36.3.3.2.8.1.1.13': 'brainpoolP512r1',
	// extended key usages
	'1.3.6.1.5.5.7.3.1': 'serverAuth',
	'1.3.6.1.5.5.7.3.2': 'clientAuth',
	'1.3.6.1.5.5.7.3.3': 'codeSigning',
	'1.3.6.1.5.5.7.3.4': 'emailProtection',
	'1.3.6.1.5.5.7.3.8': 'timeStamping',
	'1.3.6.1.5.5.7.3.9': 'OCSPSigning',
	'2.5.29.37.0': 'anyExtendedKeyUsage',
	'1.3.6.1.4.1.311.10.3.12': 'documentSigning',
	// access methods, policies
	'1.3.6.1.5.5.7.48.1': 'OCSP',
	'1.3.6.1.5.5.7.48.2': 'caIssuers',
	'2.5.29.32.0': 'anyPolicy',
	'2.23.140.1.1': 'extended-validation',
	'2.23.140.1.2.1': 'domain-validated',
	'2.23.140.1.2.2': 'organization-validated',
	'2.23.140.1.2.3': 'individual-validated',
};

const EXTENSIONS: Record<string, string> = {
	'2.5.29.14': 'Subject key ID',
	'2.5.29.15': 'Key usage',
	'2.5.29.17': 'Alternative names',
	'2.5.29.19': 'Basic constraints',
	'2.5.29.30': 'Name constraints',
	'2.5.29.31': 'CRL distribution',
	'2.5.29.32': 'Certificate policies',
	'2.5.29.35': 'Authority key ID',
	'2.5.29.36': 'Policy constraints',
	'2.5.29.37': 'Extended key usage',
	'1.3.6.1.5.5.7.1.1': 'Authority info access',
	'1.3.6.1.5.5.7.1.24': 'TLS feature',
	'1.3.6.1.4.1.11129.2.4.2': 'SCT list',
	'1.3.6.1.4.1.11129.2.4.3': 'CT poison',
};

const KEY_USAGES = [
	'digitalSignature',
	'nonRepudiation',
	'keyEncipherment',
	'dataEncipherment',
	'keyAgreement',
	'keyCertSign',
	'cRLSign',
	'encipherOnly',
	'decipherOnly',
];

const SAN = '2.5.29.17';
const EXTENSION_REQUEST = '1.2.840.113549.1.9.14';

export const oidName = (dotted: string) => NAMES[dotted] ?? dotted;

export interface Line {
	label: string;
	value: string;
}

export interface Extension {
	name: string;
	critical: boolean;
	values: string[];
}

export interface X509 {
	kind: 'certificate' | 'request';
	der: Uint8Array;
	subject: string;
	commonName?: string;
	issuer?: string;
	serial?: string;
	notBefore?: Date;
	notAfter?: Date;
	key: string;
	signature: string;
	names: Line[];
	extensions: Extension[];
}

/** A span of the input: a decoded certificate or request, or why it failed. */
export type Block = { start: number; end: number } & (
	{ cert: X509; error?: undefined } | { cert?: undefined; error: string }
);

function name(tlv: Tlv) {
	let commonName: string | undefined;
	const rdns = children(tlv).map((set) =>
		children(set)
			.map((pair) => {
				const [type, value] = children(pair);
				const key = oidName(oid(type!.body));
				const shown = text(value!);
				if (key === 'CN') commonName = shown;
				return `${key}=${shown}`;
			})
			.join(' + '),
	);
	return { text: rdns.join(', '), commonName };
}

function ip(bytes: Uint8Array) {
	if (bytes.length === 4) return bytes.join('.');
	if (bytes.length !== 16) return hex(bytes);
	const groups = hex(bytes, '').match(/.{4}/g)!.join(':');
	// the URL parser writes the canonical compressed form
	return new URL(`http://[${groups}]`).hostname.slice(1, -1);
}

function generalName(tlv: Tlv): Line {
	switch (tlv.tag) {
		case 0x81:
			return { label: 'Email', value: text(tlv) };
		case 0x82:
			return { label: 'DNS', value: text(tlv) };
		case 0x86:
			return { label: 'URI', value: text(tlv) };
		case 0x87:
			return { label: 'IP', value: ip(tlv.body) };
		case 0x88:
			return { label: 'RID', value: oidName(oid(tlv.body)) };
		case 0xa4:
			return {
				label: 'Directory',
				value: name(inner(tlv)).text,
			};
		case 0xa0:
			return {
				label: 'Other',
				value: oidName(oid(readTlv(tlv.body).body)),
			};
		default:
			return { label: 'Other', value: hex(tlv.body) };
	}
}

const generalNames = (tlv: Tlv) => children(tlv).map(generalName);

function extensionValues(id: string, value: Tlv): string[] {
	switch (id) {
		case '2.5.29.15': {
			const [unused = 0, ...bytes] = value.body;
			return KEY_USAGES.filter((_, bit) => {
				const byte = bytes[bit >> 3] ?? 0;
				const set = byte & (0x80 >> (bit & 7));
				return set && bit < bytes.length * 8 - unused;
			});
		}
		case '2.5.29.37':
			return children(value).map((t) => oidName(oid(t.body)));
		case '2.5.29.19': {
			const parts = children(value);
			const ca = parts.find((t) => t.tag === BOOLEAN)
				?.body[0];
			const path = parts.find((t) => t.tag === INTEGER);
			return [
				`CA:${ca ? 'TRUE' : 'FALSE'}`,
				...(path
					? [
							`pathlen:${parseInt(hex(path.body, ''), 16)}`,
						]
					: []),
			];
		}
		case '2.5.29.14':
			return [hex(value.body)];
		case '2.5.29.35':
			return children(value).map((t) =>
				t.tag === 0x80
					? hex(t.body)
					: t.tag === 0xa1
						? generalNames(t)
								.map(
									(
										line,
									) =>
										`${line.label}: ${line.value}`,
								)
								.join(', ')
						: `serial ${hex(unsigned(t.body))}`,
			);
		case '2.5.29.31':
			return children(value).flatMap((point) =>
				children(point)
					.filter((t) => t.tag === 0xa0)
					.flatMap((t) =>
						children(t)
							.filter(
								(full) =>
									full.tag ===
									0xa0,
							)
							.flatMap(generalNames)
							.map(
								(line) =>
									line.value,
							),
					),
			);
		case '1.3.6.1.5.5.7.1.1':
			return children(value).map((access) => {
				const [method, location] = children(access);
				return `${oidName(oid(method!.body))}: ${generalName(location!).value}`;
			});
		case '2.5.29.32':
			return children(value).map((policy) => {
				const [id, qualifiers] = children(policy);
				const dotted = oid(id!.body);
				const cps = qualifiers
					? children(qualifiers)
							.map(
								(q) =>
									children(
										q,
									)[1],
							)
							.filter(
								(q) =>
									q?.tag ===
									0x16,
							)
							.map(
								(q) =>
									` ${text(q!)}`,
							)
					: [];
				const known = NAMES[dotted];
				return `${known ? `${known} (${dotted})` : dotted}${cps.join('')}`;
			});
		default:
			return [hex(value.whole)];
	}
}

function extensions(list: Tlv[]) {
	const out: Extension[] = [];
	let names: Line[] = [];
	for (const ext of list) {
		const parts = children(ext);
		const id = oid(parts[0]!.body);
		const critical =
			parts[1]?.tag === BOOLEAN && parts[1].body[0] !== 0;
		const value = inner(parts.find((t) => t.tag === OCTET_STRING)!);
		if (id === SAN) {
			names = generalNames(value);
			continue;
		}
		out.push({
			name: EXTENSIONS[id] ?? id,
			critical,
			values: extensionValues(id, value),
		});
	}
	return { names, extensions: out };
}

function publicKey(spki: Tlv): string {
	const [algorithm, bits] = children(spki);
	const [id, params] = children(algorithm!);
	const kind = oidName(oid(id!.body));
	const key = bits!.body.subarray(1);
	if (kind === 'RSA' || kind === '1.2.840.113549.1.1.10') {
		const modulus = children(readTlv(key))[0]!;
		return `RSA ${bitLength(modulus.body)} bits`;
	}
	if (kind === 'EC' && params?.tag === OID)
		return `EC ${oidName(oid(params.body))}`;
	if (kind === 'DSA' && params)
		return `DSA ${bitLength(children(params)[0]!.body)} bits`;
	return kind;
}

const algorithm = (tlv: Tlv) => oidName(oid(children(tlv)[0]!.body));

/** A certificate or PKCS#10 request from its DER bytes. */
export function decodeDer(der: Uint8Array): X509 {
	const outer = readTlv(der);
	const top = children(outer);
	const [info, signed, signature] = top;
	if (top.length !== 3 || signature?.tag !== BIT_STRING)
		throw new Error('Not a certificate');
	const fields = children(info!);
	const versioned = fields[0]?.tag === 0xa0;
	const v1Certificate = !versioned && fields[1]?.body[0] === OID;
	if (versioned || v1Certificate) {
		const at = versioned ? 1 : 0;
		const [serial, , issuer, validity, subject, spki] =
			fields.slice(at);
		const [from, to] = children(validity!);
		const own = name(subject!);
		const wrapped = fields.find((t) => t.tag === 0xa3);
		const ext = extensions(wrapped ? children(inner(wrapped)) : []);
		return {
			kind: 'certificate',
			der: outer.whole,
			subject: own.text,
			commonName: own.commonName,
			issuer: name(issuer!).text,
			serial: hex(unsigned(serial!.body)),
			notBefore: time(from!),
			notAfter: time(to!),
			key: publicKey(spki!),
			signature: algorithm(signed!),
			...ext,
		};
	}
	const [, subject, spki, attributes] = fields;
	const requested = attributes
		? children(attributes).flatMap((attribute) => {
				const [type, values] = children(attribute);
				return oid(type!.body) === EXTENSION_REQUEST
					? children(inner(values!))
					: [];
			})
		: [];
	const own = name(subject!);
	return {
		kind: 'request',
		der: outer.whole,
		subject: own.text,
		commonName: own.commonName,
		key: publicKey(spki!),
		signature: algorithm(signed!),
		...extensions(requested),
	};
}

const decodeBase64 = (base64: string) => decodeDer(fromBase64(base64));

function block(
	start: number,
	end: number,
	base64: string,
	decode: (base64: string) => X509,
): Block {
	try {
		return { start, end, cert: decode(base64) };
	} catch (error) {
		// plain errors are ours
		const known =
			error instanceof Error && error.constructor === Error;
		return { start, end, error: known ? error.message : 'Bad DER' };
	}
}

const PEM =
	/-----BEGIN ((?:TRUSTED |X509 )?CERTIFICATE|(?:NEW )?CERTIFICATE REQUEST)-----([\s\S]*?)-----END \1-----/g;

/** Every certificate and request in pasted text: PEM blocks, else the whole text as base64 DER. `decode` may memoise. */
export function readInput(input: string, decode = decodeBase64): Block[] {
	const blocks = [...input.matchAll(PEM)].map((m) =>
		block(m.index, m.index + m[0].length, m[2]!, decode),
	);
	if (blocks.length || !input.trim()) return blocks;
	const start = input.length - input.trimStart().length;
	const end = input.trimEnd().length;
	const one = block(start, end, input, decode);
	return [one.cert ? one : { start, end, error: 'No certificate found' }];
}

/** Bytes from a file: DER becomes PEM text, PEM stays as it is. */
export function fileText(bytes: Uint8Array): string {
	const decoded = new TextDecoder().decode(bytes);
	if (bytes[0] !== 0x30 || decoded.includes('-----BEGIN')) return decoded;
	try {
		const cert = decodeDer(bytes);
		const label =
			cert.kind === 'request'
				? 'CERTIFICATE REQUEST'
				: 'CERTIFICATE';
		return toPem(cert.der, label);
	} catch {
		// the editor shows the block's error
		return toPem(bytes, 'CERTIFICATE');
	}
}

/** For each certificate but the last: does its issuer name the next one's subject. */
export const chainLinks = (certs: X509[]) =>
	certs
		.slice(0, -1)
		.map(
			(cert, i) =>
				cert.issuer?.toLowerCase() ===
				certs[i + 1]!.subject.toLowerCase(),
		);

export type Role = 'leaf' | 'intermediate' | 'root' | 'request';

export function role(cert: X509, index: number): Role {
	if (cert.kind === 'request') return 'request';
	if (cert.issuer === cert.subject) return 'root';
	return index === 0 ? 'leaf' : 'intermediate';
}

async function digest(algorithm: string, der: Uint8Array) {
	return hex(
		new Uint8Array(
			await crypto.subtle.digest(
				algorithm,
				der as BufferSource,
			),
		),
	);
}

export async function fingerprints(der: Uint8Array) {
	const [sha1, sha256] = await Promise.all([
		digest('SHA-1', der),
		digest('SHA-256', der),
	]);
	return { sha1, sha256 };
}
