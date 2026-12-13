const ASCII_PRINTABLE = /^[\x20-\x7e]$/;
const LATIN = /^\p{Script=Latin}$/u;
const LETTER_OR_DIGIT = /^[\p{L}\p{Nd}]$/u;

const NUMBER_ROW: Record<string, readonly [unshifted: string, shifted: string]> = {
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

/**
 * The key a shortcut should compare against.
 *
 * Single-character letter results are canonical lowercase. Latin layouts
 * (QWERTZ, AZERTY, Czech, Hungarian, Dvorak, Colemak etc.) use the labelled
 * key. The digit row (backtick, 0–9, -, =, +) uses event.code and Shift
 * to stay layout-independent and uniform. Non-Latin glyphs fall back to
 * key codes via event.code to properly trigger hotkeys. Special keys and
 * modifier/composition results return unchanged.
 */
export function shortcutKey(event: KeyboardEvent): string {
	const key = event.key;
	if (
		key.length !== 1 ||
		event.isComposing ||
		event.altKey ||
		event.getModifierState?.('AltGraph')
	)
		return key;

	const physical = NUMBER_ROW[event.code];
	if (physical) return physical[event.shiftKey ? 1 : 0];

	if (ASCII_PRINTABLE.test(key) || LATIN.test(key))
		return key.toLowerCase();
	if (!LETTER_OR_DIGIT.test(key)) return key;

	const letter = /^Key([A-Z])$/.exec(event.code)?.[1];
	if (letter) return letter.toLowerCase();

	switch (event.code) {
		case 'BracketLeft':
			return '[';
		case 'BracketRight':
			return ']';
	}
	return key.toLowerCase();
}
