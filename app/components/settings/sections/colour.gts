import Component from '@glimmer/component';
import SavedPalettes from '../saved-palettes';
import {
	NOTATION_CHOICES,
	NotationPicker,
	SECONDARY_CHOICES,
	SecondaryNotationPicker,
	labelOf,
} from '../pickers';
import {
	GoRow,
	SegmentRow,
	SliderRow,
	SwitchRow,
	type SectionSignature,
} from '../rows';

const SUBTITLES = {
	notation: 'Change the primary colour format',
	secondaryNotation: 'Change the secondary colour format',
	names: 'Show the nearest named colour',
	hexCase: 'Set letter case for hex codes',
	hexHash: 'Set #-prefix for hex codes',
	precision: 'Show decimals in colour values',
	contrastMethod: 'Select which standard to use for contrast hazards',
	savedPalettes: 'List saved colour palettes',
};

const HEX_CASE = [
	{ value: 'auto', label: 'Auto' },
	{ value: 'lower', label: 'Lower' },
	{ value: 'upper', label: 'Upper' },
];

const CONTRAST = [
	{ value: 'wcag2', label: 'WCAG 2' },
	{ value: 'apca', label: 'APCA' },
];

export default class ColourSection extends Component<SectionSignature> {
	savedPalettes = () =>
		this.args.push?.({
			title: 'Saved palettes',
			component: SavedPalettes,
		});

	get notationName(): string {
		return (
			labelOf(
				NOTATION_CHOICES,
				this.args.draft.get('colour.notation'),
			) ?? ''
		);
	}

	notationPicker = () =>
		this.args.push?.({
			title: 'Primary notation',
			component: NotationPicker,
		});

	get secondaryName(): string {
		return (
			labelOf(
				SECONDARY_CHOICES,
				this.args.draft.get('colour.secondaryNotation'),
			) ?? ''
		);
	}

	secondaryPicker = () =>
		this.args.push?.({
			title: 'Secondary notation',
			component: SecondaryNotationPicker,
		});

	<template>
		<GoRow
			@title="Primary notation"
			@subtitle={{SUBTITLES.notation}}
			@detail={{this.notationName}}
			@onClick={{this.notationPicker}}
		/>
		<GoRow
			@title="Secondary notation"
			@subtitle={{SUBTITLES.secondaryNotation}}
			@detail={{this.secondaryName}}
			@onClick={{this.secondaryPicker}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="colour.names"
			@title="Colour names"
			@subtitle={{SUBTITLES.names}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="colour.hexCase"
			@title="Hex case"
			@subtitle={{SUBTITLES.hexCase}}
			@options={{HEX_CASE}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="colour.hexHash"
			@title="Hex hash"
			@subtitle={{SUBTITLES.hexHash}}
		/>
		<SliderRow
			@draft={{@draft}}
			@id="colour.precision"
			@title="Precision"
			@subtitle={{SUBTITLES.precision}}
			@min={{0}}
			@max={{6}}
			@auto="auto"
			@autoLabel="Auto"
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="colour.contrastMethod"
			@title="Contrast method"
			@subtitle={{SUBTITLES.contrastMethod}}
			@options={{CONTRAST}}
		/>
		<GoRow
			@title="Saved palettes"
			@subtitle={{SUBTITLES.savedPalettes}}
			@onClick={{this.savedPalettes}}
		/>
	</template>
}
