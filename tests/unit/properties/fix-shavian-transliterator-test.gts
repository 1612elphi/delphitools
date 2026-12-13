import { module, test } from 'qunit';
import fc from 'fast-check';
import { render } from '@ember/test-helpers';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import GlossEditor from 'delphitools-v2/components/tools/text-tool/gloss-editor';
import type { GlossPiece } from 'delphitools-v2/components/tools/text-tool/gloss-pieces';
import { holdsAsync } from '../../helpers/property';

const piece = (
	kind: GlossPiece['kind'],
	text: string,
	gloss: string,
	index = -1,
): GlossPiece => ({ kind, text, index, marker: '', gloss, guess: false });

const shavian = fc
	.integer({ min: 0x10450, max: 0x1047f })
	.map((c) => String.fromCodePoint(c));

const chunk = fc.record({
	spelling: fc.stringMatching(/^[a-z]{1,6}$/),
	gloss: fc.array(fc.oneof(shavian, fc.constantFrom('m', 'w', 'ɪ')), {
		minLength: 1,
		maxLength: 14,
	}),
	marks: fc.stringMatching(/^[;,.:!?"]{0,2}$/),
});

const boxes = (word: HTMLElement) => {
	const range = document.createRange();
	range.selectNodeContents(word.firstChild!);
	return [
		range.getBoundingClientRect(),
		word.querySelector('.gl-gloss')!.getBoundingClientRect(),
	];
};

const overlap = (a: DOMRect, b: DOMRect) =>
	Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.25 &&
	Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.25;

module('Property | fix shavian-transliterator', function (hooks) {
	setupRenderingTest(hooks);

	test('eb067cae no gloss or spelling covers another word or mark', async function (assert) {
		const noop = () => {};
		await holdsAsync(
			assert,
			fc.asyncProperty(
				fc.array(chunk, {
					minLength: 1,
					maxLength: 24,
				}),
				async (chunks) => {
					const pieces: GlossPiece[] = [];
					chunks.forEach(
						(
							{
								spelling,
								gloss,
								marks,
							},
							index,
						) => {
							pieces.push(
								piece(
									'word',
									spelling,
									gloss.join(
										'',
									),
									index,
								),
							);
							for (const mark of marks)
								pieces.push(
									piece(
										'punctuation',
										mark,
										mark,
									),
								);
							pieces.push(
								piece(
									'whitespace',
									' ',
									'',
								),
							);
						},
					);
					const text = pieces
						.map((p) => p.text)
						.join('');
					await render(
						<template>
							<GlossEditor
								@text={{text}}
								@pieces={{pieces}}
								@selected={{null}}
								@onInput={{noop}}
								@onWord={{noop}}
								@onHeight={{noop}}
							/>
						</template>,
					);
					const words = [
						...document.querySelectorAll<HTMLElement>(
							'.gl-word',
						),
					].map(boxes);
					return words.every((own, i) =>
						words.every(
							(other, j) =>
								i === j ||
								own.every((a) =>
									other.every(
										(
											b,
										) =>
											!overlap(
												a,
												b,
											),
									),
								),
						),
					);
				},
			),
			30,
		);
	});
});
