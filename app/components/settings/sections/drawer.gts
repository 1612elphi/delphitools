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
			@options={{POSITIONS}}
		/>
		<StepperRow
			@draft={{@draft}}
			@id="drawer.recentsCount"
			@title="Recent tools"
			@min={{0}}
			@max={{10}}
		/>
		<ActionRow
			@title="Clear recents"
			@disabled={{this.noRecents}}
			@onClick={{this.clearRecents}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="drawer.remember"
			@title="Remember drawer"
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="drawer.rememberCategory"
			@title="Remember category"
		/>
		<GoRow
			@title="Category order"
			@onClick={{this.categoryOrder}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="drawer.showExperiments"
			@title="Show experiments"
		/>
		<SelectRow
			@draft={{@draft}}
			@id="drawer.startPage"
			@title="Start page"
			@options={{START_PAGES}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="drawer.favouriteShortcuts"
			@title="Favourite shortcuts"
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="drawer.searchShortcut"
			@title="Search shortcut"
			@options={{SEARCH_SHORTCUTS}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="home.greatestHits"
			@title="Greatest Hits"
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="home.layout"
			@title="Home layout"
			@options={{HOME_LAYOUTS}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="home.whatsNewPill"
			@title="What's New pill"
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="home.pasteDetection"
			@title="Paste detection"
		/>
	</template>
}
