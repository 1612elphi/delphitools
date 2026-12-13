import type Owner from '@ember/owner';
import Route from '@ember/routing/route';
import { service } from '@ember/service';
import type RouterService from '@ember/routing/router-service';
import type Transition from '@ember/routing/transition';
import { cleanToolIds } from 'delphitools-v2/lib/favourites';
import { recordRecent, startPageHref } from 'delphitools-v2/lib/recents';
import { getSetting } from 'delphitools-v2/lib/settings/store';
import { suites } from 'delphitools-v2/lib/tools';
import type ThemeService from 'delphitools-v2/services/theme';

export default class ApplicationRoute extends Route {
	@service declare router: RouterService;
	@service declare theme: ThemeService;

	constructor(owner: Owner) {
		super(owner);
		this.router.on('routeDidChange', this.#record);
	}

	// runs once, for the first transition only
	beforeModel(transition: Transition) {
		// bare routes never look the theme service up
		void this.theme;
		if (transition.to?.name !== 'index') return;
		const href = startPageHref(
			getSetting('drawer.startPage'),
			cleanToolIds(getSetting('drawer.recents')),
		);
		if (href) this.router.replaceWith(href);
	}

	willDestroy() {
		super.willDestroy();
		this.router.off('routeDidChange', this.#record);
	}

	#record = (transition: Transition) => {
		const to = transition.to;
		if (!to) return;
		const id =
			to.name === 'tools.tool'
				? to.params?.['tool_id']
				: suites.find(
						(suite) =>
							suite.route === to.name,
					)?.tool.id;
		if (typeof id === 'string') recordRecent(id);
	};
}
