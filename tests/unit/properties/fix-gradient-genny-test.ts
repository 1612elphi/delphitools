import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	colourAt,
	launchFlags,
	modes,
	ramp,
	rgbOf,
	spaces,
	type Stop,
} from 'delphitools-v2/components/tools/gradient-genny/paint';

const canonical = /^#[0-9A-F]{6}$/;
const hexDigits = fc.string({
	unit: fc.constantFrom(...'0123456789abcdefABCDEF'),
	maxLength: 8,
});
const hashes = fc.constantFrom('', '#', '##', '###');
const typedCode = fc.oneof(
	fc.tuple(hashes, hexDigits).map(([h, d]) => h + d),
	fc.string({ maxLength: 10 }),
);
const space = fc.constantFrom(...spaces);

module('Property | fix gradient-genny', function () {
	test('d51fb8b0 launch stops are #RRGGBB whatever the leading hashes', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(
					fc.tuple(
						typedCode,
						fc.double({
							min: -50,
							max: 150,
							noNaN: true,
						}),
					),
					{ maxLength: 6 },
				),
				(entries) => {
					const list = entries
						.map(
							([code, at]) =>
								`${code}@${at}`,
						)
						.join(',');
					const flags = launchFlags(
						`?gradStops=${encodeURIComponent(list)}`,
					);
					for (const stop of flags.stops ?? []) {
						if (
							!canonical.test(
								stop.colour,
							)
						)
							return false;
						if (!(
							stop.position >= 0 &&
							stop.position <= 100
						))
							return false;
					}
					return true;
				},
			),
		);
	});

	test('5707ad37 half-typed colours still blend to a colour', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(
					fc.tuple(
						typedCode,
						fc.integer({
							min: 0,
							max: 100,
						}),
					),
					{ minLength: 2, maxLength: 5 },
				),
				fc.double({ min: 0, max: 100, noNaN: true }),
				space,
				(entries, at, blendSpace) => {
					const stops: Stop[] = entries.map(
						([colour, position], i) => ({
							id: `s${i}`,
							colour,
							position,
						}),
					);
					const typed = new Set(
						stops.map(
							(stop) => stop.colour,
						),
					);
					for (const stop of stops) {
						const rgb = rgbOf(stop.colour);
						if (
							rgb.length !== 3 ||
							!rgb.every(
								(v) =>
									Number.isFinite(
										v,
									) &&
									v >=
										0 &&
									v <=
										255,
							)
						)
							return false;
					}
					const colours = [
						colourAt(stops, at, blendSpace),
						...ramp(
							stops,
							blendSpace,
							4,
						).map((step) => step.colour),
					];
					return colours.every(
						(colour) =>
							typed.has(colour) ||
							canonical.test(colour),
					);
				},
			),
		);
	});

	test('3c0e584d every type a link can carry opens its mode', function (assert) {
		const byIndex = ['linear', 'radial', 'conic', 'freeform'];
		const domain: [string, string][] = [
			...modes.map((mode): [string, string] => [mode, mode]),
			['mesh', 'freeform'],
			...byIndex.map((mode, i): [string, string] => [
				String(i),
				mode,
			]),
		];
		assert.strictEqual(domain.length, 10);
		for (const [type, mode] of domain)
			assert.strictEqual(
				launchFlags(`?gradType=${type}`).mode,
				mode,
				type,
			);
	});
});
