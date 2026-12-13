import { module, test } from 'qunit';
import { render } from '@ember/test-helpers';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import AppSidebar from 'delphitools-v2/components/app-sidebar';
import { featuredTools, toolCategories } from 'delphitools-v2/lib/tools';

module('Property | fix app-sidebar', function (hooks) {
	setupRenderingTest(hooks);

	test('a7d2c2b5 the category lists repeat no page row and no tool', async function (assert) {
		(
			this.owner as unknown as { setupRouter(): void }
		).setupRouter();
		await render(<template><AppSidebar /></template>);
		const hrefs = [
			...document.querySelectorAll<HTMLAnchorElement>(
				'#ember-testing a[href^="/"]',
			),
		].map((a) => a.getAttribute('href')!);
		const hits = featuredTools.map((t) => t.href).join('\n');
		const at = hrefs.findIndex(
			(_, i) =>
				hrefs
					.slice(i, i + featuredTools.length)
					.join('\n') === hits,
		);
		assert.true(at > 0, 'Greatest Hits follow the page rows');
		const pages = new Set(hrefs.slice(0, at));
		const listed = hrefs.slice(at + featuredTools.length);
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
