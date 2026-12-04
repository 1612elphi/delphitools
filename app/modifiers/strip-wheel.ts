import { modifier } from 'ember-modifier';

// shortcut: dt-side, move into the kit's CanonPageStrip on its next release
export default modifier((strip: HTMLElement) => {
	const onWheel = (event: WheelEvent) => {
		const list = (event.target as Element).closest('ol');
		if (!list || event.deltaX || event.ctrlKey) return;
		const before = list.scrollLeft;
		list.scrollLeft +=
			event.deltaMode === 1
				? event.deltaY * 16
				: event.deltaY;
		// at either end the page scrolls instead
		if (list.scrollLeft !== before) event.preventDefault();
	};
	strip.addEventListener('wheel', onWheel, { passive: false });
	return () => strip.removeEventListener('wheel', onWheel);
});
