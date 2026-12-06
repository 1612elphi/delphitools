import { modifier } from 'ember-modifier';
import { isTypingTarget } from 'delphitools-v2/lib/typing-target';

/** Left and right call `onStep(-1 | 1)` while `active`, unless focus is in a control that uses the arrows. */
export default modifier(
	(
		_element: HTMLElement,
		[onStep]: [(delta: number) => void],
		{ active = true }: { active?: boolean },
	) => {
		if (!active) return;
		const keydown = (event: KeyboardEvent) => {
			if (
				isTypingTarget(event.target) ||
				event.metaKey ||
				event.ctrlKey ||
				event.altKey
			)
				return;
			if (event.key === 'ArrowLeft') onStep(-1);
			else if (event.key === 'ArrowRight') onStep(1);
			else return;
			event.preventDefault();
		};
		document.addEventListener('keydown', keydown);
		return () => document.removeEventListener('keydown', keydown);
	},
);
