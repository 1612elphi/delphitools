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
	// ∑CG: drawer.favouritesPosition subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says where starred tools sit in the drawer
	//   sample: "Where starred tools sit in the drawer"
	favouritesPosition: '∑CG',
	// ∑CG: drawer.recentsCount subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says how many recently used tools the drawer lists
	//   sample: "How many recent tools the drawer lists"
	recentsCount: '∑CG',
	// ∑CG: drawer.recents (Clear recents) subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it empties the list of recently used tools
	//   sample: "Empties the recent tools list"
	clearRecents: '∑CG',
	// ∑CG: drawer.remember subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says the drawer reopens as it was left
	//   sample: "Reopens the drawer the way you left it"
	remember: '∑CG',
	// ∑CG: drawer.rememberCategory subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says the last opened category opens again
	//   sample: "Opens the last category you browsed"
	rememberCategory: '∑CG',
	// ∑CG: drawer.categoryOrder subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it changes the order of categories in drawer and home
	//   sample: "Order of categories in the drawer and home"
	categoryOrder: '∑CG',
	// ∑CG: drawer.showExperiments subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it shows or hides unfinished tools
	//   sample: "Shows tools that are still unfinished"
	showExperiments: '∑CG',
	// ∑CG: drawer.startPage subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it is the page the app opens on
	//   sample: "The page delphitools opens on"
	startPage: '∑CG',
	// ∑CG: drawer.favouriteShortcuts subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says Alt with 1 to 9 opens starred tools
	//   sample: "Alt 1 to 9 opens your starred tools"
	favouriteShortcuts: '∑CG',
	// ∑CG: drawer.searchShortcut subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it is the key that jumps to tool search
	//   sample: "The key that jumps to search"
	searchShortcut: '∑CG',
	// ∑CG: home.greatestHits subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it shows the most used tools on the home page
	//   sample: "Shows the favourite tools on the home page"
	greatestHits: '∑CG',
	// ∑CG: home.layout subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says how the home page lays out the tool grid
	//   sample: "How the home page lays out its tools"
	homeLayout: '∑CG',
	// ∑CG: home.whatsNewPill subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it shows the changelog pill on the home page
	//   sample: "Shows the changelog link on the home page"
	whatsNewPill: '∑CG',
	// ∑CG: home.pasteDetection subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says pasting on the home page suggests a fitting tool
	//   sample: "Pasting on home suggests a fitting tool"
	pasteDetection: '∑CG',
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
