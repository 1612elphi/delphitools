import { module, test } from 'qunit';
import {
	base64Chunk,
	conversionsFor,
	hexLines,
	outputName,
} from 'delphitools-v2/lib/schemata/convert';
import {
	extensionMismatch,
	kindOf,
	type Identity,
} from 'delphitools-v2/lib/schemata/identify';

const identity = (mime: string): Identity => ({
	mime,
	description: '',
	label: '',
	kind: kindOf(mime),
	extension: '',
	mismatch: false,
});

module('Unit | lib | schemata', function () {
	test('hexLines pads a short last row', function (assert) {
		const bytes = Uint8Array.from([0x48, 0x69, 0x00, 0xff, 0x21]);
		assert.strictEqual(
			hexLines(bytes, 0x10, 4),
			'00000010  48 69 00 ff  |Hi..|\n00000014  21           |!|\n',
		);
	});

	test('base64Chunk matches btoa past the argument limit', function (assert) {
		const bytes = Uint8Array.from(
			{ length: 0x8000 * 3 },
			(_, i) => i % 251,
		);
		const whole = atob(base64Chunk(bytes));
		assert.strictEqual(whole.length, bytes.length);
		assert.strictEqual(whole.charCodeAt(0x8001), bytes[0x8001]);
	});

	test('outputName replaces the last extension only', function (assert) {
		assert.strictEqual(outputName('a.tar.gz', 'png'), 'a.tar.png');
		assert.strictEqual(
			outputName('README', 'hex.txt'),
			'README.hex.txt',
		);
	});

	test('extension mismatch needs a known type and an extension', function (assert) {
		assert.true(extensionMismatch('song.mp3', 'audio/flac'));
		assert.false(extensionMismatch('song.flac', 'audio/flac'));
		assert.false(extensionMismatch('song', 'audio/flac'));
		assert.false(
			extensionMismatch('thing.xyz', 'application/x-thing'),
		);
	});

	test('a conversion to the input type is not offered', function (assert) {
		const ids = (mime: string) =>
			conversionsFor(identity(mime)).map((c) => c.id);
		const png = ids('image/png');
		assert.false(png.includes('png'));
		assert.true(png.includes('jpg'));
		assert.false(ids('audio/flac').includes('flac'));
		assert.deepEqual(ids('application/octet-stream'), [
			'hex',
			'base64',
			'checksums',
			'strings',
		]);
		assert.deepEqual(ids('video/mp4').slice(0, 2), ['mp4', 'mov']);
	});

	test('no input is offered two conversions with one id', function (assert) {
		const mimes = [
			'image/png',
			'image/gif',
			'audio/x-wav',
			'video/mp4',
			'application/pdf',
			'text/plain',
			'text/markdown',
			'text/html',
			'application/json',
			'text/csv',
			'application/xml',
			'application/x-subrip',
			'application/vnd.sqlite3',
			'application/zip',
			'application/epub+zip',
			'font/ttf',
			'model/stl',
			'model/gltf+json',
		];
		for (const mime of mimes) {
			const ids = conversionsFor(identity(mime)).map(
				(c) => c.id,
			);
			assert.strictEqual(
				new Set(ids).size,
				ids.length,
				`${mime}: ${ids.join()}`,
			);
		}
	});
});
