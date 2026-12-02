import { module, test } from 'qunit';
import { shortcutKey } from 'delphitools-v2/lib/shortcut-key';

const keyEvent = (
	key: string,
	code: string,
	init: KeyboardEventInit = {},
): KeyboardEvent => new KeyboardEvent('keydown', { key, code, ...init });

module('Unit | Lib | shortcut-key', function () {
	test('Cyrillic letters map to their QWERTY positions', function (assert) {
		assert.strictEqual(shortcutKey(keyEvent('я', 'KeyZ')), 'z');
		assert.strictEqual(shortcutKey(keyEvent('л', 'KeyK')), 'k');
		assert.strictEqual(shortcutKey(keyEvent('и', 'KeyB')), 'b');
	});

	test('letters are canonical lowercase, even with Caps Lock or Shift', function (assert) {
		assert.strictEqual(shortcutKey(keyEvent('B', 'KeyB')), 'b');
		assert.strictEqual(shortcutKey(keyEvent('Б', 'KeyB')), 'b');
		assert.strictEqual(
			shortcutKey(keyEvent('Я', 'KeyZ', { shiftKey: true })),
			'z',
		);
	});

	test('Greek, Hebrew and Arabic letters map by code', function (assert) {
		assert.strictEqual(shortcutKey(keyEvent('α', 'KeyA')), 'a');
		assert.strictEqual(shortcutKey(keyEvent('ש', 'KeyB')), 'b');
		assert.strictEqual(shortcutKey(keyEvent('ا', 'KeyC')), 'c');
	});

	test('Cyrillic bracket and digit keys map by code', function (assert) {
		assert.strictEqual(
			shortcutKey(keyEvent('х', 'BracketLeft')),
			'[',
		);
		assert.strictEqual(
			shortcutKey(keyEvent('ъ', 'BracketRight')),
			']',
		);
		assert.strictEqual(shortcutKey(keyEvent('٣', 'Digit3')), '3');
	});

	test('the digit row follows the physical key', function (assert) {
		assert.strictEqual(shortcutKey(keyEvent('à', 'Digit0')), '0');
		assert.strictEqual(shortcutKey(keyEvent('&', 'Digit1')), '1');
		assert.strictEqual(shortcutKey(keyEvent('é', 'Digit2')), '2');
		assert.strictEqual(shortcutKey(keyEvent('-', 'Digit6')), '6');
		assert.strictEqual(shortcutKey(keyEvent(')', 'Minus')), '-');
		assert.strictEqual(shortcutKey(keyEvent('=', 'Equal')), '=');
		assert.strictEqual(shortcutKey(keyEvent('²', 'Backquote')), '`');
		assert.strictEqual(
			shortcutKey(
				keyEvent('@', 'Digit2', { shiftKey: true }),
			),
			'@',
		);
		assert.strictEqual(
			shortcutKey(
				keyEvent('2', 'Digit2', { shiftKey: true }),
			),
			'@',
		);
		assert.strictEqual(
			shortcutKey(keyEvent('°', 'Minus', { shiftKey: true })),
			'_',
		);
		assert.strictEqual(
			shortcutKey(keyEvent('+', 'Equal', { shiftKey: true })),
			'+',
		);
		assert.strictEqual(
			shortcutKey(keyEvent('~', 'Backquote', { shiftKey: true })),
			'~',
		);
	});

	test('Latin layouts keep their labelled keys', function (assert) {
		assert.strictEqual(shortcutKey(keyEvent('z', 'KeyW')), 'z');
		assert.strictEqual(shortcutKey(keyEvent('ł', 'KeyL')), 'ł');
		assert.strictEqual(shortcutKey(keyEvent('ř', 'KeyR')), 'ř');
		assert.strictEqual(shortcutKey(keyEvent('ő', 'KeyO')), 'ő');
	});

	test('ASCII keys and special keys are unchanged', function (assert) {
		assert.strictEqual(shortcutKey(keyEvent('1', 'Digit1')), '1');
		assert.strictEqual(
			shortcutKey(keyEvent('[', 'BracketLeft')),
			'[',
		);
		assert.strictEqual(
			shortcutKey(keyEvent('Escape', 'Escape')),
			'Escape',
		);
		assert.strictEqual(
			shortcutKey(keyEvent('Backspace', 'Backspace')),
			'Backspace',
		);
		assert.strictEqual(
			shortcutKey(keyEvent('ArrowLeft', 'ArrowLeft')),
			'ArrowLeft',
		);
		assert.strictEqual(
			shortcutKey(keyEvent('PageUp', 'PageUp')),
			'PageUp',
		);
	});

	test('composition and AltGr keep the original key', function (assert) {
		assert.strictEqual(
			shortcutKey(
				keyEvent('я', 'KeyZ', { isComposing: true }),
			),
			'я',
		);
		assert.strictEqual(
			shortcutKey(keyEvent('я', 'KeyZ', { altKey: true })),
			'я',
		);
		const altGraph = keyEvent('я', 'KeyZ');
		altGraph.getModifierState = (modifier) =>
			modifier === 'AltGraph';
		assert.strictEqual(shortcutKey(altGraph), 'я');
	});

	test('non-Latin symbols and unknown codes keep the original key', function (assert) {
		assert.strictEqual(
			shortcutKey(keyEvent('«', 'BracketLeft')),
			'«',
		);
		assert.strictEqual(shortcutKey(keyEvent('я', '')), 'я');
		assert.strictEqual(
			shortcutKey(keyEvent('я', 'Unidentified')),
			'я',
		);
	});
});
