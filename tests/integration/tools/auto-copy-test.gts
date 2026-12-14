import { module, test } from 'qunit';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import { click, render, settled, triggerEvent } from '@ember/test-helpers';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import PxToRem from 'delphitools-v2/components/tools/px-to-rem';
import UuidGenny from 'delphitools-v2/components/tools/uuid-genny';

const button = (text: string) =>
	[...document.querySelectorAll<HTMLElement>('.canon-button')].find(
		(el) => el.textContent?.trim() === text,
	)!;

module('Integration | Tool | auto-copy', function (hooks) {
	setupRenderingTest(hooks);

	let written: string[];
	let original: PropertyDescriptor | undefined;

	hooks.beforeEach(function () {
		useStorageForTests(null);
		written = [];
		original = Object.getOwnPropertyDescriptor(
			navigator,
			'clipboard',
		);
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: {
				writeText: (text: string) => {
					written.push(text);
					return Promise.resolve();
				},
			},
		});
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
		if (original)
			Object.defineProperty(navigator, 'clipboard', original);
		else delete (navigator as { clipboard?: unknown }).clipboard;
	});

	test('off by default', async function (assert) {
		await render(<template><UuidGenny /></template>);
		await click(button('Regenerate'));
		assert.deepEqual(written, []);
	});

	test('uuid-genny copies on regenerate, not on render', async function (assert) {
		setSetting('output.autoCopy', true);
		await render(<template><UuidGenny /></template>);
		assert.deepEqual(written, []);
		await click(button('Regenerate'));
		assert.strictEqual(written.length, 1);
		assert.true(written[0]!.length >= 32);
	});

	test('px-to-rem copies on change, not on input', async function (assert) {
		setSetting('output.autoCopy', true);
		await render(<template><PxToRem /></template>);
		const field =
			document.querySelector<HTMLInputElement>(
				'.px-to-rem input',
			)!;
		field.value = '32';
		await triggerEvent(field, 'input');
		assert.deepEqual(written, []);
		await triggerEvent(field, 'change');
		await settled();
		assert.deepEqual(written, ['2rem']);
	});

	test('a refused write fails silently', async function (assert) {
		setSetting('output.autoCopy', true);
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: {
				writeText: () =>
					Promise.reject(
						new DOMException(
							'',
							'NotAllowedError',
						),
					),
			},
		});
		await render(<template><UuidGenny /></template>);
		await click(button('Regenerate'));
		assert.dom('.canon-toast').doesNotExist();
	});
});
