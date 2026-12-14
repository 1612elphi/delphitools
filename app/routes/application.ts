import type Owner from '@ember/owner';
import Route from '@ember/routing/route';
import { service } from '@ember/service';
import type RouterService from '@ember/routing/router-service';
import type Transition from '@ember/routing/transition';
import { cleanToolIds, listFavourites } from 'delphitools-v2/lib/favourites';
import { recordRecent, startPageHref } from 'delphitools-v2/lib/recents';
import { getSetting } from 'delphitools-v2/lib/settings/store';
import { isTextEntry } from 'delphitools-v2/lib/text-entry';
import { getToolById, suites } from 'delphitools-v2/lib/tools';
import type MagazineService from 'delphitools-v2/services/magazine';
import type PanesService from 'delphitools-v2/services/panes';
import type ThemeService from 'delphitools-v2/services/theme';

export default class ApplicationRoute extends Route {
	@service declare router: RouterService;
	@service declare theme: ThemeService;
	@service declare magazine: MagazineService;
	@service declare panes: PanesService;

	constructor(owner: Owner) {
		super(owner);
		this.router.on('routeDidChange', this.#record);
		window.addEventListener('keydown', this.#openFavourite);
		window.addEventListener('keydown', this.#openShortcuts);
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
		window.removeEventListener('keydown', this.#openFavourite);
		window.removeEventListener('keydown', this.#openShortcuts);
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

	// shortcutKey passes Alt keys through unchanged; match the digit row
	#openFavourite = (e: KeyboardEvent) => {
		const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
		if (
			!digit ||
			!e.altKey ||
			e.metaKey ||
			e.ctrlKey ||
			e.shiftKey ||
			e.defaultPrevented ||
			isTextEntry(e.target) ||
			!getSetting('drawer.favouriteShortcuts')
		)
			return;
		const tool = getToolById(
			listFavourites()[Number(digit) - 1] ?? '',
		);
		if (!tool) return;
		e.preventDefault();
		if (tool.magazine) this.magazine.open(tool.id);
		else if (tool.external)
			window.open(tool.href, '_blank', 'noopener,noreferrer');
		else void this.router.transitionTo(tool.href);
	};

	#openShortcuts = (e: KeyboardEvent) => {
		if (
			e.key !== '?' ||
			e.altKey ||
			e.metaKey ||
			e.ctrlKey ||
			e.defaultPrevented ||
			isTextEntry(e.target)
		)
			return;
		e.preventDefault();
		this.panes.open('shortcuts');
	};
}
