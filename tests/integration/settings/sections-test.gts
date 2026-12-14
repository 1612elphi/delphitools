import { module, test } from 'qunit';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import {
	click,
	render,
	settled,
	triggerEvent,
	waitUntil,
} from '@ember/test-helpers';
import { SettingsDraft } from 'delphitools-v2/components/settings/draft';
import PrivacySection from 'delphitools-v2/components/settings/sections/privacy';
import ToolsSection, {
	SavedSignaturesView,
} from 'delphitools-v2/components/settings/sections/tools';
import {
	addSignature,
	removeSignature,
	signatures,
} from 'delphitools-v2/lib/errata/signatures';
import {
	getSetting,
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';

const buttons = (root: string) => [
	...document.querySelectorAll<HTMLElement>(`${root} button`),
];

const button = (text: string, root = 'body') =>
	buttons(root).find(
		(el) =>
			el.textContent?.trim() === text ||
			el.getAttribute('aria-label') === text,
	)!;

const dialog = () => document.querySelector<HTMLDialogElement>('dialog[open]');

const confirmButton = (text: string) => button(text, 'dialog[open]');

const closed = () => waitUntil(() => !dialog(), { timeout: 2000 });

module('Integration | settings | sections', function (hooks) {
	setupRenderingTest(hooks);

	const ctx = {} as { draft: SettingsDraft };

	hooks.beforeEach(function () {
		useStorageForTests(null);
		ctx.draft = new SettingsDraft(
			this.owner.lookup('service:settings'),
		);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	for (const [action, verb] of [
		['Reset settings', 'Reset'],
		['Clear everything', 'Clear'],
	] as const)
		test(`${action}: cancel keeps settings, confirm clears them`, async function (assert) {
			setSetting('tools.jsonIndent', '4');
			ctx.draft.set('appearance.mode', 'dark');
			await render(
				<template>
					<PrivacySection @draft={{ctx.draft}} />
				</template>,
			);
			await click(button(action));
			assert.dom('dialog[open]').includesText(action);
			await click(confirmButton('Cancel'));
			await closed();
			assert.strictEqual(getSetting('tools.jsonIndent'), '4');
			assert.true(ctx.draft.dirty, 'draft kept on cancel');

			await click(button(action));
			await click(confirmButton(verb));
			await closed();
			await settled();
			assert.strictEqual(getSetting('tools.jsonIndent'), '2');
			assert.false(ctx.draft.dirty, 'draft discarded');
		});

	test('Clear favourites asks first', async function (assert) {
		setSetting('drawer.favourites', ['qr-genny', 'json-formatter']);
		await render(
			<template>
				<PrivacySection @draft={{ctx.draft}} />
			</template>,
		);
		await click(button('Clear favourites'));
		await click(confirmButton('Cancel'));
		await closed();
		assert.strictEqual(getSetting('drawer.favourites').length, 2);
		await click(button('Clear favourites'));
		await click(confirmButton('Clear'));
		await closed();
		assert.deepEqual(getSetting('drawer.favourites'), []);
		assert.false(ctx.draft.dirty);
	});

	test('Clear model caches lists sizes, then clears', async function (assert) {
		const cache = await caches.open('transformers-cache');
		await cache.put(
			'https://huggingface.co/test-org/test-model/resolve/main/a.onnx',
			new Response('12345', {
				headers: { 'content-length': '5' },
			}),
		);
		try {
			await render(
				<template>
					<PrivacySection @draft={{ctx.draft}} />
				</template>,
			);
			await click(button('Clear model caches'));
			await waitUntil(dialog);
			assert.dom('dialog[open]')
				.includesText('test-org/test-model')
				.includesText('5 B');
			await click(confirmButton('Cancel'));
			await closed();
			assert.true(await caches.has('transformers-cache'));
			await click(button('Clear model caches'));
			await waitUntil(dialog);
			await click(confirmButton('Clear'));
			await closed();
			await waitUntil(
				async () =>
					!(await caches.has(
						'transformers-cache',
					)),
			);
			assert.false(await caches.has('transformers-cache'));
		} finally {
			await caches.delete('transformers-cache');
		}
	});

	test('export and import round trip, dropped ids reported', async function (assert) {
		setSetting('tools.jsonIndent', 'tab');
		setSetting('appearance.mode', 'light');
		let blob: Blob | undefined;
		const createObjectURL = Object.getOwnPropertyDescriptor(
			URL,
			'createObjectURL',
		)!;
		// no download: the anchor's own click does nothing
		Object.defineProperty(HTMLAnchorElement.prototype, 'click', {
			configurable: true,
			value: () => undefined,
		});
		Object.defineProperty(URL, 'createObjectURL', {
			configurable: true,
			value: (b: Blob) => {
				blob = b;
				return 'blob:test';
			},
		});
		try {
			await render(
				<template>
					<PrivacySection @draft={{ctx.draft}} />
				</template>,
			);
			await click(button('Export settings'));
		} finally {
			delete (
				HTMLAnchorElement.prototype as {
					click?: unknown;
				}
			).click;
			Object.defineProperty(
				URL,
				'createObjectURL',
				createObjectURL,
			);
		}
		const text = await blob!.text();
		const parsed = JSON.parse(text) as {
			values: Record<string, unknown>;
		};
		assert.strictEqual(parsed.values['tools.jsonIndent'], 'tab');

		setSetting('tools.jsonIndent', '2');
		setSetting('appearance.mode', 'dark');
		parsed.values['tools.gone'] = 1;
		const file = new File(
			[JSON.stringify(parsed)],
			'settings.json',
			{
				type: 'application/json',
			},
		);
		await triggerEvent('input[type=file]', 'change', {
			files: [file],
		});
		await waitUntil(() =>
			document.querySelector('.dt-set-imported'),
		);
		assert.strictEqual(getSetting('tools.jsonIndent'), 'tab');
		assert.strictEqual(getSetting('appearance.mode'), 'light');
		assert.dom('.dt-set-imported').includesText('tools.gone');
	});

	test('Scan settings opens the scanner pane', async function (assert) {
		const panes = this.owner.lookup('service:panes');
		await render(
			<template>
				<PrivacySection @draft={{ctx.draft}} />
			</template>,
		);
		await click(button('Scan settings'));
		assert.true(panes.scanner);
	});

	test('Settings QR shows a code with its version', async function (assert) {
		await render(
			<template>
				<PrivacySection @draft={{ctx.draft}} />
			</template>,
		);
		await click(button('Settings QR'));
		await waitUntil(() =>
			document.querySelector('.dt-set-qr-code svg'),
		);
		assert.dom('.dt-set-qr-version').hasText(/^Version \d+$/);
		await click(confirmButton('Done'));
		await closed();
	});

	test('turning Remember inputs off forgets stored inputs on apply', async function (assert) {
		const prior = localStorage.getItem('ls-allowed');
		localStorage.setItem('ls-allowed', 'true');
		localStorage.setItem('dt:input:test-tool', 'kept until apply');
		try {
			await render(
				<template>
					<PrivacySection @draft={{ctx.draft}} />
				</template>,
			);
			ctx.draft.set('privacy.rememberInputs', false);
			assert.notStrictEqual(
				localStorage.getItem('dt:input:test-tool'),
				null,
				'a draft change forgets nothing',
			);
			ctx.draft.apply();
			assert.strictEqual(
				localStorage.getItem('dt:input:test-tool'),
				null,
			);
		} finally {
			localStorage.removeItem('dt:input:test-tool');
			if (prior === null)
				localStorage.removeItem('ls-allowed');
			else localStorage.setItem('ls-allowed', prior);
		}
	});

	test('tools: a picked model is a draft value, nothing downloads', async function (assert) {
		const fetched: string[] = [];
		const fetch_ = Object.getOwnPropertyDescriptor(
			window,
			'fetch',
		)!;
		const real = window.fetch.bind(window);
		window.fetch = (
			input: RequestInfo | URL,
			init?: RequestInit,
		) => {
			fetched.push(
				input instanceof Request
					? input.url
					: input.toString(),
			);
			return real(input, init);
		};
		try {
			await render(
				<template>
					<ToolsSection @draft={{ctx.draft}} />
				</template>,
			);
			await click(button('Experimental'));
			assert.strictEqual(
				ctx.draft.get('tools.whisperModel'),
				'accurate',
			);
			assert.strictEqual(
				getSetting('tools.whisperModel'),
				'reasonable',
			);
			ctx.draft.apply();
			await settled();
			assert.deepEqual(
				fetched.filter((u) =>
					/huggingface|onnx/.test(u),
				),
				[],
			);
		} finally {
			Object.defineProperty(window, 'fetch', fetch_);
		}
	});

	test('tools: deleting a signature asks first', async function (assert) {
		const sig = 'data:image/png;base64,iVBORw0KGgo=';
		addSignature(sig);
		try {
			await render(
				<template>
					<SavedSignaturesView
						@draft={{ctx.draft}}
					/>
				</template>,
			);
			assert.dom('.dt-set-signature').exists({ count: 1 });
			await click(button('Delete'));
			await click(confirmButton('Cancel'));
			await closed();
			assert.true(signatures.get().includes(sig));
			await click(button('Delete'));
			await click(confirmButton('Delete'));
			await closed();
			assert.false(signatures.get().includes(sig));
		} finally {
			removeSignature(sig);
		}
	});
});
