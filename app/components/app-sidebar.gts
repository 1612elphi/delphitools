import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { modifier } from 'ember-modifier';
import { LinkTo } from '@ember/routing';
import type RouterService from '@ember/routing/router-service';
import CanonButton from 'delphicanon/components/canon-button';
import CanonDialog from 'delphicanon/components/canon-dialog';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonSidebar from 'delphicanon/components/canon-sidebar';
import CanonSidebarRow from 'delphicanon/components/canon-sidebar-row';
import { IconSvg } from 'delphitools-v2/components/icon';
import FavouriteStar from 'delphitools-v2/components/favourite-star';
import './app-sidebar.css';
import AboutDelphitoolsBody from 'delphitools-v2/components/about-delphitools';
import {
	elsewhereCategory,
	experimentsCategory,
	getToolById,
	suites,
	toolCategories,
} from 'delphitools-v2/lib/tools';
import type { Suite, Tool, ToolCategory } from 'delphitools-v2/lib/tools';
import type { TOC } from '@ember/component/template-only';
import { matchesQuery } from 'delphitools-v2/lib/tool-search';
import { COMMIT_SHA, PRIDE, VERSION } from 'delphitools-v2/lib/build-flags';
import { isHalloween } from 'delphitools-v2/lib/hero-art';
import { shortcutKey } from 'delphitools-v2/lib/shortcut-key';
import { listFavourites, orderCategories } from 'delphitools-v2/lib/favourites';
import { listRecents } from 'delphitools-v2/lib/recents';
import type PanesService from 'delphitools-v2/services/panes';
import { getSetting, setSetting } from 'delphitools-v2/lib/settings/store';
import { isTextEntry } from 'delphitools-v2/lib/text-entry';
import type SidebarService from 'delphitools-v2/services/sidebar';
import type MagazineService from 'delphitools-v2/services/magazine';
import { isPlainClick } from 'delphitools-v2/services/magazine';
import {
	navIdFor,
	opensSection,
	pageFor,
	searchDocs,
} from 'delphitools-v2/lib/canon-docs';

const SIDEBAR_CATEGORIES: ToolCategory[] = toolCategories.map((cat) => ({
	...cat,
	tools: cat.tools
		.filter((t) => !suites.some((suite) => suite.tool === t))
		.sort(
			(a, b) =>
				Number(!!b.atlas) - Number(!!a.atlas) ||
				a.name.localeCompare(b.name),
		),
}));

const categoryById = (id: string | null | undefined) =>
	SIDEBAR_CATEGORIES.find((cat) => cat.id === id);

const ELSEWHERE = categoryById(elsewhereCategory.id)!;

// experiments has its page
const BROWSE_CATEGORIES = SIDEBAR_CATEGORIES.filter(
	(cat) =>
		cat.id !== elsewhereCategory.id &&
		cat.id !== experimentsCategory.id,
).sort((a, b) => a.name.localeCompare(b.name));

export function matchesSearchShortcut(event: KeyboardEvent): boolean {
	switch (getSetting('drawer.searchShortcut')) {
		case 'mod+k':
			return (
				(event.metaKey || event.ctrlKey) &&
				shortcutKey(event) === 'k'
			);
		case '/':
			return (
				event.key === '/' &&
				!event.metaKey &&
				!event.ctrlKey &&
				!event.altKey &&
				!isTextEntry(event.target)
			);
		default:
			return false;
	}
}

/** the keys of drawer.searchShortcut, undefined when off */
export function searchShortcutKeys(): string[] | undefined {
	const key = getSetting('drawer.searchShortcut');
	if (key === '/') return ['/'];
	if (key === 'off') return undefined;
	return navigator.platform.startsWith('Mac')
		? ['⌘', 'K']
		: ['Ctrl', 'K'];
}

interface NavRowSignature {
	Args: {
		name: string;
		icon?: string;
		href: string;
		external?: boolean;
		magazine?: string;
		description?: string;
		current?: boolean;
	};
	Element: HTMLElement;
}

class NavRow extends Component<NavRowSignature> {
	@service declare router: RouterService;
	@service declare magazine: MagazineService;

	get selected() {
		return (
			this.args.current ??
			this.router.currentURL?.split('?')[0] === this.args.href
		);
	}

	get detail() {
		return this.selected ? this.args.description : undefined;
	}

	go = (event: MouseEvent) => {
		if (this.args.magazine) {
			if (!isPlainClick(event)) return;
			event.preventDefault();
			this.magazine.open(this.args.magazine);
			return;
		}
		if (
			this.args.external ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		)
			return;
		event.preventDefault();
		void this.router.transitionTo(this.args.href);
	};

	<template>
		{{#if @external}}
			<CanonSidebarRow
				@title={{@name}}
				@icon={{component IconSvg name=@icon}}
				@href={{@href}}
				target="_blank"
				rel="noopener noreferrer"
			/>
		{{else}}
			<CanonSidebarRow
				@title={{@name}}
				@icon={{if
					@icon
					(component IconSvg name=@icon)
				}}
				@href={{@href}}
				@selected={{this.selected}}
				@onClick={{this.go}}
				...attributes
			/>
			{{#if this.detail}}
				<p class="dt-nav-detail">{{this.detail}}</p>
			{{/if}}
		{{/if}}
	</template>
}

const ToolRow: TOC<{ Args: { tool: Tool } }> = <template>
	<NavRow
		@name={{@tool.name}}
		@icon={{@tool.icon}}
		@href={{@tool.href}}
		@external={{if @tool.magazine false @tool.external}}
		@magazine={{if @tool.magazine @tool.id}}
		@description={{@tool.description}}
	/>
</template>;

const SuiteRow: TOC<{ Args: { suite: Suite } }> = <template>
	<NavRow
		class="dt-suite-row is-{{@suite.tool.id}}"
		data-kind={{@suite.kind}}
		@name={{@suite.tool.name}}
		@icon={{@suite.tool.icon}}
		@href={{@suite.tool.href}}
	/>
</template>;

const DrillRow: TOC<{
	Args: {
		category: ToolCategory;
		onOpen: (id: string, event: MouseEvent) => void;
	};
}> = <template>
	<CanonSidebarRow
		class="dt-nav-drill"
		data-category={{@category.id}}
		data-count={{@category.tools.length}}
		@title={{@category.name}}
		@icon={{component IconSvg name=@category.icon}}
		@onClick={{fn @onOpen @category.id}}
	/>
</template>;

const toTools = (ids: string[]) =>
	ids.flatMap((id) => {
		const tool = getToolById(id);
		return tool ? [tool] : [];
	});

class PinnedGroups extends Component<{ Args: { top: boolean } }> {
	get favourites() {
		return toTools(listFavourites());
	}

	get recents() {
		return getSetting('drawer.showRecents')
			? toTools(listRecents())
			: [];
	}

	// at the bottom the delphitools heading follows
	get spacer() {
		return (
			this.args.top &&
			(this.favourites.length > 0 || this.recents.length > 0)
		);
	}

	<template>
		{{#if this.favourites.length}}
			<CanonHeading
				class="dt-nav-group"
				data-count={{this.favourites.length}}
				@text="Favourites"
			/>
			{{#each this.favourites as |tool|}}
				<div class="dt-fav-row">
					<ToolRow @tool={{tool}} />
					<span
						class="dt-star is-on"
						aria-hidden="true"
					><IconSvg @name="star" /></span>
				</div>
			{{/each}}
		{{/if}}
		{{#if this.recents.length}}
			<CanonHeading class="dt-nav-group" @text="Recent" />
			{{#each this.recents as |tool|}}
				<ToolRow @tool={{tool}} />
			{{/each}}
		{{/if}}
		{{#if this.spacer}}
			<div class="dt-nav-spacer" aria-hidden="true"></div>
		{{/if}}
	</template>
}

export default class AppSidebar extends Component {
	@service declare router: RouterService;
	@service declare sidebar: SidebarService;
	@service declare panes: PanesService;

	@tracked toolSearch = '';
	@tracked docsSearch = '';
	@tracked aboutOpen = false;

	openAbout = (event: MouseEvent) => {
		(event.currentTarget as HTMLElement).focus();
		this.aboutOpen = true;
	};

	closeAbout = () => {
		this.aboutOpen = false;
	};

	get pride() {
		return PRIDE && getSetting('appearance.seasonalFlair');
	}
	halloween = isHalloween();
	commitSha = COMMIT_SHA;
	opensSection = opensSection;

	get inDocs() {
		const route = this.router.currentRouteName ?? '';
		return route === 'canon' || route.startsWith('canon.');
	}

	get search() {
		return this.inDocs ? this.docsSearch : this.toolSearch;
	}

	get query() {
		return this.search.toLowerCase();
	}

	get docsSections() {
		return searchDocs(this.docsSearch);
	}

	get docsPage() {
		return navIdFor(
			pageFor(
				this.router.currentRouteName,
				this.router.currentRoute?.params,
			),
		);
	}

	isCurrent = (id: string) =>
		this.docsSearch.trim() ? undefined : id === this.docsPage;

	reveal = modifier((nav: HTMLElement, [id]: [string | undefined]) => {
		if (!id) return;
		const scroller = nav.querySelector<HTMLElement>(
			'.canon-sidebar-scroll',
		);
		const row = nav.querySelector<HTMLElement>(
			'.canon-sidebar-rows [aria-current="page"]',
		);
		if (!scroller || !row) return;
		const top = row.offsetTop - scroller.offsetTop;
		if (
			top < scroller.scrollTop ||
			top + row.offsetHeight >
				scroller.scrollTop + scroller.clientHeight
		)
			scroller.scrollTop = top - scroller.clientHeight / 3;
	});

	suites = suites;

	get browseCategories() {
		return orderCategories(
			BROWSE_CATEGORIES,
			getSetting('drawer.categoryOrder'),
		);
	}

	get pinnedAtTop() {
		return getSetting('drawer.favouritesPosition') === 'top';
	}

	openSettings = () => this.panes.open('settings');

	get showExperiments() {
		return getSetting('drawer.showExperiments');
	}

	elsewhere = ELSEWHERE;

	// drill holds until navigation
	@tracked drill?: { url: string | null; id: string | null };
	@tracked lastId: string | null = null;

	get path() {
		return this.router.currentURL?.split('?')[0];
	}

	get routeCategoryId() {
		return (
			SIDEBAR_CATEGORIES.find((cat) =>
				cat.tools.some((t) => t.href === this.path),
			)?.id ?? null
		);
	}

	get openId() {
		const drill = this.drill;
		if (drill && drill.url === this.router.currentURL)
			return drill.id;
		return (
			this.routeCategoryId ??
			(getSetting('drawer.rememberCategory')
				? (categoryById(
						getSetting(
							'drawer.lastCategory',
						),
					)?.id ?? null)
				: null)
		);
	}

	get drilled() {
		return !!this.openId;
	}

	// filled while sliding out
	get paneCategory() {
		return categoryById(this.openId ?? this.lastId);
	}

	// inert pane drops focus
	focusAfterRender(from: EventTarget | null, selector: string) {
		const nav = (from as Element | null)?.closest('.dt-sidebar');
		requestAnimationFrame(() =>
			nav?.querySelector<HTMLElement>(selector)?.focus(),
		);
	}

	openCategory = (id: string, event: MouseEvent) => {
		this.drill = { url: this.router.currentURL, id };
		this.#rememberCategory(id);
		this.focusAfterRender(event.currentTarget, '.dt-nav-back');
	};

	back = (event: MouseEvent) => {
		const id = this.openId;
		this.lastId = id;
		this.drill = { url: this.router.currentURL, id: null };
		this.#rememberCategory(null);
		this.focusAfterRender(
			event.currentTarget,
			`.dt-nav-drill[data-category="${id}"]`,
		);
	};

	#rememberCategory(id: string | null) {
		if (getSetting('drawer.rememberCategory'))
			setSetting('drawer.lastCategory', id);
	}

	// positional only triggers rerun
	resetScroll = modifier<{
		Element: HTMLElement;
		Args: { Positional: [unknown] };
	}>((track) => {
		const scroller = track.closest('.canon-sidebar-scroll');
		if (scroller) scroller.scrollTop = 0;
	});

	@cached
	get categories(): ToolCategory[] {
		const experiments = getSetting('drawer.showExperiments');
		return SIDEBAR_CATEGORIES.flatMap((cat) => {
			if (!experiments && cat.id === experimentsCategory.id)
				return [];
			const tools = cat.tools.filter((t) =>
				matchesQuery(t, this.query),
			);
			return tools.length > 0 ? [{ ...cat, tools }] : [];
		});
	}

	get matchedSuites() {
		return suites.filter((suite) =>
			matchesQuery(suite.tool, this.query),
		);
	}

	get empty() {
		return (
			this.query.length > 0 &&
			this.matchedSuites.length === 0 &&
			this.categories.length === 0
		);
	}

	get shortcut() {
		const keys = searchShortcutKeys();
		return keys?.join(keys[0] === '⌘' ? '' : ' ');
	}

	onSearch = (event: Event) => {
		const value = (event.target as HTMLInputElement).value;
		if (this.inDocs) this.docsSearch = value;
		else this.toolSearch = value;
	};

	clearSearch = () => {
		if (this.inDocs) this.docsSearch = '';
		else this.toolSearch = '';
	};

	searchKey = modifier((input: HTMLInputElement) => {
		const keydown = (event: KeyboardEvent) => {
			if (
				event.defaultPrevented ||
				!matchesSearchShortcut(event)
			)
				return;
			event.preventDefault();
			this.sidebar.setOpen(true);
			requestAnimationFrame(() => {
				input.focus();
				input.select();
			});
		};
		window.addEventListener('keydown', keydown);
		return () => window.removeEventListener('keydown', keydown);
	});

	<template>
		<CanonSidebar
			class="dt-sidebar"
			@compact={{true}}
			@collapsed={{false}}
			aria-label={{if this.inDocs "Docs" "Main"}}
			{{this.reveal this.docsPage}}
		>
			<:hero>
				<div class="dt-sidebar-hero">
					{{#if this.inDocs}}
						<NavRow
							class="dt-docs-back"
							@name="delphitools"
							@icon="arrow-left"
							@href={{this.sidebar.appUrl}}
						/>
					{{else}}
						<LinkTo
							@route="index"
							class="dt-brand
								{{if
									this.pride
									'pride-rule'
								}}"
						>
							<img
								src={{if
									this.halloween
									"/heroes/garbajcam.png"
									"/delphi-lowlod.png"
								}}
								width="64"
								height="64"
								alt=""
								class="dt-brand-logo
									{{if
										this.pride
										'pride-ring'
									}}"
							/>
							<span
								class="dt-brand-text"
							>
								<span
									class="dt-brand-name
										{{if
											this.pride
											'pride-wordmark'
										}}"
								>
									{{if
										this.halloween
										"garbajtools"
										"delphitools"
									}}
								</span>
								<span
									class="dt-brand-sub"
								>
									<span
										class="dt-brand-tagline
											{{if
												this.pride
												'pride-tagline'
											}}"
									>
										{{#if
											this.pride
										}}trans
											rights{{else if
											this.halloween
										}}evil
											tools{{else}}indie
											tools{{/if}}
									</span>
									<span
										class="dt-brand-version"
									>
										·
										v{{VERSION}}
									</span>
									<span
										class="dt-brand-sha"
										title="Build commit"
									>
										v{{VERSION}}
										·
										{{this.commitSha}}
									</span>
								</span>
							</span>
						</LinkTo>
					{{/if}}
					<div class="dt-search">
						<IconSvg @name="search" />
						<input
							type="search"
							class="dt-search-input"
							placeholder={{if
								this.inDocs
								"Search docs..."
								"Search tools..."
							}}
							aria-label={{if
								this.inDocs
								"Search docs"
								"Search tools"
							}}
							value={{this.search}}
							{{on
								"input"
								this.onSearch
							}}
							{{this.searchKey}}
						/>
						{{#if this.search}}
							<button
								type="button"
								class="dt-search-clear"
								aria-label="Clear search"
								{{on
									"click"
									this.clearSearch
								}}
							>
								<IconSvg
									@name="x"
								/>
							</button>
						{{else if this.shortcut}}
							<kbd
								class="dt-search-key"
							>{{this.shortcut}}</kbd>
						{{/if}}
					</div>
				</div>
			</:hero>
			<:default>
				{{#if this.inDocs}}
					{{#each this.docsSections as |section|}}
						{{#if section.title}}
							<CanonHeading
								@text={{section.title}}
							/>
						{{/if}}
						{{#each
							section.pages
							as |page|
						}}
							<NavRow
								@name={{page.title}}
								@icon={{if
									(this.opensSection
										page
									)
									page.icon
								}}
								@href={{page.url}}
								@current={{this.isCurrent
									page.id
								}}
							/>
						{{/each}}
					{{else}}
						<output
							class="dt-nav-empty"
							aria-live="polite"
						>No pages</output>
					{{/each}}
				{{else if this.query}}
					{{#if this.empty}}
						<output
							class="dt-nav-empty"
							aria-live="polite"
						>No tools found</output>
					{{/if}}

					{{#each this.matchedSuites as |suite|}}
						<SuiteRow @suite={{suite}} />
					{{/each}}

					{{#each this.categories as |category|}}
						<CanonHeading
							@text={{category.name}}
						/>
						{{#each
							category.tools
							as |tool|
						}}
							<ToolRow
								@tool={{tool}}
							/>
						{{/each}}
					{{/each}}

				{{else}}
					<div class="dt-nav-slide">
						<div
							class="dt-nav-track
								{{if
									this.openId
									'is-drilled'
								}}"
							{{this.resetScroll
								this.openId
							}}
						>
							<div
								class="dt-nav-pane"
								inert={{this.drilled}}
							>
								{{#if
									this.pinnedAtTop
								}}
									<PinnedGroups
										@top={{true}}
									/>
								{{/if}}
								{{#each
									this.suites
									as |suite|
								}}
									<SuiteRow
										@suite={{suite}}
									/>
								{{/each}}
								<div
									class="dt-nav-spacer"
									aria-hidden="true"
								></div>
								{{#each
									this.browseCategories
									as |category|
								}}
									<DrillRow
										@category={{category}}
										@onOpen={{this.openCategory}}
									/>
								{{/each}}
								{{#unless
									this.pinnedAtTop
								}}
									<PinnedGroups
										@top={{false}}
									/>
								{{/unless}}
								<CanonHeading
									@text="delphitools"
								/>
								<NavRow
									@name="Workflows"
									@icon="workflow"
									@href="/workflows"
								/>
								{{#if
									this.showExperiments
								}}
									<NavRow
										@name="Experiments"
										@icon="flask-conical"
										@href="/experiments"
									/>
								{{/if}}
								<DrillRow
									@category={{this.elsewhere}}
									@onOpen={{this.openCategory}}
								/>
								<CanonSidebarRow
									@title="About"
									@icon={{component
										IconSvg
										name="info"
									}}
									{{on
										"click"
										this.openAbout
									}}
								/>
								<CanonSidebarRow
									@title="Settings"
									@icon={{component
										IconSvg
										name="settings"
									}}
									@onClick={{this.openSettings}}
								/>
								<NavRow
									@name="Privacy"
									@icon="shield-check"
									@href="/privacy"
								/>
							</div>
							<div
								class="dt-nav-pane"
								inert={{unless
									this.drilled
									true
								}}
							>
								{{#if
									this.paneCategory
								}}
									<CanonSidebarRow
										class="dt-nav-back"
										@title={{this.paneCategory.name}}
										@icon={{component
											IconSvg
											name="arrow-left"
										}}
										@onClick={{this.back}}
									/>
									{{#each
										this.paneCategory.tools
										as |tool|
									}}
										<div
											class="dt-star-row"
										>
											<ToolRow
												@tool={{tool}}
											/>
											<FavouriteStar
												@tool={{tool}}
											/>
										</div>
									{{/each}}
								{{/if}}
							</div>
						</div>
					</div>
					<CanonDialog
						class="dt-about"
						@open={{this.aboutOpen}}
						@title="About delphitools"
						@onClose={{this.closeAbout}}
					>
						<:default>
							<AboutDelphitoolsBody />
						</:default>
						<:footer as |close|>
							<CanonButton
								@text="Close"
								@onClick={{fn
									close
									""
								}}
							/>
						</:footer>
					</CanonDialog>
				{{/if}}
			</:default>
		</CanonSidebar>
	</template>
}
