import { module, test } from 'qunit';
import {
	children,
	fromBase64,
	oid,
	readTlv,
	toPem,
} from 'delphitools-v2/components/tools/cert-decoder/der';
import {
	chainLinks,
	fileText,
	fingerprints,
	readInput,
	role,
	type X509,
} from 'delphitools-v2/components/tools/cert-decoder/x509';
import {
	marks,
	remaining,
	validity,
} from 'delphitools-v2/components/tools/cert-decoder/view';
import { EXPIRED, LEAF, REQUEST, ROOT } from './cert-decoder-fixtures';

const one = (pem: string): X509 => {
	const [block] = readInput(pem);
	if (!block?.cert) throw new Error(block?.error ?? 'nothing');
	return block.cert;
};

const extension = (cert: X509, name: string) =>
	cert.extensions.find((e) => e.name === name);

module('Unit | Tool | cert-decoder', function () {
	test('der: lengths, OIDs and truncation', function (assert) {
		assert.strictEqual(
			oid(
				new Uint8Array([
					0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d,
					0x01, 0x01, 0x0b,
				]),
			),
			'1.2.840.113549.1.1.11',
		);
		assert.strictEqual(
			oid(new Uint8Array([0x55, 0x1d, 0x11])),
			'2.5.29.17',
		);
		const long = new Uint8Array([
			0x04,
			0x81,
			0x80,
			...new Uint8Array(0x80),
		]);
		assert.strictEqual(readTlv(long).body.length, 0x80);
		assert.throws(
			() => readTlv(new Uint8Array([0x30, 0x05, 0x01])),
			/Truncated DER/,
		);
		assert.throws(
			() => readTlv(new Uint8Array([0x30, 0x80])),
			/Bad DER length/,
		);
		const seq = readTlv(
			new Uint8Array([
				0x30, 0x06, 0x02, 0x01, 0x05, 0x01, 0x01, 0xff,
			]),
		);
		assert.deepEqual(
			children(seq).map((t) => t.tag),
			[0x02, 0x01],
		);
	});

	test('a leaf: names, validity, key, signature', function (assert) {
		const leaf = one(LEAF);
		assert.strictEqual(leaf.kind, 'certificate');
		assert.strictEqual(
			leaf.subject,
			'C=GB, ST=England, O=Delphi, CN=delphi.tools',
		);
		assert.strictEqual(leaf.commonName, 'delphi.tools');
		assert.strictEqual(
			leaf.issuer,
			'C=GB, O=Delphi Test, CN=Delphi Test Root',
		);
		assert.strictEqual(leaf.serial, '0A:1B:2C:3D:4E:5F');
		assert.strictEqual(
			leaf.notBefore?.toISOString(),
			'2026-01-01T00:00:00.000Z',
		);
		assert.strictEqual(
			leaf.notAfter?.toISOString(),
			'2036-01-01T12:00:00.000Z',
		);
		assert.strictEqual(leaf.key, 'EC P-256');
		assert.strictEqual(leaf.signature, 'sha256WithRSAEncryption');
	});

	test('a leaf: alternative names of every kind', function (assert) {
		assert.deepEqual(
			one(LEAF).names.map((n) => `${n.label} ${n.value}`),
			[
				'DNS delphi.tools',
				'DNS *.delphi.tools',
				'IP 192.0.2.7',
				'IP 2001:db8::1',
				'Email ruby@delphi.tools',
				'URI https://delphi.tools/',
			],
		);
	});

	test('a leaf: the extensions as openssl reads them', function (assert) {
		const leaf = one(LEAF);
		assert.deepEqual(extension(leaf, 'Basic constraints'), {
			name: 'Basic constraints',
			critical: true,
			values: ['CA:FALSE'],
		});
		assert.deepEqual(extension(leaf, 'Key usage')?.values, [
			'digitalSignature',
			'keyEncipherment',
		]);
		assert.true(extension(leaf, 'Key usage')?.critical);
		assert.deepEqual(
			extension(leaf, 'Extended key usage')?.values,
			['serverAuth', 'clientAuth'],
		);
		assert.false(extension(leaf, 'Extended key usage')?.critical);
		assert.deepEqual(extension(leaf, 'Subject key ID')?.values, [
			'09:53:29:CC:3D:E4:BC:52:87:4B:7D:5F:73:E1:DE:A3:53:08:49:62',
		]);
		assert.deepEqual(extension(leaf, 'Authority key ID')?.values, [
			'7D:9E:46:28:12:37:99:35:0F:1C:3D:1E:9C:7E:0D:EE:80:20:96:88',
		]);
		assert.deepEqual(extension(leaf, 'CRL distribution')?.values, [
			'http://crl.delphi.tools/root.crl',
		]);
		assert.deepEqual(
			extension(leaf, 'Authority info access')?.values,
			[
				'OCSP: http://ocsp.delphi.tools',
				'caIssuers: http://delphi.tools/root.crt',
			],
		);
		assert.deepEqual(
			extension(leaf, 'Certificate policies')?.values,
			[
				'domain-validated (2.23.140.1.2.1)',
				'1.3.6.1.4.1.44947.1.1.1',
			],
		);
		assert.notOk(
			extension(leaf, 'Alternative names'),
			'names are listed on their own',
		);
	});

	test('a root: RSA size, CA path length, self-issued', function (assert) {
		const root = one(ROOT);
		assert.strictEqual(root.key, 'RSA 2048 bits');
		assert.deepEqual(extension(root, 'Basic constraints')?.values, [
			'CA:TRUE',
			'pathlen:1',
		]);
		assert.deepEqual(extension(root, 'Key usage')?.values, [
			'keyCertSign',
			'cRLSign',
		]);
		assert.strictEqual(role(root, 1), 'root');
		assert.strictEqual(role(one(LEAF), 0), 'leaf');
		assert.strictEqual(role(one(LEAF), 1), 'intermediate');
	});

	test('a chain: each issuer against the next subject', function (assert) {
		const chain = readInput(`${LEAF}\n${ROOT}`).map((b) => b.cert!);
		assert.deepEqual(chainLinks(chain), [true]);
		assert.deepEqual(chainLinks([chain[1]!, chain[0]!]), [false]);
		assert.deepEqual(chainLinks([chain[0]!]), []);
	});

	test('fingerprints match openssl', async function (assert) {
		const prints = await fingerprints(one(LEAF).der);
		assert.strictEqual(
			prints.sha1,
			'6E:A6:ED:30:A9:59:8E:3D:97:AB:40:EF:72:9F:F3:B5:ED:47:6B:5C',
		);
		assert.strictEqual(
			prints.sha256,
			'9D:06:CF:34:BE:F9:FE:9F:85:0D:CD:92:C3:D5:4D:AA:75:1E:4A:9C:5F:47:8D:B4:E2:B1:FC:32:46:44:B3:18',
		);
		assert.strictEqual(
			(await fingerprints(one(ROOT).der)).sha1,
			'EC:6D:AA:35:58:F4:80:BF:45:25:DA:48:A6:7E:18:18:26:DF:46:92',
		);
	});

	test('a request: subject, key and requested names', function (assert) {
		const request = one(REQUEST);
		assert.strictEqual(request.kind, 'request');
		assert.strictEqual(
			request.subject,
			'CN=request.delphi.tools, O=Delphi',
		);
		assert.strictEqual(request.key, 'Ed25519');
		assert.strictEqual(request.signature, 'Ed25519');
		assert.strictEqual(request.issuer, undefined);
		assert.deepEqual(
			request.names.map((n) => n.value),
			['request.delphi.tools', 'www.request.delphi.tools'],
		);
		assert.strictEqual(role(request, 0), 'request');
	});

	test('input: bare base64, DER files, garbage, a broken block', function (assert) {
		const body = LEAF.split('\n').slice(1, -1).join('\n');
		assert.strictEqual(
			readInput(body)[0]?.cert?.commonName,
			'delphi.tools',
		);
		const der = fromBase64(body);
		assert.strictEqual(fileText(der), toPem(der, 'CERTIFICATE'));
		assert.strictEqual(
			fileText(new TextEncoder().encode(LEAF)),
			LEAF,
		);
		assert.deepEqual(readInput('hello world'), [
			{ start: 0, end: 11, error: 'No certificate found' },
		]);
		assert.deepEqual(readInput('  \n'), []);
		const broken = readInput(
			`${LEAF}\n-----BEGIN CERTIFICATE-----\nMIIBAAAA\n-----END CERTIFICATE-----\n`,
		);
		assert.strictEqual(broken.length, 2);
		assert.ok(broken[0]?.cert);
		assert.strictEqual(broken[1]?.error, 'Truncated DER');
		assert.strictEqual(
			readInput(
				'-----BEGIN CERTIFICATE-----\n@@\n-----END CERTIFICATE-----',
			)[0]?.error,
			'Not base64',
		);
	});

	test('validity: valid, expired, early, with the share used', function (assert) {
		const leaf = one(LEAF);
		const mid = validity(leaf, new Date('2031-01-01T06:00:00Z'))!;
		assert.strictEqual(mid.state, 'valid');
		assert.strictEqual(remaining(mid.seconds)[0], '1826');
		assert.strictEqual(Math.round(mid.used * 100), 50);
		assert.strictEqual(
			validity(leaf, new Date('2025-12-31T00:00:00Z'))!.state,
			'early',
		);
		const old = validity(
			one(EXPIRED),
			new Date('2026-12-06T00:00:00Z'),
		)!;
		assert.strictEqual(old.state, 'expired');
		assert.strictEqual(old.used, 1);
		assert.strictEqual(remaining(old.seconds).join(' '), '2165 d');
		assert.deepEqual(remaining(7_200), ['2', 'h']);
		assert.strictEqual(
			one(EXPIRED).signature,
			'sha1WithRSAEncryption',
		);
	});

	test('marks: frames, alternating bodies, failed blocks', function (assert) {
		const text = `note\n${LEAF}\n${ROOT}\n-----BEGIN CERTIFICATE-----\nAA\n-----END CERTIFICATE-----`;
		const runs = marks(text, readInput(text));
		assert.strictEqual(runs.map((r) => r.text).join(''), text);
		assert.deepEqual(
			runs.map((r) => r.tone ?? '-'),
			[
				'-',
				'frame',
				'body',
				'frame',
				'-',
				'frame',
				'alt',
				'frame',
				'-',
				'frame',
				'failed',
				'frame',
			],
		);
	});
});
