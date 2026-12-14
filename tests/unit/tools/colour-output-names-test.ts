import { module, test } from 'qunit';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import { simulationName } from 'delphitools-v2/components/tools/colorblind-sim';
import { paletteImageName } from 'delphitools-v2/components/tools/palette-extractor';

module('Unit | Tool | colour output file names', function (hooks) {
	hooks.beforeEach(() => useStorageForTests(null));
	hooks.afterEach(() => useStorageForTests(undefined));

	test('suffix names are unchanged', function (assert) {
		assert.strictEqual(
			simulationName('photo.jpg', 'deuteranopia'),
			'photo-deuteranopia.png',
		);
		assert.strictEqual(
			paletteImageName('photo'),
			'photo-palette.png',
		);
	});

	test('original names drop the suffix', function (assert) {
		setSetting('output.fileNames', 'original');
		assert.strictEqual(
			simulationName('photo.jpg', 'deuteranopia'),
			'photo.png',
		);
		assert.strictEqual(paletteImageName('photo'), 'photo.png');
	});
});
