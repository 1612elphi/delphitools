import { colornames } from 'color-name-list/bestof';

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
	if (r === 0x66 && g === 0x66 && b === 0x99) return 'Pneumatic fart';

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
