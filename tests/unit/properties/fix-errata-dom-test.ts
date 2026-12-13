import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { blankPage } from 'delphitools-v2/lib/errata/doc-model';
import { resizePages } from 'delphitools-v2/lib/errata/page-ops';
import { store } from 'delphitools-v2/lib/errata/store';
import { isTextEntry } from 'delphitools-v2/lib/text-entry';

// html spec input types
const inputTypes = [
	'button',
	'checkbox',
	'color',
	'date',
	'datetime-local',
	'email',
	'file',
	'hidden',
	'image',
	'month',
	'number',
	'password',
	'radio',
	'range',
	'reset',
	'search',
	'submit',
	'tel',
	'text',
	'time',
	'url',
	'week',
];
const typedInto = [
	'email',
	'number',
	'password',
	'search',
	'tel',
	'text',
	'url',
];

module('Property | fix errata dom', function () {
	test('a779db7f only inputs that take typed text hold the shortcuts back', function (assert) {
		for (const type of inputTypes) {
			const input = document.createElement('input');
			input.type = type;
			assert.strictEqual(
				isTextEntry(input),
				typedInto.includes(type),
				type,
			);
		}
		for (const tag of ['button', 'div', 'a', 'label', 'canvas'])
			assert.false(
				isTextEntry(document.createElement(tag)),
				tag,
			);
		for (const tag of ['textarea', 'select'])
			assert.true(
				isTextEntry(document.createElement(tag)),
				tag,
			);
		assert.false(isTextEntry(null), 'null');
		assert.false(isTextEntry(window), 'window');
	});

	test('77745b0a resizing any set of pages is undone in one step', function (assert) {
		holds(
			assert,
			fc.property(
				fc.array(fc.boolean(), {
					minLength: 1,
					maxLength: 8,
				}),
				fc.integer({ min: 50, max: 2000 }),
				fc.integer({ min: 50, max: 2000 }),
				(picked, width, height) => {
					const before = picked.map((_, i) => ({
						...blankPage(400, 500),
						id: `p${i}`,
					}));
					store.setDoc({
						name: 't',
						pages: before,
					});
					const ids = new Set(
						before
							.filter(
								(_, i) =>
									picked[
										i
									],
							)
							.map((page) => page.id),
					);
					resizePages(ids, () => ({
						width,
						height,
						mode: 'fit',
						anchor: 'middle-center',
					}));
					const after =
						store.getSnapshot()!.pages;
					const applied = after.every(
						(page, i) =>
							picked[i]
								? page.resize
										?.width ===
										width &&
									page
										.resize
										.height ===
										height
								: page ===
									before[
										i
									],
					);
					const steps = store.canUndo() ? 1 : 0;
					store.undo();
					const restored =
						!store.canUndo() &&
						store
							.getSnapshot()!
							.pages.every(
								(page, i) =>
									page ===
									before[
										i
									],
							);
					store.setDoc(null);
					return (
						applied &&
						restored &&
						steps === (ids.size ? 1 : 0)
					);
				},
			),
		);
	});
});
