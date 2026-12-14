import { module, test } from 'qunit';
import {
	getSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import {
	addUnitFavourite,
	hasUnitFavourite,
	removeUnitFavourite,
	unitFavouriteId,
} from 'delphitools-v2/lib/unit-favourites';

const metres = { category: 'Length', from: 'm', to: 'ft' };
const celsius = { category: 'Temperature', from: '°C', to: '°F' };

module('Unit | lib | unit-favourites', function (hooks) {
	hooks.beforeEach(function () {
		useStorageForTests(null);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('add, has and remove keep the setting in pin order', function (assert) {
		assert.false(hasUnitFavourite(metres));
		addUnitFavourite(metres);
		addUnitFavourite(celsius);
		addUnitFavourite(metres);
		assert.true(hasUnitFavourite(metres));
		assert.deepEqual(getSetting('tools.unitFavourites'), [
			'Length:m>ft',
			'Temperature:°C>°F',
		]);
		removeUnitFavourite(metres);
		assert.false(hasUnitFavourite(metres));
		assert.deepEqual(getSetting('tools.unitFavourites'), [
			unitFavouriteId(celsius),
		]);
	});

	test('direction counts', function (assert) {
		addUnitFavourite(metres);
		assert.false(
			hasUnitFavourite({
				category: 'Length',
				from: 'ft',
				to: 'm',
			}),
		);
	});
});
