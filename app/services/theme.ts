import Service from '@ember/service';
import type Owner from '@ember/owner';
import { tracked } from '@glimmer/tracking';
import { applyMonoFont, applyTheme } from 'delphitools-v2/lib/themes';
import {
	getSetting,
	setSetting,
	subscribeSettings,
} from 'delphitools-v2/lib/settings/store';
import type { SettingId } from 'delphitools-v2/lib/settings/schema';

const DARK_QUERY = '(prefers-color-scheme: dark)';

const DISPLAY_IDS: SettingId[] = [
	'appearance.density',
	'appearance.reduceMotion',
	'a11y.focusRing',
	'a11y.largerTargets',
	'a11y.underlineLinks',
	'tools.codeLigatures',
];

// index.html repeats this mapping before render; defaults set no attribute
export function displayAttributes(): Record<string, string | null> {
	const motion = getSetting('appearance.reduceMotion');
	return {
		density:
			getSetting('appearance.density') === 'comfortable'
				? 'comfortable'
				: null,
		motion: motion === 'system' ? null : motion,
		focus:
			getSetting('a11y.focusRing') === 'always'
				? 'always'
				: null,
		targets: getSetting('a11y.largerTargets') ? 'large' : null,
		links: getSetting('a11y.underlineLinks') ? 'underline' : null,
		ligatures: getSetting('tools.codeLigatures') ? null : 'off',
	};
}

function applyDisplay(): void {
	const root = document.documentElement;
	for (const [name, value] of Object.entries(displayAttributes())) {
		if (value) root.setAttribute(`data-${name}`, value);
		else root.removeAttribute(`data-${name}`);
	}
}

// index.html sets the first .dark/.light before render
export default class ThemeService extends Service {
	@tracked systemDark = false;
	private teardown?: () => void;

	constructor(owner: Owner) {
		super(owner);
		if (typeof window === 'undefined') return;
		applyTheme(getSetting('appearance.theme'));
		applyMonoFont(getSetting('appearance.monoFont'));
		applyDisplay();
		const unsubscribe = subscribeSettings((ids) => {
			if (ids.some((id) => DISPLAY_IDS.includes(id)))
				applyDisplay();
			if (ids.includes('appearance.mode')) this.apply();
			if (ids.includes('appearance.theme'))
				applyTheme(getSetting('appearance.theme'));
			if (ids.includes('appearance.monoFont'))
				applyMonoFont(
					getSetting('appearance.monoFont'),
				);
		});
		const query = window.matchMedia?.(DARK_QUERY);
		if (!query) {
			this.teardown = unsubscribe;
			return;
		}
		this.systemDark = query.matches;
		const onChange = (event: MediaQueryListEvent) => {
			this.systemDark = event.matches;
			this.apply();
		};
		query.addEventListener('change', onChange);
		this.teardown = () => {
			query.removeEventListener('change', onChange);
			unsubscribe();
		};
	}

	willDestroy() {
		super.willDestroy();
		this.teardown?.();
	}

	get mode() {
		return getSetting('appearance.mode');
	}

	get dark(): boolean {
		const mode = this.mode;
		return (
			mode === 'dark' ||
			(mode === 'system' && this.systemDark)
		);
	}

	toggle = () => {
		setSetting('appearance.mode', this.dark ? 'light' : 'dark');
	};

	private apply() {
		const dark = this.dark;
		document.documentElement.classList.toggle('dark', dark);
		document.documentElement.classList.toggle('light', !dark);
	}
}

declare module '@ember/service' {
	interface Registry {
		theme: ThemeService;
	}
}
