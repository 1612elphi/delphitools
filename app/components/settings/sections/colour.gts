import Component from '@glimmer/component';
import { COLOUR_NOTATIONS } from 'delphitools-v2/lib/colour-notation';
import SavedPalettes from '../saved-palettes';
import {
	GoRow,
	SegmentRow,
	SelectRow,
	SwitchRow,
	type SectionSignature,
} from '../rows';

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

const PRECISION = [
	{ value: 'auto', label: 'Auto' },
	...[0, 1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: String(n) })),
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
			@options={{NOTATIONS}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="colour.secondaryNotation"
			@title="Secondary notation"
			@options={{SECONDARY}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="colour.names"
			@title="Colour names"
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="colour.hexCase"
			@title="Hex case"
			@options={{HEX_CASE}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="colour.hexHash"
			@title="Hex hash"
		/>
		<SelectRow
			@draft={{@draft}}
			@id="colour.precision"
			@title="Precision"
			@options={{PRECISION}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="colour.contrastMethod"
			@title="Contrast method"
			@options={{CONTRAST}}
		/>
		<GoRow
			@title="Saved palettes"
			@onClick={{this.savedPalettes}}
		/>
	</template>
}
