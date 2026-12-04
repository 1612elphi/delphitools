// non-Latin layouts: command shortcuts follow the physical QWERTY key
import { check, finish, launch, visit } from './harness.mjs';

const { browser, page } = await launch();
await visit(page, '/tools/px-to-rem');

const press = (key, code, modifiers = {}) =>
	page.evaluate(
		({ key, code, modifiers }) => {
			document.body.dispatchEvent(
				new KeyboardEvent('keydown', {
					key,
					code,
					bubbles: true,
					cancelable: true,
					...modifiers,
				}),
			);
		},
		{ key, code, modifiers },
	);

const isOpen = () =>
	page.evaluate(
		() =>
			document
				.querySelector('.dt-frame')
				?.classList.contains('is-open') ?? false,
	);

const waitFor = (fn, arg) =>
	page
		.waitForFunction(fn, { timeout: 2000 }, arg)
		.then(() => true)
		.catch(() => false);

// the drawer must be open for its search field to be focusable
if (!(await isOpen())) {
	await press('и', 'KeyB', { ctrlKey: true });
	await waitFor(
		() =>
			document
				.querySelector('.dt-frame')
				?.classList.contains('is-open') ?? false,
	);
}
check('the drawer is open', await isOpen());

await press('л', 'KeyK', { ctrlKey: true });
const searchFocused = await waitFor(() =>
	document.activeElement?.classList.contains('dt-search-input'),
);
check('Cyrillic Ctrl+K focuses the sidebar search', searchFocused);

const wasOpen = await isOpen();
await press('и', 'KeyB', { ctrlKey: true });
const toggled = await waitFor(
	(open) =>
		(document
			.querySelector('.dt-frame')
			?.classList.contains('is-open') ?? false) !== open,
	wasOpen,
);
check('Cyrillic Ctrl+B toggles the drawer', toggled);

const capsWasOpen = await isOpen();
await press('B', 'KeyB', { ctrlKey: true });
const capsToggled = await waitFor(
	(open) =>
		(document
			.querySelector('.dt-frame')
			?.classList.contains('is-open') ?? false) !== open,
	capsWasOpen,
);
check('Caps Lock Ctrl+B toggles the drawer', capsToggled);

// the home omnibox claims Ctrl+K before the drawer; check it maps too
await visit(page, '/');
await page.evaluate(() => document.activeElement?.blur?.());
await press('л', 'KeyK', { ctrlKey: true });
const omniFocused = await waitFor(() =>
	document.activeElement?.classList.contains('dt-omni-input'),
);
check('Cyrillic Ctrl+K focuses the home omnibox', omniFocused);

await finish(browser);
