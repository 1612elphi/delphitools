import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { htmlSafe } from '@ember/template';
import { guidFor } from '@ember/object/internals';
import { HERO_ART_IDS } from 'delphitools-v2/lib/hero-art';
import { THEMES, type ThemeId } from 'delphitools-v2/lib/themes';
import type ThemeService from 'delphitools-v2/services/theme';
import TapePicker from '../tape-picker';
import {
	GoRow,
	SegmentRow,
	SelectRow,
	SwitchRow,
	type SectionSignature,
} from '../rows';

const SUBTITLES = {
	// ∑CG: appearance.mode subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says light, dark, or following the system
	//   sample: "Light, dark, or whatever your system uses"
	mode: '∑CG',
	// ∑CG: appearance.theme subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says the theme sets the colours of the whole app
	//   sample: "Colours for the whole app"
	theme: '∑CG',
	// ∑CG: appearance.backdrop subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it is the surface behind the tools
	//   sample: "The surface behind every tool"
	backdrop: '∑CG',
	// ∑CG: appearance.tape subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it picks the art strip in the band beside the page, or shuffles it
	//   sample: "The art strip beside every page"
	tape: '∑CG',
	// ∑CG: appearance.heroArt subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it picks the home page artwork, or shuffles it
	//   sample: "Artwork on the home page, shuffled or pinned"
	heroArt: '∑CG',
	// ∑CG: appearance.hideHeroArt subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it hides the whole home page header
	//   sample: "Hides the home header and its pills"
	hideHeroArt: '∑CG',
	// ∑CG: appearance.monoFont subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it is the font for code and numbers
	//   sample: "Font for code, numbers and readouts"
	monoFont: '∑CG',
	// ∑CG: appearance.density subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it sets how much space rows and controls get
	//   sample: "How tightly rows and controls pack"
	density: '∑CG',
	// ∑CG: appearance.seasonalFlair subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says holiday colours and mastheads appear in season
	//   sample: "Holiday colours and mastheads in season"
	seasonalFlair: '∑CG',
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

const HERO_ART = [
	{ value: 'random', label: 'Shuffle' },
	...HERO_ART_IDS.map((id) => ({ value: id, label: id })),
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
		<SelectRow
			@draft={{@draft}}
			@id="appearance.heroArt"
			@title="Hero art"
			@subtitle={{SUBTITLES.heroArt}}
			@options={{HERO_ART}}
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
