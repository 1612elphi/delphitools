import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	parseMarkdown,
	serializeDoc,
} from 'delphitools-v2/lib/editor/markdown';

const word = fc.string({
	unit: fc.constantFrom(...'abcdefghij'),
	minLength: 1,
	maxLength: 6,
});
const span = fc.oneof(
	word,
	word.map((w) => `~~${w}~~`),
	word.map((w) => `**${w}**`),
	word.map((w) => `*${w}*`),
	word.map((w) => `\`${w}\``),
);
const line = fc
	.array(span, { minLength: 1, maxLength: 4 })
	.map((spans) => spans.join(' '));
const lines = fc.array(line, { minLength: 1, maxLength: 3 });

const table = fc.integer({ min: 1, max: 3 }).chain((columns) => {
	const row = fc
		.array(line, { minLength: columns, maxLength: columns })
		.map((cells) => `| ${cells.join(' | ')} |`);
	const rule = fc
		.array(fc.constantFrom('---', ':---', '---:', ':---:'), {
			minLength: columns,
			maxLength: columns,
		})
		.map((cells) => `| ${cells.join(' | ')} |`);
	return fc
		.tuple(row, rule, fc.array(row, { maxLength: 3 }))
		.map(([head, sep, body]) => [head, sep, ...body].join('\n'));
});

const block = fc.oneof(
	line,
	fc
		.tuple(fc.integer({ min: 1, max: 3 }), line)
		.map(([level, text]) => `${'#'.repeat(level)} ${text}`),
	lines.map((items) => items.map((item) => `- ${item}`).join('\n')),
	fc
		.array(fc.tuple(fc.boolean(), line), {
			minLength: 1,
			maxLength: 3,
		})
		.map((items) =>
			items
				.map(
					([done, item]) =>
						`- [${done ? 'x' : ' '}] ${item}`,
				)
				.join('\n'),
		),
	lines.map((items) =>
		items.map((item, i) => `${i + 1}. ${item}`).join('\n'),
	),
	line.map((text) => `> ${text}`),
	word.map((code) => '```\n' + code + '\n```'),
	table,
	table,
);

const markdown = fc
	.tuple(fc.array(block, { minLength: 1, maxLength: 6 }), fc.option(line))
	.map(([blocks, note]) =>
		note === null
			? blocks.join('\n\n')
			: `${blocks.join('\n\n')}\n\nnote[^1]\n\n[^1]: ${note}`,
	);

module('Property | fix editor', function () {
	test('92769bcd a GFM document reads back as the document that was written', function (assert) {
		holds(
			assert,
			fc.property(markdown, (source) => {
				const doc = parseMarkdown(source);
				const written = serializeDoc(doc);
				const reread = parseMarkdown(written);
				return (
					reread.eq(doc) &&
					serializeDoc(reread) === written
				);
			}),
			500,
		);
	});
});
