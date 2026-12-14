import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { htmlSafe } from '@ember/template';
import { guidFor } from '@ember/object/internals';
import { THEMES, type ThemeId } from 'delphitools-v2/lib/themes';
import type ThemeService from 'delphitools-v2/services/theme';
import { HERO_CHOICES, HeroArtPicker, TapePicker, labelOf } from '../pickers';
import { GoRow, SegmentRow, SwitchRow, type SectionSignature } from '../rows';

const SUBTITLES = {
	mode: 'Set display mode to light, dark or follow the system style',
	theme: 'Set colour scheme for the entire app',
	backdrop: 'Change the look of the collapsed menu',
	tape: 'Change the tape displayed on the collapsed menu',
	heroArt: 'Change or shuffle the hero art above the home page',
	hideHeroArt: 'Hide the home header entirely',
	monoFont: 'Change the typeface for code, numbers and readouts',
	density: 'Change how dense UI is shown',
	seasonalFlair:
		'Enable holiday colours and hero art for special occasions',
};

const MODES = [
	{ value: 'system', label: 'System' },
	{ value: 'light', label: 'Light' },
	{ value: 'dark', label: 'Dark' },
];

// ponytail: 'none' is the schema default and shows paper
const BACKDROPS = [
	{ value: 'none', label: 'Paper' },
	{ value: 'sage', label: 'Sage' },
	{ value: 'tape', label: 'Tape' },
];

const MONO = [
	{ value: 'iosevka', label: 'Iosevka' },
	{ value: 'system', label: 'System' },
];

const DENSITY = [
	{ value: 'dense', label: 'Dense' },
	{ value: 'comfortable', label: 'Comfortable' },
];

export default class AppearanceSection extends Component<SectionSignature> {
	@service declare theme: ThemeService;
	themeTitleId = `${guidFor(this)}-theme`;

	get dark(): boolean {
		const mode = this.args.draft.get('appearance.mode');
		return mode === 'system'
			? this.theme.systemDark
			: mode === 'dark';
	}

	get swatches() {
		const shade = this.dark ? 'dark' : 'light';
		const chosen = this.args.draft.get('appearance.theme');
		return THEMES.map((t) => ({
			id: t.id,
			name: t.name,
			chosen: t.id === chosen,
			style: htmlSafe(
				`--dt-set-swatch-bg: ${t.swatch.background[shade]}; --dt-set-swatch-dot: ${t.swatch.primary[shade]}`,
			),
		}));
	}

	get tapeName(): string {
		const id = this.args.draft.get('appearance.tape');
		return id === 'shuffle' ? 'Shuffle' : id;
	}

	tapes = () =>
		this.args.push?.({ title: 'Tape', component: TapePicker });

	pickTheme = (id: ThemeId) =>
		this.args.draft.set('appearance.theme', id);

	get heroArtName(): string {
		return (
			labelOf(
				HERO_CHOICES,
				this.args.draft.get('appearance.heroArt'),
			) ?? ''
		);
	}

	heroArtPicker = () =>
		this.args.push?.({
			title: 'Hero art',
			component: HeroArtPicker,
		});

	<template>
		<SegmentRow
			@draft={{@draft}}
			@id="appearance.mode"
			@title="Mode"
			@subtitle={{SUBTITLES.mode}}
			@options={{MODES}}
		/>
		<div class="dt-set-theme">
			<span id={{this.themeTitleId}}>Theme</span>
			<span
				class="dt-set-theme-subtitle"
			>{{SUBTITLES.theme}}</span>
			<div
				class="dt-set-swatches"
				role="radiogroup"
				aria-labelledby={{this.themeTitleId}}
			>
				{{#each this.swatches key="id" as |swatch|}}
					<button
						type="button"
						role="radio"
						class="dt-set-swatch"
						style={{swatch.style}}
						aria-checked={{if
							swatch.chosen
							"true"
							"false"
						}}
						aria-label={{swatch.name}}
						title={{swatch.name}}
						{{on
							"click"
							(fn
								this.pickTheme
								swatch.id
							)
						}}
					></button>
				{{/each}}
			</div>
		</div>
		<SegmentRow
			@draft={{@draft}}
			@id="appearance.backdrop"
			@title="Backdrop"
			@subtitle={{SUBTITLES.backdrop}}
			@options={{BACKDROPS}}
		/>
		<GoRow
			@title="Tape"
			@subtitle={{SUBTITLES.tape}}
			@detail={{this.tapeName}}
			@onClick={{this.tapes}}
		/>
		<GoRow
			@title="Hero art"
			@subtitle={{SUBTITLES.heroArt}}
			@detail={{this.heroArtName}}
			@onClick={{this.heroArtPicker}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="appearance.hideHeroArt"
			@title="Hide hero art"
			@subtitle={{SUBTITLES.hideHeroArt}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="appearance.monoFont"
			@title="Mono font"
			@subtitle={{SUBTITLES.monoFont}}
			@options={{MONO}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="appearance.density"
			@title="Density"
			@subtitle={{SUBTITLES.density}}
			@options={{DENSITY}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="appearance.seasonalFlair"
			@title="Seasonal flair"
			@subtitle={{SUBTITLES.seasonalFlair}}
		/>
	</template>
}
