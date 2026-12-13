import Service from '@ember/service';
import {
	formatColour,
	type ColourNotation,
} from 'delphitools-v2/lib/colour-notation';
import { getSetting, setSetting } from 'delphitools-v2/lib/settings/store';

export default class ColourNotationService extends Service {
	get notation(): ColourNotation {
		return getSetting('colour.notation');
	}

	setNotation = (notation: ColourNotation) => {
		setSetting('colour.notation', notation);
	};

	format = (hex: string) => formatColour(hex, this.notation);
}

declare module '@ember/service' {
	interface Registry {
		'colour-notation': ColourNotationService;
	}
}
