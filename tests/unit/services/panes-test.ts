import { module, test } from 'qunit';
import { setupTest } from 'delphitools-v2/tests/helpers';
import type PanesService from 'delphitools-v2/services/panes';

interface Ctx {
	owner: { lookup(name: string): unknown };
}

module('Unit | Service | panes', function (hooks) {
	setupTest(hooks);

	test('opening one pane closes the others', function (this: Ctx, assert) {
		const panes = this.owner.lookup(
			'service:panes',
		) as PanesService;
		panes.open('settings');
		assert.true(panes.settings);
		panes.open('shortcuts');
		assert.false(panes.settings);
		assert.true(panes.shortcuts);
		panes.close('shortcuts');
		assert.false(panes.shortcuts);
	});

	test('the scanner opens over settings', function (this: Ctx, assert) {
		const panes = this.owner.lookup(
			'service:panes',
		) as PanesService;
		panes.open('settings');
		panes.open('scanner');
		assert.true(panes.settings);
		assert.true(panes.scanner);
		panes.close('scanner');
		assert.true(panes.settings);
		panes.open('shortcuts');
		panes.open('scanner');
		assert.false(panes.shortcuts);
		assert.true(panes.scanner);
	});
});
