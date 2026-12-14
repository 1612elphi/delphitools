import { module, test } from 'qunit';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import {
	FORMATS,
	subsetName,
} from 'delphitools-v2/components/tools/font-subsetter/selection';
import { fileName as maskName } from 'delphitools-v2/components/tools/image-masker/mask';
import { fileName as matteName } from 'delphitools-v2/components/tools/matte-genny/matte';
import {
	fileName as cropName,
	instagram,
} from 'delphitools-v2/components/tools/social-cropper/crop';
import { fileName as watermarkName } from 'delphitools-v2/components/tools/watermarker/watermark';

const names = (mode?: 'original') => [
	watermarkName('photo'),
	watermarkName(''),
	maskName('photo', 'heart-1'),
	maskName(undefined, 'notch'),
	matteName('photo', 1080, 1350, mode),
	cropName('photo', instagram, instagram.ratios[3]!),
	subsetName('Inter Bold.otf', FORMATS[0], mode),
];

module('Unit | Tool | output file names', function (hooks) {
	hooks.beforeEach(() => useStorageForTests(null));
	hooks.afterEach(() => useStorageForTests(undefined));

	test('suffix names are unchanged', function (assert) {
		assert.deepEqual(names(), [
			'photo-watermarked.png',
			'image-watermarked.png',
			'photo-heart-1.png',
			'mask-notch.png',
			'photo-matte-1080x1350.png',
			'photo-instagram-1.91:1.png',
			'Inter Bold-subset.woff2',
		]);
	});

	test('original keeps the base name', function (assert) {
		setSetting('output.fileNames', 'original');
		assert.deepEqual(names('original'), [
			'photo.png',
			'image.png',
			'photo.png',
			'mask.png',
			'photo.png',
			'photo.png',
			'Inter Bold.woff2',
		]);
	});
});
