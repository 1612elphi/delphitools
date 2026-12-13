import { cleanToolIds } from 'delphitools-v2/lib/favourites';
import { getSetting, setSetting } from 'delphitools-v2/lib/settings/store';
import { getToolById } from 'delphitools-v2/lib/tools';

// the drawer.recentsCount maximum
const KEEP = 10;

export function pushRecent(list: readonly string[], id: string): string[] {
	return [id, ...list.filter((r) => r !== id)].slice(0, KEEP);
}

export function recordRecent(id: string): void {
	if (!getToolById(id)) return;
	const list = getSetting('drawer.recents');
	if (list[0] === id) return;
	setSetting('drawer.recents', pushRecent(cleanToolIds(list), id));
}

/** most recent first, drawer.recentsCount long */
export function listRecents(): string[] {
	return cleanToolIds(getSetting('drawer.recents')).slice(
		0,
		getSetting('drawer.recentsCount'),
	);
}

export function clearRecents(): void {
	setSetting('drawer.recents', []);
}

/** the URL drawer.startPage sends a first load of / to, or null for home */
export function startPageHref(
	startPage: string,
	recents: readonly string[],
): string | null {
	const id = startPage === 'last' ? recents[0] : startPage;
	if (!id || id === 'home') return null;
	const tool = getToolById(id);
	if (!tool || tool.external || tool.magazine) return null;
	return tool.href;
}
