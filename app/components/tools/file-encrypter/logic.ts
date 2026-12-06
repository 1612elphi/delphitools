import { Decrypter, Encrypter } from 'age-encryption';
import { passwordEntropy } from 'delphitools-v2/lib/password';

export type Mode = 'encrypt' | 'decrypt';
export type Method = 'passphrase' | 'key';
export type Failure =
	'passphrase' | 'recipients' | 'key' | 'scrypt' | 'unreadable' | 'read';

export const BINARY_HEADER = 'age-encryption.org/v1\n';
export const ARMOUR_HEADER = '-----BEGIN AGE ENCRYPTED FILE-----';
/** Bytes enough to hold either header and the first stanza line, armoured or not. */
export const HEAD_BYTES = 128;

const latin1 = (bytes: Uint8Array) => String.fromCharCode(...bytes);

/** Armoured age starts at its BEGIN line after optional whitespace. */
export function isArmoured(head: Uint8Array): boolean {
	return latin1(head).trimStart().startsWith(ARMOUR_HEADER);
}

/** An age file, binary or armoured, decrypts; anything else encrypts. */
export function detectMode(head: Uint8Array): Mode {
	return latin1(head).startsWith(BINARY_HEADER) || isArmoured(head)
		? 'decrypt'
		: 'encrypt';
}

export function outputName(name: string, mode: Mode): string {
	if (mode === 'encrypt') return `${name}.age`;
	const bare = name.replace(/\.age$/i, '');
	return bare && bare !== name ? bare : `${name}.decrypted`;
}

const CLASSES: [RegExp, number][] = [
	[/[a-z]/, 26],
	[/[A-Z]/, 26],
	[/\d/, 10],
	[/[^a-zA-Z\d]/, 33],
];

/** Bits for a passphrase drawn at random from the character classes it uses. */
export function passphraseBits(passphrase: string): number {
	const pool = CLASSES.reduce(
		(sum, [test, size]) => sum + (test.test(passphrase) ? size : 0),
		0,
	);
	return passwordEntropy([...passphrase].length, pool);
}

/** Maps a typage error to what the user can act on. */
export function failureOf(
	message: string,
	scrypt: boolean,
	method: Method,
): Failure {
	if (method === 'key' && scrypt) return 'scrypt';
	if (method === 'passphrase' && !scrypt) return 'recipients';
	if (!/no identity matched/.test(message)) return 'unreadable';
	return method === 'key' ? 'key' : 'passphrase';
}

/** How an age file was encrypted, from its first stanza; undefined when unknown. */
export function encryptedWith(head: Uint8Array): Method | undefined {
	let text = latin1(head);
	if (isArmoured(head)) {
		const body =
			text
				.trimStart()
				.slice(ARMOUR_HEADER.length)
				.trim()
				.split(/\s/)[0] ?? '';
		try {
			text = atob(body.slice(0, body.length & ~3));
		} catch {
			return undefined;
		}
	}
	const stanza = text.startsWith(BINARY_HEADER)
		? text.slice(BINARY_HEADER.length)
		: '';
	if (!/^-> \S/.test(stanza)) return undefined;
	return stanza.startsWith('-> scrypt ') ? 'passphrase' : 'key';
}

/** A file holding an age secret key. */
export function isIdentityFile(head: Uint8Array): boolean {
	return latin1(head).includes('AGE-SECRET-KEY-');
}

export interface Keys {
	keys: string[];
	/** 1-based line numbers that hold no valid key. */
	invalid: number[];
}

// one key per line, # comments and blank lines skipped, as age reads key files
function parseKeys(text: string, check: (key: string) => void): Keys {
	const keys: string[] = [];
	const invalid: number[] = [];
	text.split('\n').forEach((raw, index) => {
		const line = raw.trim();
		if (!line || line.startsWith('#')) return;
		try {
			check(line);
			keys.push(line);
		} catch {
			invalid.push(index + 1);
		}
	});
	return { keys, invalid };
}

/** age1… recipients; typage has no SSH keys, so ssh-* lines are invalid. */
export const parseRecipients = (text: string) =>
	parseKeys(text, (key) => new Encrypter().addRecipient(key));

/** AGE-SECRET-KEY-1… identities. */
export const parseIdentities = (text: string) =>
	parseKeys(text, (key) => new Decrypter().addIdentity(key));

/** An identity file as age-keygen writes it. */
export function keyFile(identity: string, recipient: string, created: Date) {
	const stamp = created.toISOString().replace(/\.\d+Z$/, 'Z');
	return `# created: ${stamp}\n# public key: ${recipient}\n${identity}\n`;
}

/** True when the header has a passphrase (scrypt) stanza. */
export function hasScryptStanza(head: Uint8Array): boolean {
	return latin1(head).includes('\n-> scrypt ');
}
