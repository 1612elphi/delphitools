import { module, test } from 'qunit';
import { click, render } from '@ember/test-helpers';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import AppSidebar from 'delphitools-v2/components/app-sidebar';
import { toolCategories } from 'delphitools-v2/lib/tools';

const hrefsIn = (selector: string) =>
	[
		...document.querySelectorAll<HTMLAnchorElement>(
			`#ember-testing ${selector} a[href^="/"]`,
		),
	].map((a) => a.getAttribute('href')!);

module('Property | fix app-sidebar', function (hooks) {
	setupRenderingTest(hooks);

	test('a7d2c2b5 the category lists repeat no page row and no tool', async function (assert) {
		(
			this.owner as unknown as { setupRouter(): void }
		).setupRouter();
		await render(<template><AppSidebar /></template>);
		const pages = new Set(hrefsIn('.dt-nav-pane:first-child'));
		const drills = document.querySelectorAll(
			'#ember-testing .dt-nav-pane:first-child .dt-nav-drill',
		);
		assert.true(drills.length > 0, 'categories are listed');

		const listed: string[] = [];
		for (let i = 0; i < drills.length; i++) {
			await click(
				document.querySelectorAll(
					'#ember-testing .dt-nav-pane:first-child .dt-nav-drill',
				)[i]!,
			);
			listed.push(...hrefsIn('.dt-nav-pane:nth-child(2)'));
		}
		const again = listed.filter(
			(h, i) => pages.has(h) || listed.indexOf(h) !== i,
		);
		// guard is not vacuous
		assert.true(
			toolCategories.some((c) =>
				c.tools.some((t) => pages.has(t.href)),
			),
		);
		assert.deepEqual(again, [], again.join(' '));
	});
});
