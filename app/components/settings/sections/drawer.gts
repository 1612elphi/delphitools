import Component from '@glimmer/component';
import { allTools } from 'delphitools-v2/lib/tools';
import CategoryOrder from '../category-order';
import {
	ActionRow,
	GoRow,
	SegmentRow,
	SelectRow,
	StepperRow,
	SwitchRow,
	type SectionSignature,
} from '../rows';

const SUBTITLES = {
	favouritesPosition: 'Move starred tools up or down',
	recentsCount: 'Select number of recent tools',
	clearRecents: 'Clear recent tools',
	remember: 'Pop to root after tool selection',
	rememberCategory: 'Remember tool category after selection',
	categoryOrder: 'Set order of categories in menu and home page',
	showExperiments: "Show Alien Delphi's Experiments",
	startPage: 'Set page on launch',
	favouriteShortcuts: 'Use Alt+1-9 for tool shortcuts',
	searchShortcut: 'Set which key opens the omnibox',
	greatestHits: 'Show favourite tools on home page',
	homeLayout: 'Change tool layout on home page',
	whatsNewPill: 'Show changelog on home page',
	pasteDetection: 'Enable pasting in the omnibox',
};

const POSITIONS = [
	{ value: 'top', label: 'Top' },
	{ value: 'bottom', label: 'Below suites' },
];

const START_PAGES = [
	{ value: 'home', label: 'Home' },
	{ value: 'last', label: 'Last tool' },
	...allTools
		.filter((t) => !t.external && !t.magazine)
		.map((t) => ({ value: t.id, label: t.name }))
		.sort((a, b) => a.label.localeCompare(b.label)),
];

const isMac =
	typeof navigator !== 'undefined' &&
	/mac|iphone|ipad/i.test(navigator.platform);

const SEARCH_SHORTCUTS = [
	{ value: 'mod+k', label: isMac ? '⌘K' : 'Ctrl K' },
	{ value: '/', label: '/' },
	{ value: 'off', label: 'Off' },
];

const HOME_LAYOUTS = [
	{ value: 'default', label: 'Default' },
	{ value: 'compact', label: 'Compact' },
];

export default class DrawerSection extends Component<SectionSignature> {
	get noRecents(): boolean {
		return this.args.draft.get('drawer.recents').length === 0;
	}

	clearRecents = () => this.args.draft.set('drawer.recents', []);

	categoryOrder = () =>
		this.args.push?.({
			title: 'Category order',
			component: CategoryOrder,
		});

	<template>
		<SegmentRow
			@draft={{@draft}}
			@id="drawer.favouritesPosition"
			@title="Favourites position"
			@subtitle={{SUBTITLES.favouritesPosition}}
			@options={{POSITIONS}}
		/>
		<StepperRow
			@draft={{@draft}}
			@id="drawer.recentsCount"
			@title="Recent tools"
			@subtitle={{SUBTITLES.recentsCount}}
			@min={{0}}
			@max={{10}}
		/>
		<ActionRow
			@title="Clear recents"
			@subtitle={{SUBTITLES.clearRecents}}
			@disabled={{this.noRecents}}
			@onClick={{this.clearRecents}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="drawer.remember"
			@title="Remember drawer"
			@subtitle={{SUBTITLES.remember}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="drawer.rememberCategory"
			@title="Remember category"
			@subtitle={{SUBTITLES.rememberCategory}}
		/>
		<GoRow
			@title="Category order"
			@subtitle={{SUBTITLES.categoryOrder}}
			@onClick={{this.categoryOrder}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="drawer.showExperiments"
			@title="Show experiments"
			@subtitle={{SUBTITLES.showExperiments}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="drawer.startPage"
			@title="Start page"
			@subtitle={{SUBTITLES.startPage}}
			@options={{START_PAGES}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="drawer.favouriteShortcuts"
			@title="Favourite shortcuts"
			@subtitle={{SUBTITLES.favouriteShortcuts}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="drawer.searchShortcut"
			@title="Search shortcut"
			@subtitle={{SUBTITLES.searchShortcut}}
			@options={{SEARCH_SHORTCUTS}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="home.greatestHits"
			@title="Greatest Hits"
			@subtitle={{SUBTITLES.greatestHits}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="home.layout"
			@title="Home layout"
			@subtitle={{SUBTITLES.homeLayout}}
			@options={{HOME_LAYOUTS}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="home.whatsNewPill"
			@title="What's New pill"
			@subtitle={{SUBTITLES.whatsNewPill}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="home.pasteDetection"
			@title="Paste detection"
			@subtitle={{SUBTITLES.pasteDetection}}
		/>
	</template>
}
