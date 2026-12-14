import { module, test } from 'qunit';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import { click, render } from '@ember/test-helpers';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import ContrastChecker from 'delphitools-v2/components/tools/contrast-checker';

const text = (selector: string) =>
	[...document.querySelectorAll(selector)].map(
		(el) => el.textContent?.trim() ?? '',
	);

module('Integration | Tool | contrast-checker APCA', function (hooks) {
	setupRenderingTest(hooks);

	hooks.beforeEach(function () {
		// null storage keeps values in memory only
		useStorageForTests(null);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('WCAG by default', async function (assert) {
		await render(<template><ContrastChecker /></template>);
		assert.dom('.contrast-scale meter').exists();
		assert.dom('.contrast-lamps').exists();
		assert.dom('.contrast-apca').doesNotExist();
		assert.deepEqual(
			text('.contrast-suggestion-detail').map(
				(d) => d.split(' · ')[0],
			),
			['AA', 'AAA', 'AA', 'AAA'],
		);
	});

	test('APCA readout, lamps, swap and suggestions', async function (assert) {
		setSetting('colour.contrastMethod', 'apca');
		await render(<template><ContrastChecker /></template>);
		assert.dom('.contrast-scale').doesNotExist();
		assert.dom('.contrast-lamps').doesNotExist();
		// #EAEAEA on #1A1A2E: light on dark, negative Lc
		const lc = text('.contrast-apca-lc')[0]!;
		assert.true(lc.startsWith('Lc −'), lc);
		assert.dom('.contrast-apca-figures').includesText('14.17:1');
		const value = Number(
			document
				.querySelector('.contrast-apca meter')!
				.getAttribute('value'),
		);
		const lit = text(
			'.contrast-apca-use.contrast-lamp--lit .contrast-apca-use-name',
		);
		const expected = [
			['Body text', 75],
			['Large text', 60],
			['Controls', 45],
			['Decoration', 30],
		]
			.filter(([, at]) => value >= (at as number))
			.map(([name]) => name);
		assert.deepEqual(lit, expected);
		await click('.contrast-apca-swap');
		const swapped = text('.contrast-apca-lc')[0]!;
		assert.true(/^Lc \d/.test(swapped), swapped);
		assert.deepEqual(
			text('.contrast-suggestion-detail').map(
				(d) => d.split(' · ')[0],
			),
			['Lc 75', 'Lc 90', 'Lc 75', 'Lc 90'],
		);
	});
});
