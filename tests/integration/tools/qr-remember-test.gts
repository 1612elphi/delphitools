import { module, test } from 'qunit';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import { fillIn, render } from '@ember/test-helpers';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import { INPUT_PREFIX } from 'delphitools-v2/lib/settings/storage';
import QrGenny from 'delphitools-v2/components/tools/qr-genny';

const KEY = `${INPUT_PREFIX}qr-genny`;
const content = () =>
	document.querySelector<HTMLTextAreaElement>('textarea.qr-content')!
		.value;

module('Integration | Tool | qr-genny remembers content', function (hooks) {
	setupRenderingTest(hooks);

	let href: string;

	hooks.beforeEach(function () {
		useStorageForTests(null);
		localStorage.removeItem(KEY);
		href = location.href;
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
		localStorage.removeItem(KEY);
		history.replaceState(null, '', href);
	});

	test('restores the last content on open', async function (assert) {
		await render(<template><QrGenny /></template>);
		await fillIn('textarea.qr-content', 'https://example.org');
		assert.strictEqual(
			localStorage.getItem(KEY),
			'https://example.org',
		);
		await render(<template><QrGenny /></template>);
		assert.strictEqual(content(), 'https://example.org');
	});

	test('a qrText parameter wins over the stored content', async function (assert) {
		localStorage.setItem(KEY, 'stored');
		const url = new URL(href);
		url.searchParams.set('qrText', 'carried');
		history.replaceState(null, '', url);
		await render(<template><QrGenny /></template>);
		assert.strictEqual(content(), 'carried');
		assert.strictEqual(localStorage.getItem(KEY), 'stored');
	});

	test('stores and restores nothing with the setting off', async function (assert) {
		localStorage.setItem(KEY, 'stored');
		setSetting('privacy.rememberInputs', false);
		localStorage.setItem(KEY, 'stored');
		await render(<template><QrGenny /></template>);
		assert.strictEqual(content(), '');
		await fillIn('textarea.qr-content', 'typed');
		assert.strictEqual(localStorage.getItem(KEY), 'stored');
	});
});
