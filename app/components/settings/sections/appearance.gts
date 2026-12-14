import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { htmlSafe } from '@ember/template';
import { guidFor } from '@ember/object/internals';
import { HERO_ART_IDS } from 'delphitools-v2/lib/hero-art';
import { THEMES, type ThemeId } from 'delphitools-v2/lib/themes';
import type ThemeService from 'delphitools-v2/services/theme';
import {
	SegmentRow,
	SelectRow,
	SwitchRow,
	type SectionSignature,
} from '../rows';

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

	pickTheme = (id: ThemeId) =>
		this.args.draft.set('appearance.theme', id);

	<template>
		<SegmentRow
			@draft={{@draft}}
			@id="appearance.mode"
			@title="Mode"
			@options={{MODES}}
		/>
		<div class="dt-set-theme">
			<span id={{this.themeTitleId}}>Theme</span>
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
			@options={{BACKDROPS}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="appearance.heroArt"
			@title="Hero art"
			@options={{HERO_ART}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="appearance.hideHeroArt"
			@title="Hide hero art"
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="appearance.monoFont"
			@title="Mono font"
			@options={{MONO}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="appearance.density"
			@title="Density"
			@options={{DENSITY}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="appearance.seasonalFlair"
			@title="Seasonal flair"
		/>
	</template>
}
