import { module, test } from 'qunit';
import {
	decodeSettingsQR,
	encodeSettingsQR,
} from 'delphitools-v2/lib/settings-qr';
import { parseImport } from 'delphitools-v2/lib/settings/storage';

const EXPORT = JSON.stringify(
	{
		v: 1,
		values: {
			'appearance.mode': 'dark',
			'drawer.favourites': [
				'qr-genny',
				'paper-sizes',
				'sci-calc',
			],
			'tools.commentAuthor': 'Ruby',
		},
	},
	null,
	2,
);

module('Unit | lib | settings-qr', function () {
	test('round trip through an alphanumeric QR', async function (assert) {
		const qr = await encodeSettingsQR(EXPORT);
		assert.true(/^DTS1:[0-9A-Z $%*+\-./:]+$/.test(qr.payload));
		assert.true((qr.version ?? 99) <= 10, `version ${qr.version}`);
		const json = await decodeSettingsQR(` ${qr.payload}\n`);
		assert.deepEqual(
			parseImport(json ?? '').values,
			parseImport(EXPORT).values,
		);
	});

	test('odd byte counts survive base45', async function (assert) {
		for (const extra of ['', 'x', 'xy', 'xyz']) {
			const text = JSON.stringify({
				v: 1,
				values: { 'tools.commentAuthor': extra },
			});
			const qr = await encodeSettingsQR(text);
			assert.strictEqual(
				await decodeSettingsQR(qr.payload),
				text,
			);
		}
	});

	test('foreign or broken payloads decode to null', async function (assert) {
		assert.strictEqual(
			await decodeSettingsQR('https://example.test'),
			null,
		);
		assert.strictEqual(await decodeSettingsQR('DTS1:a'), null);
		assert.strictEqual(await decodeSettingsQR('DTS1:::::'), null);
		assert.strictEqual(await decodeSettingsQR('DTS1:ABCDEF'), null);
	});
});
