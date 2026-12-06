import { parseHex } from 'delphicanon/lib/colour';

export interface Ink {
	name: string;
	hex: string;
}

// shortcut: screen values from the community riso-colors list, not Riso's own swatches; check against a printed chart
export const INKS: readonly Ink[] = [
	{ name: 'Black', hex: '#000000' },
	{ name: 'Burgundy', hex: '#914E72' },
	{ name: 'Blue', hex: '#0078BF' },
	{ name: 'Green', hex: '#00A95C' },
	{ name: 'Medium Blue', hex: '#3255A4' },
	{ name: 'Bright Red', hex: '#F15060' },
	{ name: 'Risofederal Blue', hex: '#3D5588' },
	{ name: 'Purple', hex: '#765BA7' },
	{ name: 'Teal', hex: '#00838A' },
	{ name: 'Flat Gold', hex: '#BB8B41' },
	{ name: 'Hunter Green', hex: '#407060' },
	{ name: 'Red', hex: '#FF665E' },
	{ name: 'Brown', hex: '#925F52' },
	{ name: 'Yellow', hex: '#FFE800' },
	{ name: 'Marine Red', hex: '#D2515E' },
	{ name: 'Orange', hex: '#FF6C2F' },
	{ name: 'Fluorescent Pink', hex: '#FF48B0' },
	{ name: 'Light Gray', hex: '#88898A' },
	{ name: 'Metallic Gold', hex: '#AC936E' },
	{ name: 'Crimson', hex: '#E45D50' },
	{ name: 'Fluorescent Orange', hex: '#FF7477' },
	{ name: 'Cornflower', hex: '#62A8E5' },
	{ name: 'Sky Blue', hex: '#4982CF' },
	{ name: 'Sea Blue', hex: '#0074A2' },
	{ name: 'Lake', hex: '#235BA8' },
	{ name: 'Indigo', hex: '#484D7A' },
	{ name: 'Midnight', hex: '#435060' },
	{ name: 'Mist', hex: '#D5E4C0' },
	{ name: 'Granite', hex: '#A5AAA8' },
	{ name: 'Charcoal', hex: '#70747C' },
	{ name: 'Smoky Teal', hex: '#5F8289' },
	{ name: 'Steel', hex: '#375E77' },
	{ name: 'Slate', hex: '#5E695E' },
	{ name: 'Turquoise', hex: '#00AA93' },
	{ name: 'Emerald', hex: '#19975D' },
	{ name: 'Grass', hex: '#397E58' },
	{ name: 'Forest', hex: '#516E5A' },
	{ name: 'Spruce', hex: '#4A635D' },
	{ name: 'Moss', hex: '#68724D' },
	{ name: 'Sea Foam', hex: '#62C2B1' },
	{ name: 'Kelly Green', hex: '#67B346' },
	{ name: 'Light Teal', hex: '#009DA5' },
	{ name: 'Ivy', hex: '#169B62' },
	{ name: 'Pine', hex: '#237E74' },
	{ name: 'Lagoon', hex: '#2F6165' },
	{ name: 'Violet', hex: '#9D7AD2' },
	{ name: 'Orchid', hex: '#AA60BF' },
	{ name: 'Plum', hex: '#845991' },
	{ name: 'Raisin', hex: '#775D7A' },
	{ name: 'Grape', hex: '#6C5D80' },
	{ name: 'Scarlet', hex: '#F65058' },
	{ name: 'Tomato', hex: '#D2515E' },
	{ name: 'Cranberry', hex: '#D1517A' },
	{ name: 'Maroon', hex: '#9E4C6E' },
	{ name: 'Raspberry Red', hex: '#D1517A' },
	{ name: 'Brick', hex: '#A75154' },
	{ name: 'Light Lime', hex: '#E3ED55' },
	{ name: 'Sunflower', hex: '#FFB511' },
	{ name: 'Melon', hex: '#FFAE3B' },
	{ name: 'Apricot', hex: '#F6A04D' },
	{ name: 'Paprika', hex: '#EE7F4B' },
	{ name: 'Pumpkin', hex: '#FF6F4C' },
	{ name: 'Bright Olive Green', hex: '#B49F29' },
	{ name: 'Bright Gold', hex: '#BA8032' },
	{ name: 'Copper', hex: '#BD6439' },
	{ name: 'Mahogany', hex: '#8E595A' },
	{ name: 'Bisque', hex: '#F2CDCF' },
	{ name: 'Bubble Gum', hex: '#F984CA' },
	{ name: 'Light Mauve', hex: '#E6B5C9' },
	{ name: 'Dark Mauve', hex: '#BD8CA6' },
	{ name: 'Wine', hex: '#914E72' },
	{ name: 'Gray', hex: '#928D88' },
	{ name: 'Coral', hex: '#FF8E91' },
	{ name: 'White', hex: '#FFFFFF' },
	{ name: 'Aqua', hex: '#5EC8E5' },
	{ name: 'Mint', hex: '#82D8D5' },
	{ name: 'Fluorescent Yellow', hex: '#FFE916' },
	{ name: 'Fluorescent Red', hex: '#FF4C65' },
	{ name: 'Fluorescent Green', hex: '#44D62C' },
];

/** Hue from red round to violet, then the near greys from light to dark. */
export function byHue(inks: readonly Ink[]): Ink[] {
	const keyed = inks.map((ink) => {
		const [r, g, b] = parseHex(ink.hex)!;
		const max = Math.max(r, g, b);
		const chroma = max - Math.min(r, g, b);
		if (chroma < 0.08) return { ink, key: 2 - (r + g + b) / 3 };
		const hue =
			max === r
				? ((g - b) / chroma + 6) % 6
				: max === g
					? (b - r) / chroma + 2
					: (r - g) / chroma + 4;
		return { ink, key: hue / 6 };
	});
	return keyed.sort((a, b) => a.key - b.key).map(({ ink }) => ink);
}

export const INKS_BY_HUE = byHue(INKS);
