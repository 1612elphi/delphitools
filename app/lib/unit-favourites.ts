import { getSetting, setSetting } from 'delphitools-v2/lib/settings/store';

/** a pinned conversion: unit-converter category name and unit symbols */
export interface UnitPair {
	category: string;
	from: string;
	to: string;
}

export const unitFavouriteId = ({ category, from, to }: UnitPair) =>
	`${category}:${from}>${to}`;

export const hasUnitFavourite = (pair: UnitPair) =>
	getSetting('tools.unitFavourites').includes(unitFavouriteId(pair));

/** past the schema's list limit the setting refuses the write */
export function addUnitFavourite(pair: UnitPair): void {
	const ids = getSetting('tools.unitFavourites');
	const id = unitFavouriteId(pair);
	if (!ids.includes(id)) setSetting('tools.unitFavourites', [...ids, id]);
}

export function removeUnitFavourite(pair: UnitPair): void {
	const id = unitFavouriteId(pair);
	setSetting(
		'tools.unitFavourites',
		getSetting('tools.unitFavourites').filter((i) => i !== id),
	);
}
