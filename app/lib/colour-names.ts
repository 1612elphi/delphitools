import { colornames } from 'color-name-list/bestof';
import { rgbToHex } from 'delphitools-v2/lib/colour-maths';
import { getSetting } from 'delphitools-v2/lib/settings/store';

interface NamedColour {
	name: string;
	hex: string;
	r: number;
	g: number;
	b: number;
}

const COLOURS: NamedColour[] = colornames.map((c) => {
	const hex = c.hex;
	const r = parseInt(hex.slice(1, 3), 16);
	const g = parseInt(hex.slice(3, 5), 16);
	const b = parseInt(hex.slice(5, 7), 16);
	return { name: c.name, hex, r, g, b };
});

function colourDistance(
	r1: number,
	g1: number,
	b1: number,
	r2: number,
	g2: number,
	b2: number,
): number {
	const dr = r1 - r2;
	const dg = g1 - g2;
	const db = b1 - b2;
	return dr * dr + dg * dg + db * db;
}

export function getColourName(hex: string): string {
	const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
	if (!match) return 'Unknown';

	const r = parseInt(match[1]!, 16);
	const g = parseInt(match[2]!, 16);
	const b = parseInt(match[3]!, 16);

	let closestName = 'Unknown';
	let minDistance = Infinity;

	for (const colour of COLOURS) {
		const distance = colourDistance(
			r,
			g,
			b,
			colour.r,
			colour.g,
			colour.b,
		);
		if (distance < minDistance) {
			minDistance = distance;
			closestName = colour.name;
		}
		if (distance === 0) break;
	}

	return closestName;
}

/** getColourName while colour.names is on; autotracked */
export function colourNamer(): typeof getColourName | undefined {
	return getSetting('colour.names') ? getColourName : undefined;
}

export const shownColourName = (hex: string) => colourNamer()?.(hex);

/** colourNamer for 0..1 channels (delphicanon Rgb) */
export function closestNamer():
	((colour: readonly [number, number, number]) => string) | undefined {
	return colourNamer() && closestName;
}

const closestName = ([r, g, b]: readonly [number, number, number]) =>
	getColourName(rgbToHex(r * 255, g * 255, b * 255));
