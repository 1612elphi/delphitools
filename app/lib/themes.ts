import { THEMES } from './themes-data';

export { THEMES };
export type ThemeId = (typeof THEMES)[number]['id'];
export type MonoFont = 'iosevka' | 'system';

export const DEFAULT_THEME: ThemeId = 'default';

export function isThemeId(id: string): id is ThemeId {
	return THEMES.some((t) => t.id === id);
}

// the default theme is the stylesheet's own tokens, so it sets no attribute
export function applyTheme(id: string): void {
	const root = document.documentElement;
	if (id === DEFAULT_THEME || !isThemeId(id)) delete root.dataset.theme;
	else root.dataset.theme = id;
}

export function applyMonoFont(font: MonoFont): void {
	const root = document.documentElement;
	if (font === 'system') root.dataset.mono = 'system';
	else delete root.dataset.mono;
}
