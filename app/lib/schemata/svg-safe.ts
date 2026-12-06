const BANNED = 'script, foreignObject, iframe, embed, object, link';
const ANIMATED = 'set, animate, animateMotion, animateTransform';
// fragment or embedded raster
const SAFE_REF = /^\s*(#|data:image\/(png|jpeg|gif|webp|avif|bmp);)/i;
const IMPORT = /@import[^;]*;?/gi;

const local = (name: string) => name.slice(name.indexOf(':') + 1).toLowerCase();

/** null when unparseable */
export function safeSvg(svg: string): string | null {
	const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
	if (doc.querySelector('parsererror')) return null;
	for (const node of [...doc.childNodes])
		if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE)
			node.remove();
	for (const el of doc.querySelectorAll(BANNED)) el.remove();
	// smil can rewrite href
	for (const el of doc.querySelectorAll(ANIMATED)) {
		const target = local(el.getAttribute('attributeName') ?? '');
		if (target === 'href' || target.startsWith('on')) el.remove();
	}
	for (const el of doc.querySelectorAll('*'))
		for (const { name, value } of [...el.attributes]) {
			const bare = local(name);
			if (
				bare.startsWith('on') ||
				(bare === 'href' && !SAFE_REF.test(value)) ||
				(bare === 'style' && /@import/i.test(value))
			)
				el.removeAttribute(name);
		}
	for (const style of doc.querySelectorAll('style'))
		style.textContent = (style.textContent ?? '').replace(
			IMPORT,
			'',
		);
	return new XMLSerializer().serializeToString(doc);
}
