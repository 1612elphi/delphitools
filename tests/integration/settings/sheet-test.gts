import { module, test } from 'qunit';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import {
	click,
	find,
	findAll,
	render,
	settled,
	triggerKeyEvent,
	waitUntil,
} from '@ember/test-helpers';
import { ALLOWED_KEY } from 'delphitools-v2/lib/local-storage';
import {
	getSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import { homeCategories } from 'delphitools-v2/lib/tools';
import SettingsSheet from 'delphitools-v2/components/settings/sheet';
import type PanesService from 'delphitools-v2/services/panes';

class MemoryStorage implements Storage {
	map = new Map<string, string>([[ALLOWED_KEY, 'true']]);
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

const tab = (name: string) =>
	findAll('[role="tab"]').find((t) => t.textContent?.trim() === name)!;

const rowSwitch = (title: string) =>
	findAll('.canon-row')
		.find(
			(r) =>
				r
					.querySelector('.canon-row-title')
					?.textContent?.trim() === title,
		)!
		.querySelector<HTMLInputElement>('[role="switch"]')!;

const button = (text: string) =>
	findAll('button').find(
		(b) =>
			(
				b.querySelector('.dt-set-go-title') ?? b
			).textContent?.trim() === text,
	)!;

const closedSheet = () => waitUntil(() => !find('dialog.dt-set[open]'));

module('Integration | settings | sheet', function (hooks) {
	setupRenderingTest(hooks);

	let panes: PanesService;

	hooks.beforeEach(function () {
		useStorageForTests(new MemoryStorage());
		panes = this.owner.lookup('service:panes');
		panes.open('settings');
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('tabs switch the panel; arrow keys move the choice', async function (assert) {
		await render(<template><SettingsSheet /></template>);
		assert.dom(tab('Appearance')).hasAttribute(
			'aria-selected',
			'true',
		);
		assert.dom('[role="tabpanel"]').includesText('Seasonal flair');

		await click(tab('Colour'));
		assert.dom(tab('Colour')).hasAttribute('aria-selected', 'true');
		assert.dom('[role="tabpanel"]').includesText(
			'Primary notation',
		);
		assert.dom('[role="tabpanel"]').hasAttribute(
			'aria-labelledby',
			tab('Colour').id,
		);

		await triggerKeyEvent(tab('Colour'), 'keydown', 'ArrowRight');
		assert.dom(tab('Output')).hasAttribute('aria-selected', 'true');
		assert.dom(tab('Output')).isFocused();
		assert.dom(tab('Output')).hasAttribute('tabindex', '0');
		assert.dom(tab('Colour')).hasAttribute('tabindex', '-1');
	});

	test('a back-row tab brings its row to the front', async function (assert) {
		const rowOf = (name: string) => tab(name).parentElement!;
		await render(<template><SettingsSheet /></template>);
		assert.dom(rowOf('System')).hasClass('is-back');
		assert.dom(rowOf('Appearance')).doesNotHaveClass('is-back');

		await click(tab('System'));
		assert.dom(rowOf('System')).doesNotHaveClass('is-back');
		assert.dom(rowOf('Appearance')).hasClass('is-back');
		assert.dom('[role="tabpanel"]').includesText(
			'Keep screen awake',
		);
	});

	test('a change applies at once; Cancel restores it and closes', async function (assert) {
		await render(<template><SettingsSheet /></template>);
		assert.notOk(
			findAll('button').some(
				(b) => b.textContent?.trim() === 'Apply',
			),
			'no Apply button',
		);
		await click(rowSwitch('Hide hero art'));
		assert.true(getSetting('appearance.hideHeroArt'), 'live');
		await click(button('Cancel'));
		await closedSheet();
		assert.false(getSetting('appearance.hideHeroArt'));
		assert.false(panes.settings);
	});

	test('Remember inputs off forgets stored inputs on OK, not on Cancel', async function (assert) {
		localStorage.setItem('dt:input:test-tool', 'kept');
		const prior = localStorage.getItem('ls-allowed');
		localStorage.setItem('ls-allowed', 'true');
		try {
			await render(<template><SettingsSheet /></template>);
			await click(tab('Privacy & data'));
			await click(rowSwitch('Remember inputs'));
			assert.false(getSetting('privacy.rememberInputs'));
			assert.strictEqual(
				localStorage.getItem('dt:input:test-tool'),
				'kept',
				'not before OK',
			);
			await click(button('Cancel'));
			await closedSheet();
			assert.true(getSetting('privacy.rememberInputs'));
			assert.strictEqual(
				localStorage.getItem('dt:input:test-tool'),
				'kept',
				'Cancel keeps them',
			);

			panes.open('settings');
			await render(<template><SettingsSheet /></template>);
			await click(tab('Privacy & data'));
			await click(rowSwitch('Remember inputs'));
			await click(button('OK'));
			await closedSheet();
			assert.strictEqual(
				localStorage.getItem('dt:input:test-tool'),
				null,
				'OK forgets them',
			);
		} finally {
			localStorage.removeItem('dt:input:test-tool');
			if (prior === null)
				localStorage.removeItem('ls-allowed');
			else localStorage.setItem('ls-allowed', prior);
		}
	});

	test('OK keeps the change and closes', async function (assert) {
		await render(<template><SettingsSheet /></template>);
		await click(tab('Accessibility'));
		await click(rowSwitch('Focus ring'));
		await click(button('OK'));
		await closedSheet();
		assert.strictEqual(getSetting('a11y.focusRing'), 'always');
		assert.false(panes.settings);
	});

	test('Escape cancels', async function (assert) {
		await render(<template><SettingsSheet /></template>);
		await click(rowSwitch('Seasonal flair'));
		find('dialog.dt-set')!.dispatchEvent(
			new Event('cancel', { cancelable: true }),
		);
		await closedSheet();
		assert.true(getSetting('appearance.seasonalFlair'));
		assert.false(panes.settings);
	});

	test('a pushed sub-view goes back to its section', async function (assert) {
		const names = () =>
			findAll('.dt-set-order-label').map((n) =>
				n.textContent?.trim(),
			);
		await render(<template><SettingsSheet /></template>);
		await click(tab('Drawer & home'));
		await click(button('Category order'));
		assert.dom('.dt-set-back').isFocused();
		assert.strictEqual(names().length, homeCategories.length);
		const second = names()[1];
		await click(
			'.dt-set-order-row:nth-child(2) [aria-label="Move up"]',
		);
		assert.strictEqual(names()[0], second);
		await click('.dt-set-back');
		assert.dom('[role="tabpanel"]').includesText('Start page');
		await click(button('OK'));
		await closedSheet();
		const id = homeCategories.find((c) => c.name === second)?.id;
		assert.strictEqual(getSetting('drawer.categoryOrder')[0], id);
	});

	test('storage off shows the overlay; Enable calls enable', async function (assert) {
		useStorageForTests(null);
		const settings = this.owner.lookup('service:settings');
		let enabled = 0;
		settings.enable = () => {
			enabled += 1;
			return true;
		};
		await render(<template><SettingsSheet /></template>);
		assert.dom('.dt-set-off').exists();
		assert.dom('.dt-set-off').includesText('LocalStorage is off');
		assert.dom('.dt-set-body').hasAttribute('inert');
		await click(button('Enable LocalStorage'));
		assert.strictEqual(enabled, 1);
	});

	test('storage on: no overlay', async function (assert) {
		await render(<template><SettingsSheet /></template>);
		assert.dom('.dt-set-off').doesNotExist();
		assert.dom('.dt-set-body').doesNotHaveAttribute('inert');
	});

	test('phone: sections push in and back', async function (assert) {
		const breakpoint = this.owner.lookup('service:breakpoint');
		breakpoint.current = 'mobile';
		await render(<template><SettingsSheet /></template>);
		assert.dom('.dt-set--phone .dt-set-nav-row').exists({
			count: 9,
		});
		await click(
			findAll('.dt-set-nav-row').find((r) =>
				r.textContent?.includes('System'),
			)!,
		);
		assert.dom('.dt-set-nav').doesNotExist();
		assert.dom('.dt-set-panel').includesText('Keep screen awake');
		await click('.dt-set-back');
		assert.dom('.dt-set-nav').exists();
		await settled();
	});

	test("About: What's New opens the changelog, Thanks lists donors", async function (assert) {
		await render(<template><SettingsSheet /></template>);
		await click(tab('About'));
		assert.dom('[role="tabpanel"]').includesText('v');
		await click(button("What's New"));
		await waitUntil(() => find('dialog.dt-cl[open]'));
		assert.dom('dialog.dt-cl[open]').exists();
		assert.dom('.dt-hero-link').doesNotExist(
			'no pill when controlled',
		);
		find('dialog.dt-cl')!.dispatchEvent(
			new Event('cancel', { cancelable: true }),
		);
		await waitUntil(() => !find('dialog.dt-cl'));
		assert.dom('dialog.dt-set[open]').exists('settings stay open');

		await click(button('Thanks'));
		assert.dom('.dt-set-back').exists();
		assert.ok(findAll('a.dt-set-go[target="_blank"]').length > 0);
	});
});
