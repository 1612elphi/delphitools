import { ALLOWED_KEY } from 'delphitools-v2/lib/local-storage';
import { module, test } from 'qunit';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import { displayAttributes } from 'delphitools-v2/services/theme';
import { keepAwake } from 'delphitools-v2/lib/wake-lock';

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

const settle = () => new Promise((r) => setTimeout(r, 0));

module('Unit | lib | system prefs', function (hooks) {
	hooks.beforeEach(function () {
		const storage = new MemoryStorage();
		storage.setItem(ALLOWED_KEY, 'true');
		useStorageForTests(storage);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('defaults set no display attribute', function (assert) {
		assert.deepEqual(
			Object.values(displayAttributes()).filter(Boolean),
			[],
		);
	});

	test('each display setting maps to its attribute', function (assert) {
		setSetting('appearance.density', 'comfortable');
		setSetting('a11y.focusRing', 'always');
		setSetting('a11y.largerTargets', true);
		setSetting('a11y.underlineLinks', true);
		setSetting('tools.codeLigatures', false);
		assert.deepEqual(displayAttributes(), {
			density: 'comfortable',
			focus: 'always',
			targets: 'large',
			links: 'underline',
			ligatures: 'off',
		});
	});

	test('wake lock: one lock for overlapping jobs, only when keepAwake', async function (assert) {
		const log: string[] = [];
		const fake = {
			request: () => {
				log.push('request');
				const sentinel =
					new EventTarget() as EventTarget & {
						release: () => Promise<void>;
					};
				sentinel.release = () => {
					log.push('release');
					return Promise.resolve();
				};
				return Promise.resolve(sentinel);
			},
		};
		Object.defineProperty(navigator, 'wakeLock', {
			value: fake,
			configurable: true,
		});
		try {
			keepAwake()();
			await settle();
			assert.deepEqual(log, [], 'setting off: no request');

			setSetting('system.keepAwake', true);
			const a = keepAwake();
			const b = keepAwake();
			await settle();
			a();
			a();
			assert.deepEqual(
				log,
				['request'],
				'one lock, still held',
			);
			b();
			assert.deepEqual(log, ['request', 'release']);
		} finally {
			delete (navigator as { wakeLock?: unknown }).wakeLock;
		}
	});
});
