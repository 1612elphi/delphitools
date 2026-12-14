import { module, test } from 'qunit';
import {
	copyFeedback,
	outputFileName,
	shouldShare,
	startFormat,
	startQuality,
} from 'delphitools-v2/lib/output-prefs';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';

const COMPRESS = {
	png: 'oxipng',
	jpeg: 'mozjpeg',
	webp: 'webp',
	avif: 'avif',
} as const;

const file = new File(['x'], 'a.png', { type: 'image/png' });

module('Unit | Lib | output-prefs', function (hooks) {
	hooks.beforeEach(() => useStorageForTests(null));
	hooks.afterEach(() => useStorageForTests(undefined));

	test('file names: suffix keeps the suffix, original drops it', function (assert) {
		assert.strictEqual(
			outputFileName('photo', 'stitched', 'png', 'suffix'),
			'photo-stitched.png',
		);
		assert.strictEqual(
			outputFileName('photo', 'stitched', 'png', 'original'),
			'photo.png',
		);
		assert.strictEqual(
			outputFileName('photo', '', 'zip', 'suffix'),
			'photo.zip',
		);
	});

	test('file names read output.fileNames', function (assert) {
		assert.strictEqual(
			outputFileName('a', 'pages', 'zip'),
			'a-pages.zip',
		);
		setSetting('output.fileNames', 'original');
		assert.strictEqual(
			outputFileName('a', 'pages', 'zip'),
			'a.zip',
		);
	});

	test('format maps to the tool id, else the fallback', function (assert) {
		assert.strictEqual(
			startFormat(COMPRESS, 'webp', 'png'),
			'oxipng',
		);
		assert.strictEqual(
			startFormat(COMPRESS, 'webp', 'jxl'),
			'webp',
		);
		assert.strictEqual(
			startFormat(COMPRESS, 'webp', 'auto'),
			'webp',
		);
		assert.strictEqual(
			startFormat(
				{ png: 'png', jpeg: 'jpeg' },
				'jpeg',
				'avif',
			),
			'jpeg',
		);
		assert.strictEqual(
			startFormat(COMPRESS, 'webp'),
			'webp',
			'auto keeps the tool default',
		);
		setSetting('output.imageFormat', 'jpeg');
		assert.strictEqual(startFormat(COMPRESS, 'webp'), 'mozjpeg');
	});

	test('quality: the stored value, else the tool default', function (assert) {
		assert.strictEqual(startQuality(75), 75);
		setSetting('output.imageQuality', 42);
		assert.strictEqual(startQuality(75), 42);
	});

	test('share only when set to share and the browser can share files', function (assert) {
		const can = { canShare: () => true };
		const cannot = { canShare: () => false };
		assert.true(shouldShare(file, 'share', can));
		assert.false(shouldShare(file, 'share', cannot));
		assert.false(shouldShare(file, 'share', {}));
		assert.false(shouldShare(file, 'save', can));
		assert.false(
			shouldShare(file, 'ask', can),
			'ask saves for now',
		);
		const throws = {
			canShare: () => {
				throw new TypeError('no');
			},
		};
		assert.false(shouldShare(file, 'share', throws));
	});

	test('copy feedback reads output.copyFeedback', function (assert) {
		assert.true(copyFeedback());
		setSetting('output.copyFeedback', false);
		assert.false(copyFeedback());
	});
});
