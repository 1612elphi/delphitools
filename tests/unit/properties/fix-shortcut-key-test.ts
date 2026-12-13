import { module, test } from 'qunit';
import fc from 'fast-check';
import { shortcutKey } from 'delphitools-v2/lib/shortcut-key';
import { holds } from '../../helpers/property';

type Init = {
	key: string;
	code: string;
	shiftKey?: boolean;
	altKey?: boolean;
	isComposing?: boolean;
	altGraph?: boolean;
};

const press = ({ altGraph = false, ...init }: Init) =>
	({
		shiftKey: false,
		altKey: false,
		isComposing: false,
		...init,
		getModifierState: (k: string) => k === 'AltGraph' && altGraph,
	}) as unknown as KeyboardEvent;

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// cyrillic, greek, hebrew, arabic
const nonLatinLetter = fc
	.oneof(
		fc.integer({ min: 0x410, max: 0x44f }),
		fc.integer({ min: 0x391, max: 0x3c9 }),
		fc.integer({ min: 0x5d0, max: 0x5ea }),
		fc.integer({ min: 0x627, max: 0x64a }),
	)
	.map((c) => String.fromCharCode(c))
	.filter((k) => /^\p{L}$/u.test(k));

// us layout number row
const NUMBER_ROW: Record<string, [string, string]> = {
	Backquote: ['`', '~'],
	Digit1: ['1', '!'],
	Digit2: ['2', '@'],
	Digit3: ['3', '#'],
	Digit4: ['4', '$'],
	Digit5: ['5', '%'],
	Digit6: ['6', '^'],
	Digit7: ['7', '&'],
	Digit8: ['8', '*'],
	Digit9: ['9', '('],
	Digit0: ['0', ')'],
	Minus: ['-', '_'],
	Equal: ['=', '+'],
};

const anyChar = fc.oneof(
	fc.string({ minLength: 1, maxLength: 1 }),
	fc
		.integer({ min: 0xa0, max: 0x6ff })
		.map((c) => String.fromCharCode(c)),
);

module('Property | fix shortcut-key', function () {
	test('156d3447 a non-Latin letter answers as the Latin letter of its key', function (assert) {
		holds(
			assert,
			fc.property(
				nonLatinLetter,
				fc.constantFrom(...LETTERS),
				fc.boolean(),
				(key, letter, shiftKey) =>
					shortcutKey(
						press({
							key,
							code: `Key${letter}`,
							shiftKey,
						}),
					) === letter.toLowerCase(),
			),
		);
	});

	test('daa4da53 a number row key answers the same on every layout', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(...Object.keys(NUMBER_ROW)),
				anyChar,
				fc.boolean(),
				(code, key, shiftKey) =>
					shortcutKey(
						press({ key, code, shiftKey }),
					) ===
					NUMBER_ROW[code]![shiftKey ? 1 : 0],
			),
		);
	});

	test('156d3447 a Latin layout keeps its labelled letter, lowercased', function (assert) {
		holds(
			assert,
			fc.property(
				fc.oneof(
					fc.constantFrom(...LETTERS),
					fc.constantFrom(
						...'ąćęłńóśźżäöüßéèàçøåšžčřñ'.split(
							'',
						),
					),
				),
				fc.constantFrom(...LETTERS),
				fc.boolean(),
				(key, letter, shiftKey) =>
					shortcutKey(
						press({
							key,
							code: `Key${letter}`,
							shiftKey,
						}),
					) === key.toLowerCase(),
			),
		);
	});

	test('156d3447 alt, AltGraph and composition pass the key through', function (assert) {
		holds(
			assert,
			fc.property(
				fc.oneof(nonLatinLetter, anyChar),
				fc.constantFrom(
					...LETTERS.map((l) => `Key${l}`),
					'Digit1',
					'Minus',
				),
				fc.constantFrom(
					'altKey',
					'isComposing',
					'altGraph',
				),
				(key, code, flag) =>
					shortcutKey(
						press({
							key,
							code,
							[flag]: true,
						}),
					) === key,
			),
		);
	});
});
