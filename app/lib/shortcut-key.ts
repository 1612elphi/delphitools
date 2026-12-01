const ASCII_PRINTABLE = /^[\x20-\x7e]$/;
const LATIN = /^\p{Script=Latin}$/u;
const LETTER_OR_DIGIT = /^[\p{L}\p{Nd}]$/u;

/**
 * The key a shortcut should compare against.
 *
 * Single-character results are canonical lowercase. Latin layouts (QWERTZ,
 * AZERTY, Czech, Hungarian, Dvorak, Colemak etc.) use the labelled key,
 * except the unshifted digit row, which follows its physical position
 * so that Ctrl+0–9 work if the layout swaps digits for diacritics/punctuation.
 * Non-Latin letters and numerals fall back to key codes via event.code
 * for Cyrillic and similar layouts to properly trigger hotkeys.
 * Special keys and modifier/composition results return unchanged.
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

	const digit = /^Digit([0-9])$/.exec(event.code)?.[1];
	if (digit && !event.shiftKey) return digit;

	if (ASCII_PRINTABLE.test(key) || LATIN.test(key))
		return key.toLowerCase();
	if (!LETTER_OR_DIGIT.test(key)) return key;

	const letter = /^Key([A-Z])$/.exec(event.code)?.[1];
	if (letter) return letter.toLowerCase();
	if (digit) return digit;

	switch (event.code) {
		case 'BracketLeft':
			return '[';
		case 'BracketRight':
			return ']';
		case 'Minus':
			return '-';
		case 'Equal':
			return '=';
	}
	return key;
}
