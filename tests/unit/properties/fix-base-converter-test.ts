import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	apply,
	format,
	maxValue,
	operations,
	radixes,
	read,
	wordFitting,
	words,
} from 'delphitools-v2/components/tools/base-converter/base-number';

const value = fc.bigInt({ min: 0n, max: maxValue });
const radix = fc.constantFrom(...radixes);
const hex = radixes[1]!;

module('Property | fix base-converter', function () {
	test('e7146af9 a formatted number reads back, with separators', function (assert) {
		holds(
			assert,
			fc.property(
				value,
				radix,
				radix,
				fc.boolean(),
				fc.array(
					fc.tuple(
						fc.nat(80),
						fc.constantFrom('_', ' ', "'"),
					),
					{ maxLength: 4 },
				),
				(n, written, chosen, prefixed, separators) => {
					// 0b is hex digits
					const context =
						prefixed &&
						written.prefix &&
						(chosen !== hex ||
							written === hex)
							? chosen
							: written;
					let text = format(n, written, prefixed);
					for (const [at, mark] of separators) {
						const i =
							at % (text.length + 1);
						text =
							text.slice(0, i) +
							mark +
							text.slice(i);
					}
					const reading = read(text, context);
					return (
						reading.kind === 'value' &&
						reading.value === n
					);
				},
			),
		);
	});

	test('e7146af9 more than 64 bits is too large, not a value', function (assert) {
		holds(
			assert,
			fc.property(
				fc.bigInt({
					min: maxValue + 1n,
					max: 1n << 80n,
				}),
				radix,
				(n, r) =>
					read(format(n, r), r).kind ===
					'tooLarge',
			),
		);
	});

	test('e7146af9 every operation stays within the word', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(...operations),
				fc.constantFrom(...words),
				value,
				value,
				fc.nat(70),
				(operation, word, rawA, rawB, shift) => {
					const mask = (1n << BigInt(word)) - 1n;
					const a = rawA & mask;
					const b = rawB & mask;
					const result = apply(
						operation,
						a,
						b,
						shift,
						word,
					)!;
					if (result < 0n || result > mask)
						return false;
					if (operation.title === 'NOT')
						return (
							apply(
								operation,
								result,
								b,
								shift,
								word,
							) === a &&
							(result ^ a) === mask
						);
					if (
						operation.takesShift &&
						shift >= word
					)
						return result === 0n;
					return true;
				},
			),
		);
	});

	test('e7146af9 the fitting word is the smallest that holds the value', function (assert) {
		holds(
			assert,
			fc.property(
				fc.nat(63).chain((bits) =>
					fc.bigInt({
						min: 0n,
						max:
							(1n <<
								BigInt(
									bits +
										1,
								)) -
							1n,
					}),
				),
				(n) => {
					const word = wordFitting(n);
					return (
						n < 1n << BigInt(word) &&
						words.every(
							(w) =>
								w >= word ||
								n >=
									1n <<
										BigInt(
											w,
										),
						)
					);
				},
			),
		);
	});
});
