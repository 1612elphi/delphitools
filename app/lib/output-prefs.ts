import { getSetting } from './settings/store';
import type { SettingValue } from './settings/schema';

export type PreferredFormat = Exclude<
	SettingValue<'output.imageFormat'>,
	'auto'
>;

/** the tool's id for the chosen format; `fallback` for auto or unsupported */
export function startFormat<T>(
	ids: Partial<Record<PreferredFormat, T>>,
	fallback: T,
	chosen = getSetting('output.imageFormat'),
): T {
	return (chosen === 'auto' ? undefined : ids[chosen]) ?? fallback;
}

/** 1..100; `fallback` for auto */
export function startQuality(fallback: number): number {
	const chosen = getSetting('output.imageQuality');
	return chosen === 'auto' ? fallback : chosen;
}

/** `stem-suffix.ext`, or `stem.ext` when file names keep the original */
export function outputFileName(
	stem: string,
	suffix: string,
	ext: string,
	mode = getSetting('output.fileNames'),
): string {
	return mode === 'original' || !suffix
		? `${stem}.${ext}`
		: `${stem}-${suffix}.${ext}`;
}

// 'ask' has no design yet and saves like 'save'
export function shouldShare(
	file: File,
	mode = getSetting('output.saveOrShare'),
	nav:
		| Partial<Pick<Navigator, 'canShare'>>
		| undefined = globalThis.navigator,
): boolean {
	if (mode !== 'share' || typeof nav?.canShare !== 'function')
		return false;
	try {
		return nav.canShare({ files: [file] });
	} catch {
		return false;
	}
}

export function copyFeedback(): boolean {
	return getSetting('output.copyFeedback');
}

/** writes `text` when auto-copy is on; false when off or refused */
export async function autoCopy(text: string): Promise<boolean> {
	if (!getSetting('output.autoCopy')) return false;
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}
