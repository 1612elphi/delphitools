import { module, test } from 'qunit';
import {
	listPalettes,
	removePalette,
	renamePalette,
	savePalette,
} from 'delphitools-v2/lib/saved-palettes';
import { useStorageForTests } from 'delphitools-v2/lib/settings/store';

module('Unit | lib | saved-palettes', function (hooks) {
	hooks.beforeEach(function () {
		useStorageForTests(null);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('save, replace, rename, remove', function (assert) {
		assert.deepEqual(listPalettes(), []);
		savePalette('Sea', ['#003366', '#66ccff']);
		savePalette('Sand', ['#c2b280']);
		savePalette('Sea', ['#001122']);
		assert.deepEqual(listPalettes(), [
			{ name: 'Sea', colours: ['#001122'] },
			{ name: 'Sand', colours: ['#c2b280'] },
		]);
		assert.false(renamePalette('Sea', 'Sand'), 'taken name');
		assert.false(renamePalette('Lake', 'Pond'), 'missing palette');
		assert.true(renamePalette('Sea', 'Ocean'));
		removePalette('Sand');
		assert.deepEqual(listPalettes(), [
			{ name: 'Ocean', colours: ['#001122'] },
		]);
	});
});
