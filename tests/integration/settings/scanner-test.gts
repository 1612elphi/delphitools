import { module, test } from 'qunit';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import { click, render, waitUntil } from '@ember/test-helpers';
import SettingsScanner from 'delphitools-v2/components/settings-scanner';
import { settingsPayload } from 'delphitools-v2/lib/settings-qr';
import {
	getSetting,
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';

const button = (text: string) =>
	[...document.querySelectorAll<HTMLElement>('.dt-scan button')].find(
		(el) =>
			el.textContent?.trim() === text ||
			el.getAttribute('aria-label') === text,
	)!;

const state = () =>
	document.querySelector('.dt-scan')?.getAttribute('data-state');

const until = (want: string) =>
	waitUntil(() => state() === want, { timeout: 3000 });

/** a real MediaStream from a canvas, so the video gets a size and tracks can end */
function fakeCamera(): {
	camera: () => Promise<MediaStream>;
	tracks: MediaStreamTrack[];
} {
	const tracks: MediaStreamTrack[] = [];
	return {
		tracks,
		camera: () => {
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 48;
			const ctx = canvas.getContext('2d')!;
			const stream = canvas.captureStream(30);
			const paint = () => {
				ctx.fillStyle = `hsl(${Math.random() * 360} 50% 50%)`;
				ctx.fillRect(0, 0, 64, 48);
				if (stream.active) requestAnimationFrame(paint);
			};
			paint();
			tracks.push(...stream.getTracks());
			return Promise.resolve(stream);
		},
	};
}

const ended = (tracks: MediaStreamTrack[]) =>
	tracks.length > 0 && tracks.every((t) => t.readyState === 'ended');

module('Integration | settings | scanner', function (hooks) {
	setupRenderingTest(hooks);

	let payload: string;
	const exported = JSON.stringify({
		v: 1,
		values: {
			'appearance.mode': 'dark',
			'colour.hexCase': 'upper',
			'tools.jsonIndent': '4',
			'tools.angleUnit': 'rad',
		},
	});

	hooks.beforeEach(async function () {
		useStorageForTests(null);
		payload = await settingsPayload(exported);
		const panes = this.owner.lookup('service:panes');
		panes.open('scanner');
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('scanning, found, cancel, found again, import', async function (assert) {
		const { camera, tracks } = fakeCamera();
		let calls = 0;
		let inView = true;
		// two empty frames and an unrelated QR before the settings one
		const detect = (): Promise<string[]> => {
			calls += 1;
			if (calls < 3 || !inView) return Promise.resolve([]);
			return Promise.resolve([
				'https://example.com',
				payload,
			]);
		};
		const panes = this.owner.lookup('service:panes');
		await render(
			<template>
				<SettingsScanner
					@detect={{detect}}
					@camera={{camera}}
				/>
			</template>,
		);
		await until('found');
		assert.true(calls >= 3, 'empty frames skipped');
		assert.dom('.dt-scan-area').exists({ count: 3 });
		assert.dom('.dt-scan-panel')
			.includesText('4 values')
			.includesText('Appearance')
			.includesText('Tools');
		assert.false(ended(tracks), 'camera runs while found');

		inView = false;
		await click(button('Cancel'));
		assert.strictEqual(state(), 'scanning');
		inView = true;
		await until('found');

		await click(button('Import'));
		assert.strictEqual(getSetting('appearance.mode'), 'dark');
		assert.strictEqual(getSetting('tools.jsonIndent'), '4');
		assert.true(ended(tracks), 'camera released on import');
		await waitUntil(() => !panes.scanner, { timeout: 2000 });
		assert.false(panes.scanner, 'pane closed');
	});

	test('import replaces the settings', async function (assert) {
		setSetting('output.paperSize', 'letter');
		const { camera } = fakeCamera();
		const detect = () => Promise.resolve([payload]);
		await render(
			<template>
				<SettingsScanner
					@detect={{detect}}
					@camera={{camera}}
				/>
			</template>,
		);
		await until('found');
		await click(button('Import'));
		assert.strictEqual(getSetting('output.paperSize'), 'a4');
	});

	test('close releases the camera and closes the pane', async function (assert) {
		const { camera, tracks } = fakeCamera();
		const detect = () => Promise.resolve([]);
		const panes = this.owner.lookup('service:panes');
		await render(
			<template>
				<SettingsScanner
					@detect={{detect}}
					@camera={{camera}}
				/>
			</template>,
		);
		await until('scanning');
		assert.false(ended(tracks));
		await click(button('Close'));
		assert.true(ended(tracks), 'tracks ended');
		await waitUntil(() => !panes.scanner, { timeout: 2000 });
		assert.false(panes.scanner);
	});

	test('a hidden tab releases the camera, a visible one restarts it', async function (assert) {
		const { camera, tracks } = fakeCamera();
		const detect = () => Promise.resolve([]);
		await render(
			<template>
				<SettingsScanner
					@detect={{detect}}
					@camera={{camera}}
				/>
			</template>,
		);
		await until('scanning');
		const hidden = Object.getOwnPropertyDescriptor(
			Document.prototype,
			'hidden',
		)!;
		try {
			Object.defineProperty(document, 'hidden', {
				configurable: true,
				get: () => true,
			});
			document.dispatchEvent(new Event('visibilitychange'));
			assert.true(ended(tracks), 'released when hidden');
			Object.defineProperty(document, 'hidden', {
				configurable: true,
				get: () => false,
			});
			document.dispatchEvent(new Event('visibilitychange'));
			await waitUntil(() => tracks.length === 2, {
				timeout: 2000,
			});
			await until('scanning');
			assert.strictEqual(tracks[1]!.readyState, 'live');
		} finally {
			delete (document as { hidden?: boolean }).hidden;
			Object.defineProperty(
				Document.prototype,
				'hidden',
				hidden,
			);
		}
	});

	test('a refused camera shows no camera; retry scans', async function (assert) {
		const { camera: working, tracks } = fakeCamera();
		let refuse = true;
		const camera = () =>
			refuse
				? Promise.reject(
						new DOMException(
							'no',
							'NotAllowedError',
						),
					)
				: working();
		const detect = () => Promise.resolve([]);
		await render(
			<template>
				<SettingsScanner
					@detect={{detect}}
					@camera={{camera}}
				/>
			</template>,
		);
		await until('error');
		assert.dom('.dt-scan-view--error').includesText('No camera');
		assert.dom('.dt-scan-video').doesNotExist();
		refuse = false;
		await click(button('Retry'));
		await until('scanning');
		assert.strictEqual(tracks.length, 1);
	});

	test('unmounting releases the camera', async function (assert) {
		const { camera, tracks } = fakeCamera();
		const detect = () => Promise.resolve([]);
		const panes = this.owner.lookup('service:panes');
		await render(
			<template>
				{{#if panes.scanner}}
					<SettingsScanner
						@detect={{detect}}
						@camera={{camera}}
					/>
				{{/if}}
			</template>,
		);
		await until('scanning');
		panes.close('scanner');
		await waitUntil(() => !document.querySelector('.dt-scan'));
		assert.true(ended(tracks));
	});
});
