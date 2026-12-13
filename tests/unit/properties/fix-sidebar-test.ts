import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { setupTest } from 'delphitools-v2/tests/helpers';
import type SidebarService from 'delphitools-v2/services/sidebar';
import type BreakpointService from 'delphitools-v2/services/breakpoint';

module('Property | fix sidebar', function (hooks) {
	setupTest(hooks);

	hooks.afterEach(function () {
		document.cookie = 'sidebar_state=; path=/; max-age=0';
	});

	test('b9e0a75f navigating closes the drawer on a phone and leaves a wide one alone', function (assert) {
		const { owner } = this as unknown as {
			owner: { lookup(name: string): unknown };
		};
		const sidebar = owner.lookup(
			'service:sidebar',
		) as SidebarService;
		const breakpoint = owner.lookup(
			'service:breakpoint',
		) as BreakpointService;
		const size = breakpoint.current;
		holds(
			assert,
			fc.property(
				fc.boolean(),
				fc.boolean(),
				fc.integer({ min: 1, max: 3 }),
				(phone, open, hops) => {
					breakpoint.current = phone
						? 'mobile'
						: 'desktop';
					sidebar.setOpen(open);
					for (let i = 0; i < hops; i++)
						sidebar.router.trigger(
							'routeDidChange',
						);
					return (
						sidebar.open ===
						(phone ? false : open)
					);
				},
			),
			50,
		);
		breakpoint.current = size;
	});

	test('c0137651 only the sidebar_state cookie itself sets the drawer, whatever its neighbours are called', function (assert) {
		const { owner } = this as unknown as {
			owner: {
				factoryFor(name: string): {
					create(): SidebarService;
				};
			};
		};
		const set = (name: string, value: string, age = '') =>
			(document.cookie = `${name}=${value}; path=/${age}`);
		holds(
			assert,
			fc.property(
				fc.uniqueArray(
					fc.tuple(
						fc.stringMatching(
							/^[a-z_]{1,6}$/,
						),
						fc.constantFrom(
							'true',
							'false',
						),
					),
					{
						selector: ([prefix]) => prefix,
						maxLength: 3,
					},
				),
				fc.option(fc.constantFrom('true', 'false'), {
					nil: undefined,
				}),
				fc.boolean(),
				(decoys, own, ownFirst) => {
					if (own !== undefined && ownFirst)
						set('sidebar_state', own);
					for (const [prefix, value] of decoys)
						set(
							`${prefix}sidebar_state`,
							value,
						);
					if (own !== undefined && !ownFirst)
						set('sidebar_state', own);
					const sidebar = owner
						.factoryFor('service:sidebar')
						.create();
					const wide = sidebar.wideOpen;
					sidebar.destroy();
					for (const [prefix] of decoys)
						set(
							`${prefix}sidebar_state`,
							'',
							'; max-age=0',
						);
					set('sidebar_state', '', '; max-age=0');
					return wide === (own !== 'false');
				},
			),
			100,
		);
	});
});
