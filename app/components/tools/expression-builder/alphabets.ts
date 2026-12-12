/** Maths alphabets: blackboard bold, script and Fraktur. */
export type Style = 'bb' | 'cal' | 'frak';

const latin = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const lower = latin.toLowerCase();

// letterlike block holes
const holes: Record<Style, Record<string, string>> = {
	bb: { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' },
	cal: {
		B: 'ℬ',
		E: 'ℰ',
		F: 'ℱ',
		H: 'ℋ',
		I: 'ℐ',
		L: 'ℒ',
		M: 'ℳ',
		R: 'ℛ',
	},
	frak: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' },
};
const capitalA: Record<Style, number> = {
	bb: 0x1d538,
	cal: 0x1d49c,
	frak: 0x1d504,
};
const frakturSmallA = 0x1d51e;

function styled(style: Style, letter: string): string {
	return (
		holes[style][letter] ??
		String.fromCodePoint(capitalA[style] + latin.indexOf(letter))
	);
}

const blackboard = [...latin].map((l) => styled('bb', l));
const script = [...latin].map((l) => styled('cal', l));
const fraktur = [...latin].map((l) => styled('frak', l));
const frakturSmall = [...lower].map((_, i) =>
	String.fromCodePoint(frakturSmallA + i),
);
/** indicator function one */
const blackboardOne = '𝟙';

/** Each styled glyph's style and plain letter: 𝔸 is bb A. */
export const styledLetters = new Map<string, { style: Style; letter: string }>([
	...blackboard.map((g, i) => [g, { style: 'bb', letter: latin[i]! }]),
	[blackboardOne, { style: 'bb', letter: '1' }],
	...script.map((g, i) => [g, { style: 'cal', letter: latin[i]! }]),
	...fraktur.map((g, i) => [g, { style: 'frak', letter: latin[i]! }]),
	...frakturSmall.map((g, i) => [
		g,
		{ style: 'frak', letter: lower[i]! },
	]),
] as [string, { style: Style; letter: string }][]);

/** The Letters module's tabs: a short name of glyphs, and the letters. */
export const alphabets: { name: string; letters: string[] }[] = [
	{ name: 'abc', letters: [...lower] },
	{ name: 'ABC', letters: [...latin] },
	// 24 letters, then variants
	{ name: 'αβγ', letters: [...'αβγδεζηθικλμνξοπρστυφχψωϵϑϰϖϱςϕ'] },
	{ name: 'ΑΒΓ', letters: [...'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ'] },
	{ name: '𝔸𝔹ℂ', letters: [...blackboard, blackboardOne] },
	{ name: '𝒜ℬ𝒞', letters: script },
	{ name: '𝔄𝔅ℭ', letters: fraktur },
	{ name: '𝔞𝔟𝔠', letters: frakturSmall },
	// hebrew, then letterlike symbols
	{ name: 'ℵℓℏ', letters: [...'ℵℶℷℸℓℏ℘ıȷð'] },
];
