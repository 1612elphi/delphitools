import type { ColourNotation } from 'delphitools-v2/lib/colour-notation';
import type { GuidesPref } from 'delphitools-v2/lib/substrata/guides-pref';
import type {
	CornerDotType,
	CornerSquareType,
	DotType,
} from 'delphitools-v2/components/tools/qr-genny/qr';
import { HERO_ART_IDS } from 'delphitools-v2/lib/hero-art';
import { LANGUAGES } from 'delphitools-v2/lib/transcribe';
import { isTapeId } from 'delphitools-v2/lib/tapes';
import {
	DEFAULT_THEME,
	isThemeId,
	type ThemeId,
} from 'delphitools-v2/lib/themes';

export const SCHEMA_VERSION = 1;

export interface SettingDef<T> {
	readonly default: T;
	valid(value: unknown): value is T;
}

function def<T>(value: T, valid: (v: unknown) => boolean): SettingDef<T> {
	return {
		default: Object.freeze(value),
		valid: valid as (v: unknown) => v is T,
	};
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

const isInt = (v: unknown, min: number, max: number): v is number =>
	Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

const bool = (value: boolean) => def(value, (v) => typeof v === 'boolean');

const text = (value: string, max = 200) =>
	def(value, (v) => typeof v === 'string' && v.length <= max);

const slug = (value: string) =>
	def(
		value,
		(v) =>
			typeof v === 'string' &&
			/^[a-z0-9][\w.-]{0,63}$/i.test(v),
	);

const int = (value: number, min: number, max: number) =>
	def(value, (v) => isInt(v, min, max));

function choice<const T extends readonly (string | number)[]>(
	options: T,
	value: T[number],
) {
	return def<T[number]>(value, (v) => options.includes(v as T[number]));
}

const list = (max = 500) =>
	def<readonly string[]>(
		[],
		(v) =>
			Array.isArray(v) &&
			v.length <= max &&
			v.every(
				(s) => typeof s === 'string' && s.length <= 200,
			),
	);

// 'auto' keeps each notation's own decimal count
const precision = (min: number, max: number) =>
	def<'auto' | number>('auto', (v) => v === 'auto' || isInt(v, min, max));

export const COLOUR_NOTATION_IDS = [
	'hex',
	'rgb',
	'hsl',
	'hsv',
	'rgb-decimal',
	'lab',
	'oklab',
	'oklch',
	'ycbcr',
] as const satisfies readonly ColourNotation[];

// paper-sizes unit order (PaperUnit index)
export const PAPER_UNITS = ['mm', 'in', 'eighths', 'pt', 'px'] as const;

export interface SavedPalette {
	name: string;
	colours: string[];
}

// qr.ts has the unions only; a missing member fails the type check
const allOf =
	<U extends string>() =>
	<const L extends readonly U[]>(
		list: L &
			([Exclude<U, L[number]>] extends [never]
				? unknown
				: never),
	): readonly string[] =>
		list;

const QR_DOTS = allOf<DotType>()([
	'square',
	'rounded',
	'dots',
	'classy',
	'classy-rounded',
	'extra-rounded',
	'diamond',
	'cushion',
]);
const QR_EYES = allOf<CornerSquareType>()([
	'square',
	'dot',
	'extra-rounded',
	'leaf',
	'shield',
	'diamond',
]);
const QR_PUPILS = allOf<CornerDotType>()([
	'square',
	'dot',
	'rounded',
	'diamond',
	'leaf',
	'cushion',
]);

export interface QrStyle {
	dotType: string;
	cornerSquareType: string;
	cornerDotType: string;
}

export interface PasswordDefaults {
	phrase: boolean;
	length: number;
	lowercase: boolean;
	uppercase: boolean;
	digits: boolean;
	symbols: boolean;
	excludeAmbiguous: boolean;
	words: number;
	separator: string;
	capitaliseFirst: boolean;
	trailingDigit: boolean;
}

const hasShape = (v: unknown, shape: Record<string, string>): boolean =>
	isRecord(v) &&
	Object.keys(shape).length === Object.keys(v).length &&
	Object.entries(shape).every(([k, type]) => typeof v[k] === type);

export const SCHEMA = {
	'appearance.mode': choice(['system', 'light', 'dark'], 'system'),
	'appearance.theme': def<ThemeId>(
		DEFAULT_THEME,
		(v) => typeof v === 'string' && isThemeId(v),
	),
	'appearance.backdrop': slug('none'),
	'appearance.heroArt': def<string>(
		'random',
		(v) =>
			v === 'random' ||
			(typeof v === 'string' && HERO_ART_IDS.includes(v)),
	),
	'appearance.tape': def<string>(
		'shuffle',
		(v) => v === 'shuffle' || isTapeId(v),
	),
	'appearance.hideHeroArt': bool(false),
	'appearance.monoFont': choice(['iosevka', 'system'], 'iosevka'),
	'appearance.uiFont': choice(
		['open-sans-condensed', 'system'],
		'open-sans-condensed',
	),
	'appearance.density': choice(['dense', 'comfortable'], 'dense'),
	'appearance.seasonalFlair': bool(true),
	'appearance.wideGamut': bool(false),

	'drawer.favourites': list(),
	'drawer.favouritesPosition': choice(['top', 'bottom'], 'top'),
	'drawer.showRecents': bool(true),
	'drawer.recents': list(50),
	'drawer.recentsCount': int(0, 0, 10),
	'drawer.remember': bool(true),
	'drawer.rememberCategory': bool(false),
	'drawer.lastCategory': def<string | null>(
		null,
		(v) => v === null || slug('').valid(v),
	),
	'drawer.categoryOrder': list(),
	'drawer.showExperiments': bool(true),
	'drawer.startPage': slug('home'),
	'drawer.favouriteShortcuts': bool(false),
	'drawer.searchShortcut': choice(['mod+k', '/', 'off'], 'mod+k'),
	// 0 is the kit width
	'drawer.width': int(0, 0, 800),

	'home.greatestHits': bool(true),
	'home.layout': choice(['default', 'compact'], 'default'),
	'home.whatsNewPill': bool(true),
	'home.pasteDetection': bool(true),

	'colour.notation': choice(COLOUR_NOTATION_IDS, 'hex'),
	'colour.secondaryNotation': choice(
		['none', ...COLOUR_NOTATION_IDS],
		'none',
	),
	'colour.names': bool(true),
	// 'auto' keeps each tool's own case
	'colour.hexCase': choice(['auto', 'lower', 'upper'], 'auto'),
	'colour.hexHash': bool(true),
	'colour.precision': precision(0, 6),
	'colour.savedPalettes': def<readonly SavedPalette[]>(
		[],
		(v) =>
			Array.isArray(v) &&
			v.length <= 500 &&
			v.every(
				(p) =>
					isRecord(p) &&
					typeof p.name === 'string' &&
					Array.isArray(p.colours) &&
					p.colours.every(
						(c) => typeof c === 'string',
					),
			),
	),
	'colour.contrastMethod': choice(['wcag2', 'apca'], 'wcag2'),

	// 'auto' keeps each tool's own format and quality
	'output.imageFormat': choice(
		['auto', 'png', 'jpeg', 'webp', 'avif', 'jxl'],
		'auto',
	),
	'output.imageQuality': def<'auto' | number>(
		'auto',
		(v) => v === 'auto' || isInt(v, 1, 100),
	),
	'output.fileNames': choice(['suffix', 'original'], 'suffix'),
	'output.saveOrShare': choice(['save', 'share', 'ask'], 'save'),
	'output.copyFeedback': bool(true),
	'output.autoCopy': bool(false),
	'output.paperSize': slug('a4'),
	'output.units': choice(PAPER_UNITS, 'mm'),
	'output.numberFormat': slug('system'),
	'output.dateFormat': slug('system'),
	'output.clock': choice(['system', '12', '24'], 'system'),
	'output.weekStart': choice(
		['system', 'monday', 'sunday', 'saturday'],
		'system',
	),

	'tools.whisperModel': choice(
		['fast', 'reasonable', 'accurate'],
		'reasonable',
	),
	// '' detects the language
	'tools.whisperLanguage': def<string>(
		'',
		(v) => v === '' || LANGUAGES.some((l) => l.code === v),
	),
	'tools.subtitleFormat': choice(['srt', 'vtt'], 'srt'),
	// birefnet buffer limit
	'tools.bgRemovalModel': def<string>(
		'briaai/RMBG-1.4',
		(v) =>
			typeof v === 'string' &&
			v.length <= 100 &&
			/^[\w.-]+\/[\w.-]+$/.test(v),
	),
	'tools.forceWasm': bool(false),
	'tools.commentAuthor': text(''),
	'tools.substrataGuides': def<GuidesPref>(
		{ rulers: false, guides: true, grid: false, snap: true },
		(v) =>
			hasShape(v, {
				rulers: 'boolean',
				guides: 'boolean',
				grid: 'boolean',
				snap: 'boolean',
			}),
	),
	'tools.substrataAutosave': bool(false),
	'tools.errataAutosave': bool(false),
	'tools.substrataIntro': bool(true),
	'tools.panelMemory': bool(true),
	'tools.qrStyle': def<QrStyle>(
		{
			dotType: 'square',
			cornerSquareType: 'square',
			cornerDotType: 'square',
		},
		(v) =>
			hasShape(v, {
				dotType: 'string',
				cornerSquareType: 'string',
				cornerDotType: 'string',
			}) &&
			QR_DOTS.includes((v as QrStyle).dotType) &&
			QR_EYES.includes((v as QrStyle).cornerSquareType) &&
			QR_PUPILS.includes((v as QrStyle).cornerDotType),
	),
	'tools.largeTypeTheme': int(0, 0, 99),
	// 'auto': sci-calc degrees, graph-calc radians
	'tools.angleUnit': choice(['auto', 'deg', 'rad'], 'auto'),
	// significant figures
	'tools.calculatorPrecision': precision(1, 17),
	'tools.timecodeFps': choice(
		[
			'23.976',
			'24',
			'25',
			'29.97ndf',
			'29.97df',
			'30',
			'50',
			'59.94ndf',
			'59.94df',
			'60',
		],
		'29.97df',
	),
	'tools.passwordDefaults': def<PasswordDefaults>(
		{
			phrase: false,
			length: 16,
			lowercase: true,
			uppercase: true,
			digits: true,
			symbols: true,
			excludeAmbiguous: true,
			words: 5,
			separator: '-',
			capitaliseFirst: true,
			trailingDigit: true,
		},
		(v) =>
			hasShape(v, {
				phrase: 'boolean',
				length: 'number',
				lowercase: 'boolean',
				uppercase: 'boolean',
				digits: 'boolean',
				symbols: 'boolean',
				excludeAmbiguous: 'boolean',
				words: 'number',
				separator: 'string',
				capitaliseFirst: 'boolean',
				trailingDigit: 'boolean',
			}),
	),
	'tools.jsonIndent': choice(['2', '4', 'tab', 'minify'], '2'),
	'tools.codeLigatures': bool(true),
	'tools.unitFavourites': list(),

	'privacy.rememberInputs': bool(true),

	'a11y.focusRing': choice(['default', 'always'], 'default'),
	'a11y.largerTargets': bool(false),
	'a11y.underlineLinks': bool(false),
	'a11y.sounds': bool(false),

	'system.jobNotifications': bool(false),
	'system.keepAwake': bool(false),
	// 0 is navigator.hardwareConcurrency
	'system.workerThreads': int(0, 0, 64),
	'system.developerMode': bool(false),

	'ui.canonExpanded': list(),
} as const;

export type Schema = typeof SCHEMA;
export type SettingId = keyof Schema;
export type SettingValue<K extends SettingId> =
	Schema[K] extends SettingDef<infer T> ? T : never;
export type SettingValues = { [K in SettingId]?: SettingValue<K> };

export const SETTING_IDS = Object.keys(SCHEMA) as SettingId[];

export const isSettingId = (id: string): id is SettingId =>
	Object.hasOwn(SCHEMA, id);

/** valid values only; unknown ids and invalid values are dropped */
export function validate(raw: unknown): {
	values: SettingValues;
	dropped: string[];
} {
	const values: Record<string, unknown> = {};
	const dropped: string[] = [];
	if (!isRecord(raw)) return { values, dropped };
	for (const [id, value] of Object.entries(raw)) {
		if (isSettingId(id) && SCHEMA[id].valid(value))
			values[id] = value;
		else dropped.push(id);
	}
	return { values: values, dropped };
}
