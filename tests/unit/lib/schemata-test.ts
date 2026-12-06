import { module, test } from 'qunit';
import { fft, wavHeader } from 'delphitools-v2/lib/audio-dsp';
import {
	CONVERSIONS,
	base64Chunk,
	conversionsFor,
	hexLines,
	outputName,
} from 'delphitools-v2/lib/schemata/convert';
import {
	detectAudioMp4,
	detectDocument,
} from 'delphitools-v2/lib/schemata/detect';
import {
	blockEntropies,
	blockSize,
	entropy,
} from 'delphitools-v2/lib/schemata/bytes-views';
import { FORMATS } from 'delphitools-v2/lib/schemata/format-names';
import { perFile } from 'delphitools-v2/lib/schemata/shared';
import { safeSvg } from 'delphitools-v2/lib/schemata/svg-safe';
import { waveformSvg } from 'delphitools-v2/lib/schemata/media-audio';
import {
	cleanDescription,
	extensionMismatch,
	identityOf,
	kindOf,
	labelOf,
	shortOf,
	type Identity,
} from 'delphitools-v2/lib/schemata/identify';

const identity = (mime: string): Identity => ({
	short: '',
	mime,
	description: '',
	label: '',
	kind: kindOf(mime),
	extension: '',
	mismatch: false,
	also: [],
});

module('Unit | lib | schemata', function () {
	test('every declared output type is a canonical format', function (assert) {
		const stray = CONVERSIONS.filter(
			(c) => c.output && !(c.output.mime in FORMATS),
		).map((c) => `${c.id}: ${c.output!.mime}`);
		assert.deepEqual(stray, []);
	});

	test('an MP4 with only sound handlers is audio', function (assert) {
		const head = (...handlers: string[]) => {
			const boxes = handlers
				.map(
					(h) =>
						`\0\0\0\x14hdlr\0\0\0\0\0\0\0\0${h}`,
				)
				.join('');
			return new TextEncoder().encode(
				`\0\0\0\x10ftypisom\0\0\0\0\0\0\0${String.fromCharCode(8 + boxes.length)}moov${boxes}`,
			);
		};
		const file = {} as File;
		assert.strictEqual(
			detectAudioMp4(head('soun'), file, 'video/mp4'),
			'audio/mp4',
		);
		assert.strictEqual(
			detectAudioMp4(head('vide', 'soun'), file, 'video/mp4'),
			null,
		);
		assert.strictEqual(
			detectAudioMp4(head('soun'), file, 'video/quicktime'),
			null,
		);
		const cut = head('soun');
		cut[19] = 0xff;
		assert.strictEqual(
			detectAudioMp4(cut, file, 'video/mp4'),
			null,
		);
	});

	test('perFile probes again after a rejection', async function (assert) {
		let calls = 0;
		const probe = perFile<Blob, [], number>(() =>
			++calls === 1
				? Promise.reject(new Error('no'))
				: Promise.resolve(calls),
		);
		const file = new Blob();
		await assert.rejects(probe(file));
		assert.strictEqual(await probe(file), 2);
		assert.strictEqual(await probe(file), 2);
	});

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

	test('an extension of another type is a mismatch', function (assert) {
		assert.true(extensionMismatch('song.mp3', 'audio/flac'));
		assert.true(extensionMismatch('photo.jpg', 'image/png'));
		assert.true(extensionMismatch('notes.png', 'text/plain'));
		assert.true(extensionMismatch('photo.txt', 'image/png'));
		assert.true(
			extensionMismatch('report.pdf', 'application/json'),
		);
	});

	test('legitimate extensions are no mismatch', function (assert) {
		const fine: [string, string][] = [
			['song.flac', 'audio/flac'],
			['song', 'audio/flac'],
			['README', 'text/plain'],
			['thing.xyz', 'application/x-thing'],
			['data.txt', 'text/csv'],
			['map.geojson', 'application/json'],
			['server.log', 'text/plain'],
			['notes.md', 'text/plain'],
			['font.otf', 'font/ttf'],
			['song.m4a', 'video/mp4'],
			['song.m4a', 'audio/x-m4a'],
			['table.tsv', 'text/csv'],
			['config.yml', 'application/yaml'],
			['blob.png', 'application/octet-stream'],
		];
		for (const [name, mime] of fine)
			assert.false(
				extensionMismatch(name, mime),
				`${name} as ${mime}`,
			);
	});

	test('every format name is short', function (assert) {
		for (const [mime, [label, short]] of Object.entries(FORMATS)) {
			assert.true(
				/^\S+( \S+){0,2}$/.test(label),
				`${mime} label`,
			);
			assert.true(
				/^[A-Z0-9]{2,7}$/.test(short),
				`${mime} short`,
			);
		}
	});

	test('labels come from the final type', function (assert) {
		assert.strictEqual(
			labelOf('video/mp4', 'ISO Media, MP4 v1'),
			'MP4 video',
		);
		assert.strictEqual(
			labelOf('application/yaml', 'ASCII text'),
			'YAML',
		);
		assert.strictEqual(
			labelOf('application/zip', 'Microsoft OOXML'),
			'ZIP archive',
		);
		assert.strictEqual(
			labelOf('application/x-thing', 'Thing data, v2'),
			'Thing data',
		);
		assert.strictEqual(shortOf('application/x-thing'), 'THING');
		assert.strictEqual(
			shortOf('application/vnd.example.long-subtype', 'abc'),
			'ABC',
		);
	});

	test('descriptions drop libmagic internals', function (assert) {
		assert.strictEqual(
			cleanDescription(
				'Targa image data - RGB 1280 x 720 x 24 - top "sample text chunk\\371\\004{"',
				'TGA image',
			),
			'TGA image, RGB 1280 x 720 x 24',
		);
		assert.strictEqual(
			cleanDescription(
				'JPEG image data, JFIF standard 1.01, aspect ratio, density 1x1, segment length 16, Exif Standard: [TIFF image data, big-endian, direntries=7], comment: "sample", baseline, precision 8, 1280x720, components 3',
				'JPEG image',
			),
			'JPEG image, 1280x720',
		);
		assert.strictEqual(
			cleanDescription(
				'Web Open Font Format, CFF, length 100, version 1.0',
				'WOFF font',
			),
			'WOFF font, CFF, version 1.0',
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
			'checksums',
			'hex',
			'base64',
			'strings',
			'entropy',
			'histogram',
			'greyscale',
			'pcm',
		]);
		assert.deepEqual(ids('video/mp4').slice(0, 2), ['mov', 'webm']);
	});

	test('no input is offered two conversions with one id', function (assert) {
		const mimes = [
			'image/png',
			'image/gif',
			'audio/wav',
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

module('Unit | lib | schemata media and bytes', function () {
	test('entropy is 0 for one value and 8 for all 256', function (assert) {
		const one = new Uint32Array(256);
		one[7] = 100;
		assert.strictEqual(entropy(one, 100), 0);
		assert.strictEqual(
			entropy(new Uint32Array(256).fill(1), 256),
			8,
		);
		const blocks = blockEntropies(
			Uint8Array.from({ length: 512 + 2 }, (_, i) =>
				i < 256 ? 0 : i % 256,
			),
			256,
		);
		assert.deepEqual([...blocks], [0, 8, 1]);
	});

	test('block size doubles until the blocks fit', function (assert) {
		assert.strictEqual(blockSize(1000, 256, 10), 256);
		assert.strictEqual(blockSize(60e6, 1024, 65536), 1024);
		assert.strictEqual(blockSize(100e6, 1024, 65536), 2048);
	});

	test('pcm header describes mono pcm', function (assert) {
		const view = wavHeader(1000, 8000, 1, 16);
		const tag = (at: number) =>
			String.fromCharCode(
				...new Uint8Array(view.buffer, at, 4),
			);
		assert.deepEqual(
			[tag(0), tag(8), tag(12), tag(36)],
			['RIFF', 'WAVE', 'fmt ', 'data'],
		);
		assert.strictEqual(view.getUint32(4, true), 1036);
		assert.strictEqual(view.getUint16(22, true), 1);
		assert.strictEqual(view.getUint32(28, true), 16000);
		assert.strictEqual(view.getUint16(34, true), 16);
		assert.strictEqual(view.getUint32(40, true), 1000);
	});

	test('waveform svg outlines the peaks', function (assert) {
		const svg = waveformSvg(
			{
				max: Float32Array.of(1, 0),
				min: Float32Array.of(-1, 0),
			},
			4,
			10,
		);
		assert.true(svg.startsWith('<svg'));
		assert.true(
			svg.includes(
				'points="0,0 2,0 2,5 4,5 4,6 2,6 2,10 0,10"',
			),
			svg,
		);
	});

	test('inverse fft of one bin is a cosine', function (assert) {
		const n = 8;
		const re = new Float64Array(n);
		const im = new Float64Array(n);
		re[1] = 0.5;
		re[n - 1] = 0.5;
		fft(re, im, 1);
		for (let i = 0; i < n; i++)
			assert.true(
				Math.abs(
					re[i]! -
						Math.cos((2 * Math.PI * i) / n),
				) < 1e-9,
			);
	});
});

module('Unit | lib | schemata svg previews', function () {
	test('safeSvg strips scripts, handlers and outside references', function (assert) {
		const out = safeSvg(
			'<?xml-stylesheet href="http://x/a.css"?><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)"><style>@import url(http://x/b.css); rect { fill: red }</style><script>alert(2)</script><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject><a href="javascript:alert(3)"><rect id="r" onclick="alert(4)" width="1" height="1"/></a><use href="#r"/><use xlink:href="other.svg#r"/><image href="data:image/png;base64,AA=="/><set attributeName="href" to="javascript:alert(5)"/></svg>',
		)!;
		assert.notOk(
			/script|foreignObject|onload|onclick|javascript|@import|other\.svg|xml-stylesheet|<set/.test(
				out,
			),
			out,
		);
		assert.ok(out.includes('href="#r"'));
		assert.ok(out.includes('data:image/png'));
		assert.ok(out.includes('fill: red'));
		assert.strictEqual(safeSvg('<svg'), null);
	});
});

// types of ~/Downloads/schemata-samples
const SAMPLE_MIMES = [
	'application/x-7z-compressed',
	'application/gzip',
	'application/zip',
	'audio/flac',
	'audio/mp4',
	'audio/mpeg',
	'audio/ogg',
	'audio/wav',
	'text/csv',
	'application/json',
	'application/vnd.sqlite3',
	'application/toml',
	'application/xml',
	'application/yaml',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'text/html',
	'text/markdown',
	'application/vnd.oasis.opendocument.text',
	'application/pdf',
	'application/rtf',
	'text/plain',
	'font/otf',
	'font/woff2',
	'image/gif',
	'image/avif',
	'image/bmp',
	'image/heic',
	'image/vnd.microsoft.icon',
	'image/jxl',
	'image/png',
	'image/vnd.adobe.photoshop',
	'image/svg+xml',
	'image/x-tga',
	'image/tiff',
	'image/webp',
	'model/obj',
	'model/stl',
	'application/x-subrip',
	'text/vtt',
	'video/x-matroska',
	'video/quicktime',
	'video/mp4',
	'video/webm',
];

module('Unit | lib | schemata offers', function () {
	test('a real conversion comes before inspections and waterfalls', function (assert) {
		for (const mime of SAMPLE_MIMES) {
			const id = identityOf(mime);
			const offered = conversionsFor(id);
			const real = (c: (typeof offered)[number]) =>
				!c.inspection && !c.waterfall?.(id);
			const first = offered.findIndex((c) => !real(c));
			const last = offered.findLastIndex(real);
			const order = offered.map((c) => c.id).join();
			assert.true(offered.some(real), `${mime}: ${order}`);
			assert.true(last < first, `${mime}: ${order}`);
		}
		const bytes = conversionsFor(
			identityOf('application/octet-stream'),
		);
		assert.true(
			bytes[0]!.inspection,
			'unknown bytes: inspection first',
		);
	});

	test('no two offered conversions write the same file name', function (assert) {
		for (const mime of SAMPLE_MIMES) {
			// frame variants exclude each other
			const exts = conversionsFor(identityOf(mime))
				.filter((c) => !c.id.endsWith('-animated'))
				.map((c) => c.ext);
			assert.strictEqual(
				new Set(exts).size,
				exts.length,
				`${mime}: ${exts.join()}`,
			);
		}
	});

	test('no conversion keeps the input format but re-encodes', function (assert) {
		const REENCODES = [
			'mp4',
			'mov',
			'webm',
			'mkv',
			'markdown',
			'subset',
		];
		for (const mime of SAMPLE_MIMES) {
			const id = identityOf(mime);
			const same = conversionsFor(id).filter(
				(c) =>
					!c.inspection &&
					!c.waterfall?.(id) &&
					c.output?.mime === mime &&
					!REENCODES.includes(c.id),
			);
			assert.deepEqual(
				same.map((c) => c.id),
				[],
				mime,
			);
		}
	});

	test('aliases name one format', function (assert) {
		const pairs = [
			['audio/x-m4a', 'audio/mp4'],
			['audio/x-wav', 'audio/wav'],
			['text/xml', 'application/xml'],
			['text/rtf', 'application/rtf'],
			['application/x-sqlite3', 'application/vnd.sqlite3'],
			['application/x-rar', 'application/vnd.rar'],
		];
		for (const [alias, mime] of pairs) {
			assert.strictEqual(identityOf(alias!).mime, mime);
			assert.strictEqual(
				identityOf(alias!).label,
				FORMATS[mime!]![0],
			);
		}
	});

	test('the font subset needs characters and starts with some', function (assert) {
		const subset = conversionsFor(identityOf('font/ttf')).find(
			(c) => c.id === 'subset',
		)!;
		const [characters] = subset.settings;
		assert.strictEqual(characters?.type, 'text');
		assert.true(
			characters?.type === 'text'
				? characters.required
				: false,
		);
		assert.ok(characters?.initial);
	});
});

module('Unit | lib | schemata document detection', function () {
	const detect = (text: string, name: string, reported: string) =>
		detectDocument(
			new TextEncoder().encode(text),
			new File([text], name),
			reported,
		);

	test('a long line of brackets is sniffed in linear time', function (assert) {
		const started = performance.now();
		detect('['.repeat(1 << 16), 'a.txt', 'text/plain');
		const ms = performance.now() - started;
		assert.ok(ms < 50, `${ms} ms`);
	});

	test('markdown with inline html stays markdown', function (assert) {
		assert.strictEqual(
			detect(
				'# Title\n\n<script>alert(1)</script>\n\n[x](y)\n',
				'notes.md',
				'text/html',
			),
			'text/markdown',
		);
		assert.strictEqual(
			detect(
				'Some text with <b>bold</b>.\n',
				'notes.txt',
				'text/html',
			),
			'text/plain',
		);
	});

	test('html documents stay html', function (assert) {
		for (const text of [
			'<!doctype html><title>x</title>',
			'<html><body><p>x</p></body></html>',
			'<p>a fragment</p>',
			'Intro\n<body>x</body>',
		])
			assert.strictEqual(
				detect(text, 'page.html', 'text/html'),
				null,
				text,
			);
	});
});
