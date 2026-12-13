import { module, test } from 'qunit';
import fc from 'fast-check';
import { wifiString } from 'delphitools-v2/components/tools/qr-genny';
import {
	qrMatrix,
	qrSheet,
	type CornerDotType,
	type CornerSquareType,
	type DotType,
	type ErrorLevel,
} from 'delphitools-v2/components/tools/qr-genny/qr';
import { holds } from '../../helpers/property';

function wifiFields(encoded: string): Map<string, string> | undefined {
	const fields = new Map<string, string>();
	const body = encoded.slice('WIFI:'.length);
	for (const [field] of body.matchAll(/(?:\\[\s\S]|[^\\;])+(?=;)/g)) {
		const raw = field.slice(2);
		if (/[\\;,":]/.test(raw.replace(/\\[\\;,":]/g, '')))
			return undefined;
		fields.set(field[0]!, raw.replace(/\\([\s\S])/g, '$1'));
	}
	return fields;
}

const value = fc.oneof(
	fc.string({ maxLength: 12 }),
	fc.string({
		unit: fc.constantFrom('"', ';', ':', ',', '\\', 'a', ' '),
		maxLength: 8,
	}),
);

module('Property | fix qr-genny', function () {
	test('697d42c7 a WiFi string is withheld while incomplete and escapes every special character', function (assert) {
		holds(
			assert,
			fc.property(
				value,
				value,
				fc.constantFrom<'nopass' | 'WPA' | 'WEP'>(
					'nopass',
					'WPA',
					'WEP',
				),
				fc.boolean(),
				(ssid, password, securityType, isHidden) => {
					const encoded = wifiString({
						ssid,
						password,
						securityType,
						isHidden,
					});
					const open = securityType === 'nopass';
					if (
						!ssid.trim() ||
						(!open && !password)
					)
						return encoded === '';
					if (
						!encoded.startsWith('WIFI:') ||
						!encoded.endsWith(';;')
					)
						return false;
					const fields = wifiFields(encoded);
					return (
						fields !== undefined &&
						fields.get('T') ===
							securityType &&
						fields.get('S') === ssid &&
						fields.get('P') ===
							(open
								? undefined
								: password) &&
						fields.has('H') === isHidden
					);
				},
			),
		);
	});

	test('dd4bf594 the SVG export draws every module as a plain filled path, with no clip or url reference', function (assert) {
		const colour = fc
			.integer({ min: 0, max: 0xffffff })
			.map((n) => `#${n.toString(16).padStart(6, '0')}`);
		holds(
			assert,
			fc.property(
				fc.string({ minLength: 1, maxLength: 60 }),
				fc.record({
					level: fc.constantFrom<ErrorLevel>(
						'L',
						'M',
						'Q',
						'H',
					),
					dotType: fc.constantFrom<DotType>(
						'square',
						'rounded',
						'dots',
						'classy',
						'classy-rounded',
						'extra-rounded',
						'diamond',
						'cushion',
					),
					cornerSquareType:
						fc.constantFrom<CornerSquareType>(
							'square',
							'dot',
							'extra-rounded',
							'leaf',
							'shield',
							'diamond',
						),
					cornerDotType:
						fc.constantFrom<CornerDotType>(
							'square',
							'dot',
							'rounded',
							'diamond',
							'leaf',
							'cushion',
						),
					ink: colour,
					paper: fc.option(colour, {
						nil: undefined,
					}),
					size: fc.integer({
						min: 200,
						max: 1200,
					}),
				}),
				(data, chosen) => {
					const matrix = qrMatrix(
						data,
						chosen.level,
					);
					const svg =
						matrix &&
						qrSheet(matrix, {
							...chosen,
							margin: 8,
							logoSize: 0.3,
							logoMargin: 4,
							info: [],
						})?.svg();
					if (!svg) return false;
					const doc =
						new DOMParser().parseFromString(
							svg,
							'image/svg+xml',
						);
					const paths = [
						...doc.querySelectorAll('path'),
					];
					return (
						!doc.querySelector(
							'parsererror',
						) &&
						!svg.includes('url(') &&
						!svg.includes('clip-path') &&
						paths.length === 3 &&
						paths.every(
							(path) =>
								path.getAttribute(
									'fill',
								) ===
									chosen.ink &&
								!!path.getAttribute(
									'd',
								),
						)
					);
				},
			),
			100,
		);
	});

	test('2.0.0 every caption character is written under the SVG code, in order, and none without one', function (assert) {
		const matrix = qrMatrix('https://delphi.tools', 'M')!;
		holds(
			assert,
			fc.property(
				fc.array(
					fc.stringMatching(
						/^[A-Za-z0-9&<>"' .,:/-]{1,80}$/,
					),
					{ maxLength: 3 },
				),
				fc.integer({ min: 200, max: 1200 }),
				(info, size) => {
					const svg = qrSheet(matrix, {
						level: 'M',
						dotType: 'square',
						cornerSquareType: 'square',
						cornerDotType: 'square',
						ink: '#000000',
						size,
						margin: 8,
						logoSize: 0.3,
						logoMargin: 4,
						info,
					})!.svg();
					const doc =
						new DOMParser().parseFromString(
							svg,
							'image/svg+xml',
						);
					const written = [
						...doc.querySelectorAll('text'),
					]
						.map((t) => t.textContent)
						.join('');
					return (
						!doc.querySelector(
							'parsererror',
						) &&
						written.replace(/\s/g, '') ===
							info
								.join('')
								.replace(
									/\s/g,
									'',
								)
					);
				},
			),
			100,
		);
	});
});
