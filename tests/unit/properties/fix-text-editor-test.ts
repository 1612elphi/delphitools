import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { countStats } from 'delphitools-v2/components/tools/text-editor/marks';

module('Property | fix text-editor', function () {
	// 33f90149
	test('countStats counts the words, code points and lines it was built from', function (assert) {
		const word = fc.constantFrom(
			'a',
			'word',
			'é',
			'\u{1F600}',
			'x-y',
		);
		const gap = fc.constantFrom(
			' ',
			'  ',
			'\t',
			'\n',
			'\r\n',
			'\r',
		);
		holds(
			assert,
			fc.property(
				fc.array(fc.tuple(word, gap), {
					maxLength: 450,
				}),
				fc.constantFrom('', ' ', '\n'),
				(pairs, lead) => {
					const text =
						lead +
						pairs
							.map(([w, g]) => w + g)
							.join('');
					const stats = countStats(text);
					const breaks = pairs.filter(([, g]) =>
						/[\r\n]/.test(g),
					).length;
					return (
						stats.words === pairs.length &&
						stats.characters ===
							[...text].length &&
						stats.lines ===
							(text
								? breaks +
									(lead ===
									'\n'
										? 2
										: 1)
								: 0) &&
						stats.minutes ===
							(pairs.length
								? Math.max(
										1,
										Math.ceil(
											pairs.length /
												200,
										),
									)
								: 0)
					);
				},
			),
		);
	});
});
