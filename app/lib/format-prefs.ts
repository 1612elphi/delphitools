import {
	DEFAULT_COLOUR_PRECISION,
	type ColourFormatOptions,
} from './colour-notation';

export interface FormatPrefs extends Required<ColourFormatOptions> {
	colourPrecision: typeof DEFAULT_COLOUR_PRECISION;
	numberFormat: 'point' | 'comma';
	dateFormat: 'locale' | 'iso';
	clock: 'locale' | '12' | '24';
	weekStart: 'monday' | 'sunday';
}

export const DEFAULT_FORMAT_PREFS: FormatPrefs = {
	hexCase: 'lower',
	hexHash: true,
	colourPrecision: DEFAULT_COLOUR_PRECISION,
	numberFormat: 'point',
	dateFormat: 'locale',
	clock: 'locale',
	weekStart: 'monday',
};

const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** `decimals` fixes the fraction digits; unset prints up to 20. */
export function formatNumber(
	value: number,
	prefs: Pick<FormatPrefs, 'numberFormat'>,
	decimals?: number,
): string {
	const key = String(decimals);
	let format = numberFormats.get(key);
	if (!format) {
		format = new Intl.NumberFormat('en-US', {
			minimumFractionDigits: decimals ?? 0,
			maximumFractionDigits: decimals ?? 20,
			signDisplay: 'negative',
		});
		numberFormats.set(key, format);
	}
	const text = format.format(value);
	return prefs.numberFormat === 'comma'
		? text.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.'))
		: text;
}

function dateFormat(
	locale: string | undefined,
	options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
	const key = `${locale}|${JSON.stringify(options)}`;
	let format = dateFormats.get(key);
	if (!format) {
		format = new Intl.DateTimeFormat(locale, options);
		dateFormats.set(key, format);
	}
	return format;
}

/** Local calendar date; `locale` unset means the browser's. Invalid dates give ''. */
export function formatDate(
	date: Date,
	prefs: Pick<FormatPrefs, 'dateFormat'>,
	locale?: string,
): string {
	if (Number.isNaN(date.getTime())) return '';
	if (prefs.dateFormat === 'locale')
		return dateFormat(locale, { dateStyle: 'medium' }).format(date);
	// ponytail: years 0-9999 only, ISO expanded years (+/-YYYYYY) if needed
	const y = String(date.getFullYear()).padStart(4, '0');
	const m = String(date.getMonth() + 1).padStart(2, '0');
	const d = String(date.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

/** Local time of day; `locale` unset means the browser's. Invalid dates give ''. */
export function formatTime(
	date: Date,
	prefs: Pick<FormatPrefs, 'clock'>,
	locale?: string,
	seconds = false,
): string {
	if (Number.isNaN(date.getTime())) return '';
	const options: Intl.DateTimeFormatOptions = {
		hour: prefs.clock === '24' ? '2-digit' : 'numeric',
		minute: '2-digit',
	};
	if (seconds) options.second = '2-digit';
	if (prefs.clock !== 'locale')
		options.hourCycle = prefs.clock === '12' ? 'h12' : 'h23';
	return dateFormat(locale, options).format(date);
}

/** `Date#getDay` indices (0 is Sunday) in display order. */
export function weekdayOrder(prefs: Pick<FormatPrefs, 'weekStart'>): number[] {
	return prefs.weekStart === 'sunday'
		? [0, 1, 2, 3, 4, 5, 6]
		: [1, 2, 3, 4, 5, 6, 0];
}

/** Local midnight on the first day of the week that contains `date`. */
export function startOfWeek(
	date: Date,
	prefs: Pick<FormatPrefs, 'weekStart'>,
): Date {
	const first = prefs.weekStart === 'sunday' ? 0 : 1;
	const back = (date.getDay() - first + 7) % 7;
	return new Date(
		date.getFullYear(),
		date.getMonth(),
		date.getDate() - back,
	);
}
