import { module, test } from 'qunit';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import { render, settled } from '@ember/test-helpers';
import { tracked } from '@glimmer/tracking';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import Job, { type JobResult } from 'delphitools-v2/components/tools/media/job';
import { IconSvg } from 'delphitools-v2/components/icon';

const Icon = <template><IconSvg @name="x" /></template>;
const noop = () => {};

class State {
	@tracked busy = true;
	@tracked failed = false;
	@tracked result: JobResult | null = null;
}

module('Integration | Tool | job notifications', function (hooks) {
	setupRenderingTest(hooks);

	let sent: unknown[];
	let original: PropertyDescriptor | undefined;

	hooks.beforeEach(function () {
		useStorageForTests(null);
		sent = [];
		original = Object.getOwnPropertyDescriptor(
			window,
			'Notification',
		);
		class FakeNotification {
			static permission = 'granted';
			onclick: (() => void) | null = null;
			constructor(
				_title: string,
				options: NotificationOptions,
			) {
				sent.push(
					(options.data as { outcome: string })
						.outcome,
				);
			}
			close() {}
		}
		Object.defineProperty(window, 'Notification', {
			configurable: true,
			writable: true,
			value: FakeNotification,
		});
		Object.defineProperty(document, 'hidden', {
			configurable: true,
			get: () => true,
		});
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
		if (original)
			Object.defineProperty(window, 'Notification', original);
		delete (document as { hidden?: boolean }).hidden;
	});

	async function finish(end: (state: State) => void) {
		const state = new State();
		await render(
			<template>
				<Job
					@title="Run"
					@icon={{Icon}}
					@failure="Failed"
					@busy={{state.busy}}
					@failed={{state.failed}}
					@result={{state.result}}
					@onRun={{noop}}
					@onSave={{noop}}
				/>
			</template>,
		);
		end(state);
		state.busy = false;
		await settled();
	}

	test('each outcome notifies once, only with the setting on', async function (assert) {
		await finish((s) => (s.result = { name: 'a', detail: 'b' }));
		assert.deepEqual(sent, [], 'setting off: nothing');

		setSetting('system.jobNotifications', true);
		await finish((s) => (s.result = { name: 'a', detail: 'b' }));
		await finish((s) => (s.failed = true));
		await finish(noop);
		assert.deepEqual(sent, ['done', 'failed', 'cancelled']);
	});
});
