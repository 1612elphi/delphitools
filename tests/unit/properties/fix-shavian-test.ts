import { module, test } from 'qunit';
import fc from 'fast-check';
import {
	editWord,
	withMarker,
	type Marker,
} from 'delphitools-v2/components/tools/shavian-transliterator/gloss';
import { SHAVIAN_LETTERS } from 'delphitools-v2/lib/shavian/phoneme-map';
import {
	markerPrefix,
	spellingOf,
	type GlossToken,
	type GlossWord,
} from 'delphitools-v2/lib/shavian/transliterate';
import { loadFullDictionary } from 'delphitools-v2/lib/shavian/dictionary';
import { holds, holdsAsync } from '../../helpers/property';

const stress = fc.constantFrom('', '0', '1', '2');
const consonant = fc.constantFrom(
	...'P T K F TH S SH CH B D G V DH Z ZH JH Y W NG HH M N L R'.split(' '),
);
const vowel = fc
	.tuple(
		fc.constantFrom(
			...'AE AH AA UH IH EH EY IY AY OW UW OY AW AO ER'.split(
				' ',
			),
		),
		stress,
	)
	.map(([code, digit]) => code + digit);
const code = fc.oneof(consonant, vowel);
const codes = fc.array(code, { maxLength: 8 });

// not in shorthands/overrides
const plain = fc.constantFrom('happy', 'city', 'money', 'see', 'you', 'hot');
const palm = fc.constantFrom(
	...'father rather lather calm palm psalm balm almond drama banana llama mama papa lava java guava rajah hurrah aha bah salami safari tsunami khaki spa bra pasta plaza taco cantata sonata aria'.split(
		' ',
	),
);
const thought = fc.constantFrom('caught', 'bought', 'raw', 'spawn', 'cause');
const cased = (word: fc.Arbitrary<string>) =>
	fc
		.tuple(word, fc.boolean())
		.map(([w, upper]) => (upper ? w.toUpperCase() : w));

const letters = (word: string, arpabets: string[]) => [
	...(spellingOf(word, arpabets) ?? '?'),
];

module('Property | fix shavian', function () {
	test('39f98b26 unstressed IY is kit, stressed IY is fleece', function (assert) {
		holds(
			assert,
			fc.property(
				plain,
				fc.array(
					code.filter((c) => c !== 'Y'),
					{
						minLength: 1,
						maxLength: 8,
					},
				),
				(word, sequence) => {
					const spelled = letters(word, sequence);
					return (
						spelled.length ===
							sequence.length &&
						sequence.every(
							(c, i) =>
								!c.startsWith(
									'IY',
								) ||
								spelled[i] ===
									(c ===
									'IY0'
										? '𐑦'
										: '𐑰'),
						)
					);
				},
			),
		);
	});

	test('add48183 Y then UW is the one letter yew', function (assert) {
		holds(
			assert,
			fc.property(
				plain,
				codes,
				stress,
				codes,
				(word, before, digit, after) =>
					spellingOf(word, [
						...before,
						'Y',
						`UW${digit}`,
						...after,
					]) ===
					`${spellingOf(word, before)}𐑿${spellingOf(word, after)}`,
			),
		);
	});

	test('5350ceca PALM and THOUGHT words respell the CMU LOT vowel', function (assert) {
		const withLot = fc
			.tuple(codes, stress, codes)
			.map(([before, digit, after]) => [
				...before,
				`AA${digit}`,
				...after,
			]);
		const lotAs = (
			word: string,
			sequence: string[],
			letter: string,
		) => {
			const spelled = letters(
				word,
				sequence.filter((c) => c !== 'Y'),
			);
			return sequence
				.filter((c) => c !== 'Y')
				.every(
					(c, i) =>
						!c.startsWith('AA') ||
						spelled[i] === letter,
				);
		};
		holds(
			assert,
			fc.property(
				cased(palm),
				cased(thought),
				cased(plain),
				withLot,
				(a, b, c, sequence) =>
					lotAs(a, sequence, '𐑭') &&
					lotAs(b, sequence, '𐑷') &&
					lotAs(c, sequence, '𐑪'),
			),
		);
	});

	test('9b8bc4ce a marker change makes a new word and leaves the old one alone', function (assert) {
		const marker = fc.constantFrom<Marker>(
			'none',
			'namer',
			'acroring',
			'acroarc',
		);
		const word = fc
			.tuple(
				fc.array(fc.constantFrom(...SHAVIAN_LETTERS), {
					minLength: 1,
					maxLength: 6,
				}),
				marker,
			)
			.map(([sounds, current]): GlossWord => {
				const spelling = sounds
					.map((s) => s.shavian)
					.join('');
				return {
					latin: 'word',
					phonemes: sounds.map((s) => ({
						shavian: s.shavian,
						ipa: s.ipa,
						alternatives: [],
					})),
					shavian:
						markerPrefix(current) +
						spelling,
					ipa: sounds.map((s) => s.ipa).join(''),
					source: 'core',
					marker: current,
					userEdited: false,
				};
			});
		holds(
			assert,
			fc.property(word, marker, (gloss, next) => {
				const tokens: GlossToken[] = [
					{ type: 'word', value: 'word', gloss },
					{ type: 'whitespace', value: ' ' },
				];
				const before = JSON.stringify(tokens);
				const edited = editWord(tokens, 0, (w) =>
					withMarker(w, next),
				);
				if (JSON.stringify(tokens) !== before)
					return false;
				if (next === gloss.marker)
					return edited === tokens;
				const changed = edited[0]?.gloss;
				return (
					edited !== tokens &&
					edited[1] === tokens[1] &&
					changed !== undefined &&
					changed !== gloss &&
					changed.marker === next &&
					changed.shavian ===
						markerPrefix(next) +
							gloss.phonemes
								.map(
									(p) =>
										p.shavian,
								)
								.join('')
				);
			}),
		);
	});

	test('85beff1e a failed full dictionary load rejects, and the next load asks again', async function (assert) {
		const failure = fc.oneof(
			fc.record({
				status: fc.integer({ min: 400, max: 599 }),
				body: fc.oneof(
					fc.constant(
						'<!doctype html><title>404</title>',
					),
					fc
						.dictionary(
							fc.stringMatching(
								/^[a-z]{1,8}$/,
							),
							fc.array(consonant, {
								maxLength: 4,
							}),
						)
						.map((d) => JSON.stringify(d)),
				),
			}),
			fc.constant({ status: 0, body: '' }),
		);
		const real = globalThis.fetch;
		try {
			await holdsAsync(
				assert,
				fc.asyncProperty(
					fc.array(failure, {
						minLength: 1,
						maxLength: 4,
					}),
					async (failures) => {
						let asked = 0;
						for (const {
							status,
							body,
						} of failures) {
							globalThis.fetch =
								() => {
									asked++;
									// 0: network failure
									return status
										? Promise.resolve(
												new Response(
													body,
													{
														status,
													},
												),
											)
										: Promise.reject(
												new TypeError(
													'offline',
												),
											);
								};
							const settled =
								await loadFullDictionary().then(
									() =>
										'loaded',
									(
										e: Error,
									) =>
										e.message,
								);
							if (
								settled ===
									'loaded' ||
								(status > 0 &&
									!settled.includes(
										String(
											status,
										),
									))
							)
								return false;
						}
						return (
							asked ===
							failures.length
						);
					},
				),
				100,
			);
		} finally {
			globalThis.fetch = real;
		}
	});
});
