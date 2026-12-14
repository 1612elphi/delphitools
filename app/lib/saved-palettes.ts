import type { SavedPalette } from 'delphitools-v2/lib/settings/schema';
import { getSetting, setSetting } from 'delphitools-v2/lib/settings/store';

export const listPalettes = (): readonly SavedPalette[] =>
	getSetting('colour.savedPalettes');

/** the name is the key: saving under a taken name replaces that palette in place */
export function savePalette(name: string, colours: readonly string[]): void {
	const palette = { name, colours: [...colours] };
	const list = listPalettes();
	const at = list.findIndex((p) => p.name === name);
	setSetting(
		'colour.savedPalettes',
		at < 0
			? [...list, palette]
			: list.map((p, i) => (i === at ? palette : p)),
	);
}

export function removePalette(name: string): void {
	setSetting(
		'colour.savedPalettes',
		listPalettes().filter((p) => p.name !== name),
	);
}

/** false when `from` is missing or `to` is taken by another palette */
export function renamePalette(from: string, to: string): boolean {
	const list = listPalettes();
	if (!list.some((p) => p.name === from)) return false;
	if (from !== to && list.some((p) => p.name === to)) return false;
	setSetting(
		'colour.savedPalettes',
		list.map((p) => (p.name === from ? { ...p, name: to } : p)),
	);
	return true;
}
