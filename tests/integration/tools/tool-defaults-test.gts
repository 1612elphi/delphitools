import { module, test } from 'qunit';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import { render } from '@ember/test-helpers';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import { SCHEMA } from 'delphitools-v2/lib/settings/schema';
import GraphCalc from 'delphitools-v2/components/tools/graph-calc';
import AutoSubtitle from 'delphitools-v2/components/tools/auto-subtitle';
import JsonFormatter from 'delphitools-v2/components/tools/json-formatter';
import LargeType from 'delphitools-v2/components/tools/large-type';
import PasswordGenny from 'delphitools-v2/components/tools/password-genny';
import QrGenny from 'delphitools-v2/components/tools/qr-genny';
import SciCalc from 'delphitools-v2/components/tools/sci-calc';
import TimecodeCalc from 'delphitools-v2/components/tools/timecode-calc';

const checked = (group: string) =>
	document
		.querySelector(`[aria-label="${group}"] [aria-checked="true"]`)
		?.textContent?.trim();

module('Integration | Tool | starts from settings', function (hooks) {
	setupRenderingTest(hooks);

	hooks.beforeEach(function () {
		// null storage keeps values in memory only
		useStorageForTests(null);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('json-formatter indent', async function (assert) {
		await render(<template><JsonFormatter /></template>);
		assert.strictEqual(checked('Indent'), '2 spaces');
		setSetting('tools.jsonIndent', 'tab');
		await render(<template><JsonFormatter /></template>);
		assert.strictEqual(checked('Indent'), 'Tabs');
	});

	test('timecode-calc frame rate', async function (assert) {
		const placeholder = () =>
			document.querySelector<HTMLInputElement>('.tcc-field')
				?.placeholder;
		await render(<template><TimecodeCalc /></template>);
		assert.strictEqual(placeholder(), '00:00:00;00');
		setSetting('tools.timecodeFps', '25');
		await render(<template><TimecodeCalc /></template>);
		assert.strictEqual(placeholder(), '00:00:00:00');
	});

	test('large-type theme, clamped to the last theme', async function (assert) {
		const chosen = () =>
			[...document.querySelectorAll('.lt-swatch')].findIndex(
				(swatch) =>
					swatch.getAttribute('aria-checked') ===
					'true',
			);
		await render(<template><LargeType /></template>);
		assert.strictEqual(chosen(), 0);
		setSetting('tools.largeTypeTheme', 2);
		await render(<template><LargeType /></template>);
		assert.strictEqual(chosen(), 2);
		setSetting('tools.largeTypeTheme', 99);
		await render(<template><LargeType /></template>);
		assert.strictEqual(
			chosen(),
			document.querySelectorAll('.lt-swatch').length - 1,
		);
	});

	test('password-genny defaults', async function (assert) {
		const first = () =>
			document.querySelector('.pw-row')?.textContent ?? '';
		await render(<template><PasswordGenny /></template>);
		assert.strictEqual(checked('Mode'), 'Password');
		setSetting('tools.passwordDefaults', {
			...SCHEMA['tools.passwordDefaults'].default,
			phrase: true,
			separator: '.',
		});
		await render(<template><PasswordGenny /></template>);
		assert.strictEqual(checked('Mode'), 'Passphrase');
		assert.strictEqual(checked('Separator'), '.');
		setSetting('tools.passwordDefaults', {
			...SCHEMA['tools.passwordDefaults'].default,
			length: 24,
			uppercase: false,
			digits: false,
			symbols: false,
		});
		await render(<template><PasswordGenny /></template>);
		assert.true(/(^|[^a-z])[a-z]{24}($|[^a-z])/.test(first()));
	});

	test('password-genny keeps the classes when the setting has none', async function (assert) {
		setSetting('tools.passwordDefaults', {
			...SCHEMA['tools.passwordDefaults'].default,
			lowercase: false,
			uppercase: false,
			digits: false,
			symbols: false,
		});
		await render(<template><PasswordGenny /></template>);
		assert.dom('.pw-row').exists();
	});

	test('sci-calc angle unit', async function (assert) {
		const mode = () =>
			document
				.querySelector(
					'.sci-modes .canon-button--filled',
				)
				?.textContent?.trim();
		await render(<template><SciCalc /></template>);
		assert.strictEqual(mode(), 'DEG');
		setSetting('tools.angleUnit', 'auto');
		await render(<template><SciCalc /></template>);
		assert.strictEqual(mode(), 'DEG');
		setSetting('tools.angleUnit', 'rad');
		await render(<template><SciCalc /></template>);
		assert.strictEqual(mode(), 'RAD');
	});

	test('graph-calc angle unit', async function (assert) {
		const mode = () =>
			document
				.querySelector(
					'.graph-angles .canon-button--filled',
				)
				?.textContent?.trim();
		await render(<template><GraphCalc /></template>);
		assert.strictEqual(mode(), 'RAD');
		setSetting('tools.angleUnit', 'auto');
		await render(<template><GraphCalc /></template>);
		assert.strictEqual(mode(), 'RAD');
		setSetting('tools.angleUnit', 'rad');
		await render(<template><GraphCalc /></template>);
		assert.strictEqual(mode(), 'RAD');
		setSetting('tools.angleUnit', 'deg');
		await render(<template><GraphCalc /></template>);
		assert.strictEqual(mode(), 'DEG');
	});

	test('qr-genny style', async function (assert) {
		const pressed = (group: string) =>
			document
				.querySelector(
					`[aria-label="${group}"] [aria-pressed="true"] .qr-swatch-title`,
				)
				?.textContent?.trim();
		await render(<template><QrGenny /></template>);
		assert.deepEqual(
			[pressed('Dots'), pressed('Eyes'), pressed('Pupils')],
			['Boxy', 'Boxy', 'Square'],
		);
		setSetting('tools.qrStyle', {
			dotType: 'dots',
			cornerSquareType: 'dot',
			cornerDotType: 'leaf',
		});
		await render(<template><QrGenny /></template>);
		assert.deepEqual(
			[pressed('Dots'), pressed('Eyes'), pressed('Pupils')],
			['Braille', 'Circular', 'Leaf'],
		);
	});

	test('qr-genny ignores a stored style with any unknown type', async function (assert) {
		const raw = JSON.stringify({
			v: 1,
			values: {
				'tools.qrStyle': {
					dotType: 'dots',
					cornerSquareType: 'dot',
					cornerDotType: 'nonsense',
				},
			},
		});
		const map = new Map([['dt:settings', raw]]);
		useStorageForTests({
			get length() {
				return map.size;
			},
			key: (i: number) => [...map.keys()][i] ?? null,
			getItem: (k: string) => map.get(k) ?? null,
			setItem: (k: string, v: string) => void map.set(k, v),
			removeItem: (k: string) => void map.delete(k),
			clear: () => map.clear(),
		});
		await render(<template><QrGenny /></template>);
		assert.deepEqual(
			['Dots', 'Eyes', 'Pupils'].map((group) =>
				document
					.querySelector(
						`[aria-label="${group}"] [aria-pressed="true"] .qr-swatch-title`,
					)
					?.textContent?.trim(),
			),
			['Boxy', 'Boxy', 'Square'],
		);
	});

	test('auto-subtitle model and format', async function (assert) {
		await render(<template><AutoSubtitle /></template>);
		assert.deepEqual(
			[checked('Model'), checked('Format')],
			['Decent', 'SRT'],
		);
		setSetting('tools.whisperModel', 'fast');
		setSetting('tools.subtitleFormat', 'vtt');
		await render(<template><AutoSubtitle /></template>);
		assert.deepEqual(
			[checked('Model'), checked('Format')],
			['Rough', 'VTT'],
		);
	});

	test('auto-subtitle asks before a stored accurate model', async function (assert) {
		setSetting('tools.whisperModel', 'accurate');
		await render(<template><AutoSubtitle /></template>);
		assert.dom('dialog[open].as-warning').exists();
		assert.strictEqual(checked('Model'), 'Decent');
	});
});
