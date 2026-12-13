import Service, { service } from '@ember/service';
import type Owner from '@ember/owner';
import type RouterService from '@ember/routing/router-service';
import { tracked } from '@glimmer/tracking';
import { listFavourites } from 'delphitools-v2/lib/favourites';
import { getSetting } from 'delphitools-v2/lib/settings/store';
import { shortcutKey } from 'delphitools-v2/lib/shortcut-key';
import { isTextEntry } from 'delphitools-v2/lib/text-entry';
import { getToolById } from 'delphitools-v2/lib/tools';
import type BreakpointService from 'delphitools-v2/services/breakpoint';
import type MagazineService from 'delphitools-v2/services/magazine';

const COOKIE = 'sidebar_state';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
const SHORTCUT = 'b';

export default class SidebarService extends Service {
	@service declare router: RouterService;
	@service declare breakpoint: BreakpointService;
	@service declare magazine: MagazineService;

	/** The drawer on a wide window; a phone shows the opposite. */
	@tracked wideOpen = true;
	/** The last URL outside the /canon docs, where the docs nav's back row goes. */
	@tracked appUrl = '/';

	constructor(owner: Owner) {
		super(owner);
		if (typeof window === 'undefined') return;

		// match cookie boundary
		const stored = new RegExp(
			`(?:^|;\\s*)${COOKIE}=(true|false)`,
		).exec(document.cookie);
		this.wideOpen =
			!getSetting('drawer.remember') ||
			stored?.[1] !== 'false';

		// the first transition can finish before this service exists
		const { pathname, search } = window.location;
		if (!/^\/canon(\/|$)/.test(pathname))
			this.appUrl = pathname + search;

		window.addEventListener('keydown', this.#onKeydown);
		this.router.on('routeDidChange', this.#onRouteChange);
	}

	willDestroy() {
		super.willDestroy();
		window.removeEventListener('keydown', this.#onKeydown);
		this.router.off('routeDidChange', this.#onRouteChange);
	}

	get open() {
		return this.breakpoint.current === 'mobile'
			? !this.wideOpen
			: this.wideOpen;
	}

	toggle = () => {
		this.setOpen(!this.open);
	};

	setOpen = (open: boolean) => {
		this.wideOpen =
			this.breakpoint.current === 'mobile' ? !open : open;
		if (getSetting('drawer.remember'))
			document.cookie = `${COOKIE}=${this.wideOpen}; path=/; max-age=${COOKIE_MAX_AGE}`;
	};

	#onRouteChange = () => {
		const route = this.router.currentRouteName ?? '';
		if (
			route !== 'canon' &&
			!route.startsWith('canon.') &&
			route !== 'not-found'
		)
			this.appUrl = this.router.currentURL ?? '/';
		if (this.open && this.breakpoint.current === 'mobile')
			this.setOpen(false);
	};

	#onKeydown = (e: KeyboardEvent) => {
		if (shortcutKey(e) === SHORTCUT && (e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			this.toggle();
			return;
		}
		this.#openFavourite(e);
	};

	// shortcutKey passes Alt keys through unchanged; match the digit row
	#openFavourite(e: KeyboardEvent) {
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
	}
}

declare module '@ember/service' {
	interface Registry {
		sidebar: SidebarService;
	}
}
