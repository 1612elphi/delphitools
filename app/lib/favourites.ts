import { getSetting, setSetting } from 'delphitools-v2/lib/settings/store';
import { getToolById } from 'delphitools-v2/lib/tools';

/** known tool ids only, first occurrence kept */
export function cleanToolIds(ids: readonly string[]): string[] {
	return [...new Set(ids)].filter((id) => !!getToolById(id));
}

export function listFavourites(): string[] {
	return cleanToolIds(getSetting('drawer.favourites'));
}

export function hasFavourite(id: string): boolean {
	return listFavourites().includes(id);
}

export function addFavourite(id: string): void {
	if (!getToolById(id) || hasFavourite(id)) return;
	setSetting('drawer.favourites', [...listFavourites(), id]);
}

export function removeFavourite(id: string): void {
	setSetting(
		'drawer.favourites',
		listFavourites().filter((f) => f !== id),
	);
}

export function toggleFavourite(id: string): void {
	if (hasFavourite(id)) removeFavourite(id);
	else addFavourite(id);
}

/** index is clamped to the list */
export function moveFavourite(id: string, index: number): void {
	const list = listFavourites();
	const from = list.indexOf(id);
	if (from < 0) return;
	list.splice(from, 1);
	list.splice(Math.max(0, Math.min(index, list.length)), 0, id);
	setSetting('drawer.favourites', list);
}

/** order first, unknown ids ignored, the rest after in their given order */
export function orderCategories<T extends { id: string }>(
	categories: readonly T[],
	order: readonly string[],
): T[] {
	const rank = (cat: T) => {
		const i = order.indexOf(cat.id);
		return i < 0 ? order.length : i;
	};
	return [...categories].sort((a, b) => rank(a) - rank(b));
}
