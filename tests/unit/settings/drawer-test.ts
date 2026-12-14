import { ALLOWED_KEY } from 'delphitools-v2/lib/local-storage';
import { module, test } from 'qunit';
import {
	addFavourite,
	hasFavourite,
	listFavourites,
	moveFavourite,
	orderCategories,
	removeFavourite,
	toggleFavourite,
} from 'delphitools-v2/lib/favourites';
import {
	clearRecents,
	listRecents,
	pushRecent,
	recordRecent,
	startPageHref,
} from 'delphitools-v2/lib/recents';
import {
	getSetting,
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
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

module('Unit | settings | drawer', function (hooks) {
	hooks.beforeEach(function () {
		const storage = new MemoryStorage();
		storage.setItem(ALLOWED_KEY, 'true');
		useStorageForTests(storage);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('favourites add, dedupe and drop unknown ids', function (assert) {
		addFavourite('qr-genny');
		addFavourite('qr-genny');
		addFavourite('no-such-tool');
		addFavourite('regex-tester');
		assert.deepEqual(listFavourites(), [
			'qr-genny',
			'regex-tester',
		]);
		assert.true(hasFavourite('qr-genny'));

		setSetting('drawer.favourites', [
			'gone',
			'regex-tester',
			'regex-tester',
		]);
		assert.deepEqual(listFavourites(), ['regex-tester']);
	});

	test('favourites toggle, remove and move', function (assert) {
		for (const id of [
			'qr-genny',
			'regex-tester',
			'contrast-checker',
		])
			toggleFavourite(id);
		moveFavourite('contrast-checker', 0);
		assert.deepEqual(listFavourites(), [
			'contrast-checker',
			'qr-genny',
			'regex-tester',
		]);
		moveFavourite('contrast-checker', 99);
		assert.deepEqual(listFavourites(), [
			'qr-genny',
			'regex-tester',
			'contrast-checker',
		]);
		toggleFavourite('qr-genny');
		removeFavourite('regex-tester');
		assert.deepEqual(listFavourites(), ['contrast-checker']);
	});

	test('recents are most recent first, deduped and capped', function (assert) {
		assert.deepEqual(pushRecent(['a', 'b', 'c'], 'b'), [
			'b',
			'a',
			'c',
		]);
		const many = Array.from({ length: 12 }, (_, i) => `t${i}`);
		assert.strictEqual(pushRecent(many, 'x').length, 10);

		for (const id of [
			'qr-genny',
			'regex-tester',
			'qr-genny',
			'no-such-tool',
		])
			recordRecent(id);
		assert.deepEqual(listRecents(), [], 'off by default');
		setSetting('drawer.recentsCount', 5);
		assert.deepEqual(listRecents(), ['qr-genny', 'regex-tester']);

		setSetting('drawer.recentsCount', 1);
		assert.deepEqual(listRecents(), ['qr-genny']);
		clearRecents();
		assert.deepEqual(getSetting('drawer.recents'), []);
	});

	test('category order: listed first, unknown ignored, rest in place', function (assert) {
		const cats = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
		const ids = (order: string[]) =>
			orderCategories(cats, order).map((c) => c.id);
		assert.deepEqual(ids([]), ['a', 'b', 'c', 'd']);
		assert.deepEqual(ids(['c', 'zz', 'a']), ['c', 'a', 'b', 'd']);
	});

	test('start page decision', function (assert) {
		const qr = getToolById('qr-genny')!.href;
		assert.strictEqual(startPageHref('home', ['qr-genny']), null);
		assert.strictEqual(startPageHref('last', []), null);
		assert.strictEqual(startPageHref('last', ['qr-genny']), qr);
		assert.strictEqual(startPageHref('qr-genny', []), qr);
		assert.strictEqual(startPageHref('no-such-tool', []), null);
		assert.strictEqual(startPageHref('errata', []), '/errata');
	});
});
