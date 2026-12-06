import { module, test } from 'qunit';
import {
	Encrypter,
	armor,
	generateHybridIdentity,
	generateX25519Identity,
	identityToRecipient,
} from 'age-encryption';
import {
	HEAD_BYTES,
	detectMode,
	encryptedWith,
	failureOf,
	hasScryptStanza,
	isIdentityFile,
	keyFile,
	outputName,
	parseIdentities,
	parseRecipients,
	passphraseBits,
} from 'delphitools-v2/components/tools/file-encrypter/logic';

const bytes = (text: string) => new TextEncoder().encode(text);

module('Unit | Tool | file-encrypter', function () {
	test('age files decrypt, anything else encrypts', function (assert) {
		assert.strictEqual(
			detectMode(bytes('age-encryption.org/v1\n-> scrypt ')),
			'decrypt',
		);
		assert.strictEqual(
			detectMode(
				bytes(
					'\n  -----BEGIN AGE ENCRYPTED FILE-----\nYWdl',
				),
			),
			'decrypt',
		);
		assert.strictEqual(detectMode(bytes('hello')), 'encrypt');
		assert.strictEqual(detectMode(new Uint8Array()), 'encrypt');
		assert.strictEqual(
			detectMode(bytes('age-encryption.org/v2\n')),
			'encrypt',
			'another version is not age v1',
		);
		assert.strictEqual(
			detectMode(new Uint8Array([0x89, 0x50, 0x4e, 0x47])),
			'encrypt',
		);
	});

	test('encrypting adds .age, decrypting takes it off', function (assert) {
		assert.strictEqual(
			outputName('photo.jpg', 'encrypt'),
			'photo.jpg.age',
		);
		assert.strictEqual(
			outputName('photo.jpg.age', 'decrypt'),
			'photo.jpg',
		);
		assert.strictEqual(outputName('NOTES.AGE', 'decrypt'), 'NOTES');
		assert.strictEqual(
			outputName('secret.bin', 'decrypt'),
			'secret.bin.decrypted',
			'no .age to strip',
		);
		assert.strictEqual(
			outputName('.age', 'decrypt'),
			'.age.decrypted',
			'never an empty name',
		);
	});

	test('passphrase bits follow length and character classes', function (assert) {
		assert.strictEqual(passphraseBits(''), 0);
		assert.strictEqual(passphraseBits('aaaa'), 4 * Math.log2(26));
		assert.strictEqual(
			passphraseBits('aA1!'),
			4 * Math.log2(26 + 26 + 10 + 33),
		);
	});

	test('failures name what the user can fix', function (assert) {
		const head = bytes(
			'age-encryption.org/v1\n-> scrypt c2FsdA 18\n',
		);
		assert.true(hasScryptStanza(head));
		assert.false(
			hasScryptStanza(
				bytes('age-encryption.org/v1\n-> X25519 a\n'),
			),
		);
		const unmatched =
			"Error: no identity matched any of the file's recipients";
		assert.strictEqual(
			failureOf(unmatched, true, 'passphrase'),
			'passphrase',
		);
		assert.strictEqual(
			failureOf(unmatched, false, 'passphrase'),
			'recipients',
		);
		assert.strictEqual(
			failureOf(
				'Error: invalid header HMAC',
				true,
				'passphrase',
			),
			'unreadable',
		);
		assert.strictEqual(failureOf(unmatched, false, 'key'), 'key');
		assert.strictEqual(
			failureOf(unmatched, true, 'key'),
			'scrypt',
			'a passphrase file needs the passphrase',
		);
		assert.strictEqual(
			failureOf('Error: invalid header HMAC', false, 'key'),
			'unreadable',
		);
	});

	test('recipients parse one per line, skipping comments and blanks', async function (assert) {
		const one = await identityToRecipient(
			await generateX25519Identity(),
		);
		const two = await identityToRecipient(
			await generateX25519Identity(),
		);
		const pq = await identityToRecipient(
			await generateHybridIdentity(),
		);
		assert.deepEqual(
			parseRecipients(
				`# alice\n${one}\n\n  ${two}  \r\n${pq}`,
			),
			{ keys: [one, two, pq], invalid: [] },
		);
		assert.deepEqual(
			parseRecipients(
				`${one}\nssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI user@host\n${one.slice(0, -1)}${one.endsWith('q') ? 'p' : 'q'}\nhello`,
			),
			{ keys: [one], invalid: [2, 3, 4] },
			'ssh keys, a bad checksum and plain words are invalid',
		);
		assert.deepEqual(parseRecipients(''), {
			keys: [],
			invalid: [],
		});
	});

	test('identities parse from an age-keygen file', async function (assert) {
		const identity = await generateX25519Identity();
		const recipient = await identityToRecipient(identity);
		const file = keyFile(
			identity,
			recipient,
			new Date('2026-12-06T10:20:30.456Z'),
		);
		assert.strictEqual(
			file,
			`# created: 2026-12-06T10:20:30Z\n# public key: ${recipient}\n${identity}\n`,
		);
		assert.deepEqual(parseIdentities(file), {
			keys: [identity],
			invalid: [],
		});
		assert.deepEqual(
			parseIdentities(
				`${recipient}\n${identity.toLowerCase()}`,
			),
			{ keys: [], invalid: [1, 2] },
			'a public key or a lower-cased secret is no identity',
		);
		assert.true(isIdentityFile(bytes(file)));
		assert.false(isIdentityFile(bytes(recipient)));
	});

	test('the first stanza tells a passphrase file from a key file', async function (assert) {
		const recipient = await identityToRecipient(
			await generateX25519Identity(),
		);
		const keyed = new Encrypter();
		keyed.addRecipient(recipient);
		const keyBytes = await keyed.encrypt('hi');
		const locked = new Encrypter();
		locked.setScryptWorkFactor(4);
		locked.setPassphrase('pw');
		const passBytes = await locked.encrypt('hi');
		const head = (data: Uint8Array) => data.slice(0, HEAD_BYTES);
		assert.strictEqual(encryptedWith(head(keyBytes)), 'key');
		assert.strictEqual(
			encryptedWith(head(passBytes)),
			'passphrase',
		);
		assert.strictEqual(
			encryptedWith(
				head(bytes(`\n ${armor.encode(keyBytes)}`)),
			),
			'key',
			'armoured',
		);
		assert.strictEqual(
			encryptedWith(head(bytes(armor.encode(passBytes)))),
			'passphrase',
		);
		assert.strictEqual(encryptedWith(bytes('hello')), undefined);
		assert.strictEqual(
			encryptedWith(bytes('age-encryption.org/v1\n')),
			undefined,
			'no stanza yet',
		);
	});
});
