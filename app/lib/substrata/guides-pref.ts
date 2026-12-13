import { SCHEMA } from 'delphitools-v2/lib/settings/schema';
import {
	getSetting,
	setSetting,
	subscribeSettings,
} from 'delphitools-v2/lib/settings/store';

export interface GuidesPref {
	rulers: boolean;
	guides: boolean;
	grid: boolean;
	snap: boolean;
}

export const GRID_SIZE = 50;

// iOS AppSettings.rulers defaults off
export const DEFAULTS: GuidesPref = SCHEMA['tools.substrataGuides'].default;

export function getGuides(): GuidesPref {
	return getSetting('tools.substrataGuides');
}

export function subscribeGuides(listener: () => void): () => void {
	return subscribeSettings((ids) => {
		if (ids.includes('tools.substrataGuides')) listener();
	});
}

export function toggleGuide(key: keyof GuidesPref): void {
	const pref = getGuides();
	setSetting('tools.substrataGuides', { ...pref, [key]: !pref[key] });
}
