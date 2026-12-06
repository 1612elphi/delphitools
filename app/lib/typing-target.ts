/** True when a key event's target is a control that uses the arrow keys itself. */
export const isTypingTarget = (target: EventTarget | null) =>
	target instanceof Element &&
	!!target.closest(
		'input, textarea, select, [contenteditable], [role="slider"], [role="spinbutton"], [role="radio"]',
	);
