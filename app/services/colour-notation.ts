import Service from '@ember/service';
import {
	colourOptions,
	formatColour,
	type ColourFormatOptions,
	type ColourNotation,
} from 'delphitools-v2/lib/colour-notation';
import { getSetting, setSetting } from 'delphitools-v2/lib/settings/store';

export default class ColourNotationService extends Service {
	get notation(): ColourNotation {
		return getSetting('colour.notation');
	}

	/** undefined when colour.secondaryNotation is 'none' */
	get secondaryNotation(): ColourNotation | undefined {
		const notation = getSetting('colour.secondaryNotation');
		return notation === 'none' ? undefined : notation;
	}

	get options(): ColourFormatOptions {
		return colourOptions({
			hexCase: getSetting('colour.hexCase'),
			hexHash: getSetting('colour.hexHash'),
			precision: getSetting('colour.precision'),
		});
	}

	setNotation = (notation: ColourNotation) => {
		setSetting('colour.notation', notation);
	};

	format = (hex: string) =>
		formatColour(hex, this.notation, this.options);

	formatIn = (hex: string, notation: ColourNotation) =>
		formatColour(hex, notation, this.options);

	/** undefined when there is no secondary notation */
	formatSecondary = (hex: string) => {
		const notation = this.secondaryNotation;
		return notation && formatColour(hex, notation, this.options);
	};
}

declare module '@ember/service' {
	interface Registry {
		'colour-notation': ColourNotationService;
	}
}
