import { parseHex, type Rgb } from 'delphicanon/lib/colour';
import { readColour } from 'delphitools-v2/components/tools/colour-atlas/atlas';
import type { SimulationType } from 'delphitools-v2/lib/colour-vision';

export { simulatePixels } from 'delphitools-v2/lib/colour-vision';

export interface VisionType {
	type: SimulationType;
	name: string;
	/** iOS ColourBlindnessType.shortDescription. */
	short: string;
	/** The web tool's badge; none for normal vision. */
	severity?: 'Partial' | 'Full';
}

export const visionTypes: VisionType[] = [
	{ type: 'normal', name: 'Normal Vision', short: 'Full colour vision' },
	{
		type: 'protanopia',
		name: 'Protanopia',
		short: 'Red-blind (~1% AMAB)',
		severity: 'Full',
	},
	{
		type: 'deuteranopia',
		name: 'Deuteranopia',
		short: 'Green-blind (~1% AMAB)',
		severity: 'Full',
	},
	{
		type: 'tritanopia',
		name: 'Tritanopia',
		short: 'Blue-blind (~0.003%)',
		severity: 'Full',
	},
	{
		type: 'protanomaly',
		name: 'Protanomaly',
		short: 'Red-weak (~1% AMAB)',
		severity: 'Partial',
	},
	{
		type: 'deuteranomaly',
		name: 'Deuteranomaly',
		short: 'Green-weak (~5% AMAB)',
		severity: 'Partial',
	},
	{
		type: 'tritanomaly',
		name: 'Tritanomaly',
		short: 'Blue-weak (~0.01%)',
		severity: 'Partial',
	},
	{
		type: 'achromatopsia',
		name: 'Achromatopsia',
		short: 'Total colour blindness (~0.003%)',
		severity: 'Full',
	},
];

export interface LaunchFlags {
	colour?: Rgb;
	type?: SimulationType;
	image: boolean;
	typeLater: boolean;
}

/**
 * The iOS launch arguments as query flags: ?cbsColour=<any notation>
 * ?cbsType=<index> ?cbsImage (a drawn sample) ?cbsTypeLater, plus the
 * carried ?color=<hex>.
 */
export function launchFlags(search: string): LaunchFlags {
	const query = new URLSearchParams(search);
	const typed = query.get('cbsColour');
	const carried = query.get('color');
	const index = Number(query.get('cbsType') ?? NaN);
	return {
		colour:
			(typed ? readColour(typed) : undefined) ??
			(carried ? parseHex(carried) : undefined),
		type: visionTypes[index]?.type,
		image: query.has('cbsImage'),
		typeLater: query.has('cbsTypeLater'),
	};
}
