import { module, test } from 'qunit';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import { click, render } from '@ember/test-helpers';
import FavouriteStar from 'delphitools-v2/components/favourite-star';
import { hasFavourite } from 'delphitools-v2/lib/favourites';
import { useStorageForTests } from 'delphitools-v2/lib/settings/store';
import { getToolById } from 'delphitools-v2/lib/tools';

class MemoryStorage implements Storage {
	map = new Map<string, string>();
	get length() {
		return this.map.size;
	}
	key(i: number) {
		return [...this.map.keys()][i] ?? null;
	}
	getItem(key: string) {
		return this.map.get(key) ?? null;
	}
	setItem(key: string, value: string) {
		this.map.set(key, String(value));
	}
	removeItem(key: string) {
		this.map.delete(key);
	}
	clear() {
		this.map.clear();
	}
}

module('Integration | Component | favourite-star', function (hooks) {
	setupRenderingTest(hooks);

	hooks.beforeEach(function () {
		const storage = new MemoryStorage();
		storage.setItem('ls-allowed', 'true');
		useStorageForTests(storage);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('toggles the tool as a favourite', async function (assert) {
		const tool = getToolById('qr-genny')!;
		await render(
			<template><FavouriteStar @tool={{tool}} /></template>,
		);

		assert.dom('.dt-star')
			.hasAttribute('aria-pressed', 'false')
			.hasAttribute('aria-label', `Star ${tool.name}`)
			.doesNotHaveClass('is-on');

		await click('.dt-star');
		assert.true(hasFavourite('qr-genny'));
		assert.dom('.dt-star')
			.hasAttribute('aria-pressed', 'true')
			.hasAttribute('aria-label', `Unstar ${tool.name}`)
			.hasClass('is-on');

		await click('.dt-star');
		assert.false(hasFavourite('qr-genny'));
		assert.dom('.dt-star').hasAttribute('aria-pressed', 'false');
	});
});
