import Component from '@glimmer/component';
import { COLOUR_NOTATIONS } from 'delphitools-v2/lib/colour-notation';
import SavedPalettes from '../saved-palettes';
import {
	GoRow,
	SegmentRow,
	SelectRow,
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

const NOTATIONS = COLOUR_NOTATIONS.map((n) => ({
	value: n.id,
	label: n.label,
}));

const SECONDARY = [{ value: 'none', label: 'None' }, ...NOTATIONS];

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

	<template>
		<SelectRow
			@draft={{@draft}}
			@id="colour.notation"
			@title="Primary notation"
			@subtitle={{SUBTITLES.notation}}
			@options={{NOTATIONS}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="colour.secondaryNotation"
			@title="Secondary notation"
			@subtitle={{SUBTITLES.secondaryNotation}}
			@options={{SECONDARY}}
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
