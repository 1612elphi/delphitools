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

const SUBTITLES = {
	// ∑CG: colour.notation subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it is the format colour tools show first
	//   sample: "The format colour tools show first"
	notation: '∑CG',
	// ∑CG: colour.secondaryNotation subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says a second format shows under the first
	//   sample: "A second format shown under the first"
	secondaryNotation: '∑CG',
	// ∑CG: colour.names subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says the nearest named colour shows beside values
	//   sample: "Shows the nearest named colour"
	names: '∑CG',
	// ∑CG: colour.hexCase subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it sets upper or lower case for hex codes
	//   sample: "Upper or lower case for hex codes"
	hexCase: '∑CG',
	// ∑CG: colour.hexHash subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says hex codes start with a hash sign
	//   sample: "Starts hex codes with #"
	hexHash: '∑CG',
	// ∑CG: colour.precision subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says how many decimals colour values show
	//   sample: "Decimals in colour values"
	precision: '∑CG',
	// ∑CG: colour.contrastMethod subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says which standard rates text contrast
	//   sample: "The standard that rates text contrast"
	contrastMethod: '∑CG',
	// ∑CG: colour.savedPalettes subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it lists and removes saved palettes
	//   sample: "Palettes you saved from colour tools"
	savedPalettes: '∑CG',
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
		<SelectRow
			@draft={{@draft}}
			@id="colour.precision"
			@title="Precision"
			@subtitle={{SUBTITLES.precision}}
			@options={{PRECISION}}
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
