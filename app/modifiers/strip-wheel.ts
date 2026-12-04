import { modifier } from 'ember-modifier';

// shortcut: dt-side, move into the kit's CanonPageStrip on its next release
export default modifier((strip: HTMLElement) => {
	const onWheel = (event: WheelEvent) => {
		const list = (event.target as Element).closest('ol');
		if (
			!list ||
			Math.abs(event.deltaX) >= Math.abs(event.deltaY) ||
			event.ctrlKey
		)
			return;
		const unit =
			event.deltaMode === 1
				? 16
				: event.deltaMode === 2
					? list.clientWidth
					: 1;
		const before = list.scrollLeft;
		list.scrollLeft += event.deltaY * unit;
		// ends pass to page
		if (list.scrollLeft !== before) event.preventDefault();
	};
	strip.addEventListener('wheel', onWheel, { passive: false });
	return () => strip.removeEventListener('wheel', onWheel);
});
