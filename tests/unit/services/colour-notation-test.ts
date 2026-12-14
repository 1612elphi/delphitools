import { module, test } from 'qunit';
import { setupTest } from 'delphitools-v2/tests/helpers';
import {
	setSetting,
	useStorageForTests,
} from 'delphitools-v2/lib/settings/store';
import type ColourNotationService from 'delphitools-v2/services/colour-notation';

const lookup = (ctx: object) =>
	(
		ctx as { owner: { lookup(n: string): ColourNotationService } }
	).owner.lookup('service:colour-notation');

module('Unit | Service | colour-notation', function (hooks) {
	setupTest(hooks);

	hooks.beforeEach(function () {
		useStorageForTests(null);
	});
	hooks.afterEach(function () {
		useStorageForTests(undefined);
	});

	test('default settings keep the input case and precision', function (assert) {
		const service = lookup(this);
		assert.strictEqual(service.format('#3B82F6'), '#3B82F6');
		assert.strictEqual(service.format('#3b82f6'), '#3b82f6');
		assert.strictEqual(
			service.formatIn('#3b82f6', 'oklch'),
			'oklch(0.6231 0.1880 259.8)',
		);
		setSetting('colour.hexCase', 'lower');
		assert.strictEqual(service.format('#3B82F6'), '#3b82f6');
	});

	test('hex case, hash and precision reach every format call', function (assert) {
		const service = lookup(this);
		setSetting('colour.hexCase', 'upper');
		setSetting('colour.hexHash', false);
		setSetting('colour.precision', 2);
		assert.strictEqual(service.format('#3b82f6'), '3B82F6');
		assert.strictEqual(
			service.formatIn('#3b82f6', 'hsl'),
			'hsl(217.22, 91.22%, 59.80%)',
		);
		assert.strictEqual(
			service.formatIn('#3b82f6', 'oklch'),
			'oklch(0.62 0.19 259.81)',
		);
		setSetting('colour.precision', 0);
		assert.strictEqual(
			service.formatIn('#3b82f6', 'rgb-decimal'),
			'rgb(0, 1, 1)',
		);
	});

	test('secondary notation', function (assert) {
		const service = lookup(this);
		assert.strictEqual(service.secondaryNotation, undefined);
		assert.strictEqual(
			service.formatSecondary('#3b82f6'),
			undefined,
		);
		setSetting('colour.secondaryNotation', 'rgb');
		assert.strictEqual(
			service.formatSecondary('#3b82f6'),
			'rgb(59, 130, 246)',
		);
	});
});
