import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	allZones,
	commonZones,
	read,
	regions,
	wallText,
} from 'delphitools-v2/components/tools/time-calc/time';

const two = (n: number) => String(n).padStart(2, '0');
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysIn = (y: number, m: number) =>
	m === 2 ? (leap(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;

module('Property | fix time-calc', function () {
	// 98a96565
	test('every bare four-digit number is 1 January of that year in UTC', function (assert) {
		let wrong = 0;
		for (let year = 1000; year <= 9999; year++) {
			const reading = read(String(year), 'UTC');
			if (
				reading?.format !== 'human' ||
				!reading.floating ||
				reading.date.toISOString() !==
					`${year}-01-01T00:00:00.000Z`
			)
				wrong++;
		}
		assert.strictEqual(wrong, 0);
	});

	// 98a96565
	test('a padded four-digit number is midnight on 1 January in the From zone', function (assert) {
		const pad = fc.constantFrom('', ' ', '  ', '\t');
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1000, max: 9999 }),
				fc.constantFrom(...commonZones),
				pad,
				pad,
				(year, zone, before, after) => {
					const reading = read(
						`${before}${year}${after}`,
						zone,
					);
					return (
						reading?.format === 'human' &&
						reading.floating &&
						wallText(reading.date, zone) ===
							`${year}-01-01 00:00:00`
					);
				},
			),
		);
	});

	// 98a96565
	test('five to eleven digits stay Unix seconds', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({
					min: 10_000,
					max: 99_999_999_999,
				}),
				fc.constantFrom(...commonZones),
				(seconds, zone) => {
					const reading = read(
						String(seconds),
						zone,
					);
					return (
						reading?.format === 'unix' &&
						!reading.floating &&
						reading.date.getTime() ===
							seconds * 1000
					);
				},
			),
		);
	});

	// 137a141e
	test('zone menu keys are unique in every list', function (assert) {
		const unique = (keys: string[]) =>
			new Set(keys).size === keys.length;
		const groups = regions(allZones());
		assert.true(unique(commonZones), 'common ids');
		assert.true(
			unique(groups.map((group) => group.region)),
			'regions',
		);
		assert.true(
			groups.every((group) =>
				unique(
					group.entries.map(
						(entry) => entry.zone,
					),
				),
			),
			'ids in a region',
		);
	});

	test('ff61d224 a typed date reads as itself or not at all', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1000, max: 9999 }),
				fc.integer({ min: 1, max: 12 }),
				fc.integer({ min: 1, max: 31 }),
				(y, m, d) => {
					const got = read(
						`${y}-${two(m)}-${two(d)}`,
						'UTC',
					);
					if (d > daysIn(y, m))
						return got === null;
					const date = got?.date;
					return (
						date?.getUTCFullYear() === y &&
						date.getUTCMonth() === m - 1 &&
						date.getUTCDate() === d
					);
				},
			),
			2000,
		);
	});
});
