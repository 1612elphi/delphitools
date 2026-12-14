import { module, test } from 'qunit';
import {
	COLOUR_NOTATIONS,
	formatColour,
} from 'delphitools-v2/lib/colour-notation';
import {
	DEFAULT_FORMAT_PREFS,
	formatDate,
	formatNumber,
	formatTime,
	startOfWeek,
	weekdayOrder,
} from 'delphitools-v2/lib/format-prefs';

// output of formatColour before the options parameter existed
const PINNED: Record<string, string[]> = {
	'#000000': [
		'#000000',
		'rgb(0, 0, 0)',
		'rgb(0.0000, 0.0000, 0.0000)',
		'hsl(0.0, 0.0%, 0.0%)',
		'hsv(0.0, 0.0%, 0.0%)',
		'lab(0.00 0.00 0.00)',
		'oklab(0.0000 0.0000 0.0000)',
		'oklch(0.0000 0.0000 0.0)',
		'ycbcr(16, 128, 128)',
	],
	'#ffffff': [
		'#ffffff',
		'rgb(255, 255, 255)',
		'rgb(1.0000, 1.0000, 1.0000)',
		'hsl(0.0, 0.0%, 100.0%)',
		'hsv(0.0, 0.0%, 100.0%)',
		'lab(100.00 0.00 0.00)',
		'oklab(1.0000 0.0000 0.0000)',
		'oklch(1.0000 0.0000 89.9)',
		'ycbcr(235, 128, 128)',
	],
	'#3b82f6': [
		'#3b82f6',
		'rgb(59, 130, 246)',
		'rgb(0.2314, 0.5098, 0.9647)',
		'hsl(217.2, 91.2%, 59.8%)',
		'hsv(217.2, 76.0%, 96.5%)',
		'lab(55.63 17.54 -64.42)',
		'oklab(0.6231 -0.0332 -0.1851)',
		'oklch(0.6231 0.1880 259.8)',
		'ycbcr(121, 189, 89)',
	],
	'#FF0000': [
		'#FF0000',
		'rgb(255, 0, 0)',
		'rgb(1.0000, 0.0000, 0.0000)',
		'hsl(0.0, 100.0%, 50.0%)',
		'hsv(0.0, 100.0%, 100.0%)',
		'lab(53.24 80.09 67.20)',
		'oklab(0.6280 0.2249 0.1258)',
		'oklch(0.6280 0.2577 29.2)',
		'ycbcr(81, 90, 240)',
	],
	'#7f7f80': [
		'#7f7f80',
		'rgb(127, 127, 128)',
		'rgb(0.4980, 0.4980, 0.5020)',
		'hsl(240.0, 0.4%, 50.0%)',
		'hsv(240.0, 0.8%, 50.2%)',
		'lab(53.22 0.20 -0.54)',
		'oklab(0.5968 0.0004 -0.0014)',
		'oklch(0.5968 0.0015 286.4)',
		'ycbcr(125, 128, 128)',
	],
	abc123: [
		'abc123',
		'rgb(171, 193, 35)',
		'rgb(0.6706, 0.7569, 0.1373)',
		'hsl(68.4, 69.3%, 44.7%)',
		'hsv(68.4, 81.9%, 75.7%)',
		'lab(74.14 -26.20 69.13)',
		'oklab(0.7681 -0.0794 0.1499)',
		'oklch(0.7681 0.1696 117.9)',
		'ycbcr(161, 62, 130)',
	],
	nope: Array<string>(9).fill('nope'),
};

const ORDER = [
	'hex',
	'rgb',
	'rgb-decimal',
	'hsl',
	'hsv',
	'lab',
	'oklab',
	'oklch',
	'ycbcr',
] as const;

const point = { numberFormat: 'point' } as const;
const comma = { numberFormat: 'comma' } as const;

module('Unit | lib | format-prefs', function () {
	test('formatColour without options matches the pinned output', function (assert) {
		assert.deepEqual(
			COLOUR_NOTATIONS.map((n) => n.id).sort(),
			[...ORDER].sort(),
		);
		for (const [hex, expected] of Object.entries(PINNED))
			ORDER.forEach((id, i) =>
				assert.strictEqual(
					formatColour(hex, id),
					expected[i],
					`${hex} ${id}`,
				),
			);
	});

	test('default prefs give the pinned output for app-generated hex', function (assert) {
		for (const hex of [
			'#000000',
			'#ffffff',
			'#3b82f6',
			'#FF0000',
			'#7f7f80',
		])
			ORDER.forEach((id, i) =>
				assert.strictEqual(
					formatColour(
						hex,
						id,
						DEFAULT_FORMAT_PREFS,
					),
					PINNED[hex]![i],
				),
			);
	});

	test('hex case and hash', function (assert) {
		const cases: [string, 'upper' | 'lower', boolean, string][] = [
			['#3b82f6', 'upper', true, '#3B82F6'],
			['#3b82f6', 'upper', false, '3B82F6'],
			['#3B82F6', 'lower', true, '#3b82f6'],
			['3B82F6', 'lower', true, '#3b82f6'],
			['3b82f6', 'lower', false, '3b82f6'],
		];
		for (const [hex, hexCase, hexHash, out] of cases)
			assert.strictEqual(
				formatColour(hex, 'hex', { hexCase, hexHash }),
				out,
			);
		assert.strictEqual(
			formatColour('#3b82f6', 'hex', { hexCase: 'upper' }),
			'#3B82F6',
			'hash unset keeps the input form',
		);
		assert.strictEqual(
			formatColour('3b82f6', 'hex', { hexCase: 'upper' }),
			'3B82F6',
		);
		assert.strictEqual(
			formatColour('#abc', 'hex', {
				hexCase: 'upper',
				hexHash: false,
			}),
			'#abc',
			'invalid hex is returned unchanged',
		);
		assert.strictEqual(
			formatColour('#3b82f6', 'rgb', { hexCase: 'upper' }),
			'rgb(59, 130, 246)',
			'hex prefs leave other notations alone',
		);
	});

	test('colour precision per notation', function (assert) {
		const hex = '#3b82f6';
		const zero = {
			'rgb-decimal': 0,
			hsl: 0,
			hsv: 0,
			lab: 0,
			oklab: 0,
			oklch: 0,
			'oklch-hue': 0,
		};
		const expected0 = {
			'rgb-decimal': 'rgb(0, 1, 1)',
			hsl: 'hsl(217, 91%, 60%)',
			hsv: 'hsv(217, 76%, 96%)',
			lab: 'lab(56 18 -64)',
			oklab: 'oklab(1 0 0)',
			oklch: 'oklch(1 0 260)',
		};
		for (const [id, out] of Object.entries(expected0))
			assert.strictEqual(
				formatColour(
					hex,
					id as keyof typeof expected0,
					{
						colourPrecision: zero,
					},
				),
				out,
				id,
			);
		assert.strictEqual(
			formatColour(hex, 'hsl', {
				colourPrecision: { hsl: 3 },
			}),
			'hsl(217.219, 91.220%, 59.804%)',
		);
		assert.strictEqual(
			formatColour(hex, 'oklch', {
				colourPrecision: { oklch: 2 },
			}),
			'oklch(0.62 0.19 259.8)',
			'a partial record keeps the other defaults',
		);
		assert.strictEqual(
			formatColour(hex, 'oklch', {
				colourPrecision: { 'oklch-hue': 3 },
			}),
			'oklch(0.6231 0.1880 259.815)',
		);
		assert.strictEqual(
			formatColour(hex, 'ycbcr', { colourPrecision: zero }),
			'ycbcr(121, 189, 89)',
			'ycbcr stays 8-bit integer',
		);
		assert.strictEqual(
			formatColour('#ff0000', 'lab', {
				colourPrecision: { lab: 0 },
			}),
			'lab(53 80 67)',
		);
		assert.strictEqual(
			formatColour('#7f7f80', 'oklab', {
				colourPrecision: { oklab: 2 },
			}),
			'oklab(0.60 0.00 0.00)',
			'negative zero is dropped',
		);
	});

	test('a hue that rounds to 360 prints as 0', function (assert) {
		// hue 359.76
		assert.strictEqual(
			formatColour('#ff0001', 'hsl', {
				colourPrecision: { hsl: 0 },
			}),
			'hsl(0, 100%, 50%)',
		);
		assert.strictEqual(
			formatColour('#ff0001', 'hsv', {
				colourPrecision: { hsv: 0 },
			}),
			'hsv(0, 100%, 100%)',
		);
		assert.strictEqual(
			formatColour('#ff0001', 'hsl'),
			'hsl(359.8, 100.0%, 50.0%)',
		);
		// oklch hue 359.96
		assert.strictEqual(
			formatColour('#26000f', 'oklch'),
			'oklch(0.1740 0.0705 0.0)',
		);
	});

	test('number format: point and comma', function (assert) {
		assert.strictEqual(
			formatNumber(1234567.891, point),
			'1,234,567.891',
		);
		assert.strictEqual(
			formatNumber(1234567.891, comma),
			'1.234.567,891',
		);
		assert.strictEqual(
			formatNumber(-1234.5, point, 2),
			'-1,234.50',
		);
		assert.strictEqual(
			formatNumber(-1234.5, comma, 2),
			'-1.234,50',
		);
		assert.strictEqual(formatNumber(999, comma), '999');
		assert.strictEqual(formatNumber(1000, comma), '1.000');
		assert.strictEqual(
			formatNumber(1e21, point),
			'1,000,000,000,000,000,000,000',
		);
		assert.strictEqual(
			formatNumber(0.1 + 0.2, point),
			'0.30000000000000004',
		);
	});

	test('number format: zero, NaN, Infinity', function (assert) {
		assert.strictEqual(formatNumber(0, point), '0');
		assert.strictEqual(formatNumber(-0, point), '0');
		assert.strictEqual(formatNumber(-0.0001, point, 2), '0.00');
		assert.strictEqual(formatNumber(0, comma, 2), '0,00');
		assert.strictEqual(formatNumber(NaN, point), 'NaN');
		assert.strictEqual(formatNumber(NaN, comma), 'NaN');
		assert.strictEqual(formatNumber(Infinity, comma), '∞');
		assert.strictEqual(formatNumber(-Infinity, point), '-∞');
	});

	test('number format: rounding at .5 is half away from zero', function (assert) {
		assert.strictEqual(formatNumber(0.5, point, 0), '1');
		assert.strictEqual(formatNumber(1.5, point, 0), '2');
		assert.strictEqual(formatNumber(2.5, point, 0), '3');
		assert.strictEqual(formatNumber(-2.5, point, 0), '-3');
		assert.strictEqual(formatNumber(0.125, comma, 2), '0,13');
		assert.strictEqual(formatNumber(1.005, point, 2), '1.01');
	});

	test('date format: iso', function (assert) {
		const iso = { dateFormat: 'iso' } as const;
		assert.strictEqual(
			formatDate(new Date(2026, 0, 5, 9), iso),
			'2026-01-05',
		);
		assert.strictEqual(
			formatDate(new Date(2026, 11, 31, 23, 59, 59), iso),
			'2026-12-31',
		);
		assert.strictEqual(
			formatDate(new Date(2027, 0, 1, 0, 0, 0), iso),
			'2027-01-01',
		);
		// EU and US DST transitions: local date, not the UTC one
		assert.strictEqual(
			formatDate(new Date(2026, 2, 29, 0, 30), iso),
			'2026-03-29',
		);
		assert.strictEqual(
			formatDate(new Date(2026, 9, 25, 23, 30), iso),
			'2026-10-25',
		);
		assert.strictEqual(
			formatDate(new Date(2026, 2, 8, 0, 30), iso),
			'2026-03-08',
		);
		assert.strictEqual(formatDate(new Date(NaN), iso), '');
	});

	test('date format: locale', function (assert) {
		const loc = { dateFormat: 'locale' } as const;
		const date = new Date(2026, 11, 31, 12);
		assert.strictEqual(
			formatDate(date, loc, 'en-GB'),
			'31 Dec 2026',
		);
		assert.strictEqual(
			formatDate(date, loc, 'en-US'),
			'Dec 31, 2026',
		);
		assert.strictEqual(
			formatDate(date, loc, 'de-DE'),
			'31.12.2026',
		);
		assert.strictEqual(
			formatDate(date, loc),
			new Intl.DateTimeFormat(undefined, {
				dateStyle: 'medium',
			}).format(date),
		);
		assert.strictEqual(formatDate(new Date(NaN), loc), '');
	});

	test('clock: midnight and noon', function (assert) {
		const midnight = new Date(2026, 0, 1, 0, 5, 9);
		const noon = new Date(2026, 0, 1, 12, 5, 9);
		const evening = new Date(2026, 0, 1, 23, 59);
		const h12 = { clock: '12' } as const;
		const h24 = { clock: '24' } as const;
		// ICU puts U+202F or U+0020 before the day period, depending on version
		const time = (...args: Parameters<typeof formatTime>) =>
			formatTime(...args).replace(/\s/g, ' ');
		assert.strictEqual(time(midnight, h12, 'en-US'), '12:05 AM');
		assert.strictEqual(time(noon, h12, 'en-US'), '12:05 PM');
		assert.strictEqual(time(evening, h12, 'en-US'), '11:59 PM');
		assert.strictEqual(time(midnight, h24, 'en-US'), '00:05');
		assert.strictEqual(time(noon, h24, 'en-US'), '12:05');
		assert.strictEqual(time(evening, h24, 'en-GB'), '23:59');
		assert.strictEqual(
			time(midnight, h24, 'en-GB', true),
			'00:05:09',
		);
		assert.strictEqual(
			time(midnight, h12, 'en-GB', true),
			'12:05:09 am',
		);
		assert.strictEqual(
			time(noon, { clock: 'locale' }, 'en-GB'),
			'12:05',
		);
		assert.strictEqual(
			time(noon, { clock: 'locale' }, 'en-US'),
			'12:05 PM',
		);
		assert.strictEqual(time(new Date(NaN), h24), '');
	});

	test('week start: weekday order', function (assert) {
		assert.deepEqual(
			weekdayOrder({ weekStart: 'monday' }),
			[1, 2, 3, 4, 5, 6, 0],
		);
		assert.deepEqual(
			weekdayOrder({ weekStart: 'sunday' }),
			[0, 1, 2, 3, 4, 5, 6],
		);
	});

	test('week start: start of week for a Sunday and a Monday', function (assert) {
		const mon = { weekStart: 'monday' } as const;
		const sun = { weekStart: 'sunday' } as const;
		const iso = { dateFormat: 'iso' } as const;
		const day = (d: Date) => formatDate(d, iso);
		const sunday = new Date(2026, 11, 13, 15, 30);
		const monday = new Date(2026, 11, 14, 0, 0);
		assert.strictEqual(day(startOfWeek(sunday, mon)), '2026-12-07');
		assert.strictEqual(day(startOfWeek(sunday, sun)), '2026-12-13');
		assert.strictEqual(day(startOfWeek(monday, mon)), '2026-12-14');
		assert.strictEqual(day(startOfWeek(monday, sun)), '2026-12-13');
		const start = startOfWeek(sunday, mon);
		assert.deepEqual(
			[
				start.getHours(),
				start.getMinutes(),
				start.getSeconds(),
				start.getMilliseconds(),
			],
			[0, 0, 0, 0],
		);
	});

	test('week start across year and DST boundaries', function (assert) {
		const mon = { weekStart: 'monday' } as const;
		const sun = { weekStart: 'sunday' } as const;
		const iso = { dateFormat: 'iso' } as const;
		const day = (d: Date) => formatDate(d, iso);
		// Friday 1 January 2027
		assert.strictEqual(
			day(startOfWeek(new Date(2027, 0, 1), mon)),
			'2026-12-28',
		);
		assert.strictEqual(
			day(startOfWeek(new Date(2027, 0, 1), sun)),
			'2026-12-27',
		);
		// Tuesday after EU spring-forward (29 March 2026) and fall-back (25 October 2026)
		const spring = startOfWeek(new Date(2026, 2, 31, 12), sun);
		assert.strictEqual(day(spring), '2026-03-29');
		assert.strictEqual(spring.getHours(), 0);
		const autumn = startOfWeek(new Date(2026, 9, 27, 12), sun);
		assert.strictEqual(day(autumn), '2026-10-25');
		assert.strictEqual(autumn.getHours(), 0);
		// Tuesday after US spring-forward (8 March 2026)
		assert.strictEqual(
			day(startOfWeek(new Date(2026, 2, 10, 1), sun)),
			'2026-03-08',
		);
	});

	test('defaults', function (assert) {
		assert.deepEqual(
			{ ...DEFAULT_FORMAT_PREFS, colourPrecision: undefined },
			{
				hexCase: 'auto',
				hexHash: true,
				colourPrecision: undefined,
				numberFormat: 'point',
				dateFormat: 'locale',
				clock: 'locale',
				weekStart: 'monday',
			},
		);
		assert.deepEqual(DEFAULT_FORMAT_PREFS.colourPrecision, {
			'rgb-decimal': 4,
			hsl: 1,
			hsv: 1,
			lab: 2,
			oklab: 4,
			oklch: 4,
			'oklch-hue': 1,
		});
	});
});
