import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { pinSvgSize } from 'delphitools-v2/lib/svg-size';
import {
	fileName,
	sizes,
	snippet,
} from 'delphitools-v2/components/tools/favicon-genny/favicon';

const edge = 512;
const side = fc.integer({ min: 1, max: 4000 });
// unresolvable img sizes
const loose = fc.constantFrom(
	undefined,
	'100%',
	'50%',
	'1em',
	'2.5rem',
	'auto',
);
const px = fc
	.tuple(side, fc.constantFrom('', 'px'))
	.map(([n, unit]) => n + unit);

const attribute = (name: string, value: string | undefined) =>
	value === undefined ? '' : ` ${name}="${value}"`;

module('Property | fix favicon-genny', function () {
	test('e05e8e28 an svg is pinned to a pixel size in its own proportions', function (assert) {
		holds(
			assert,
			fc.property(
				fc.option(fc.tuple(side, side), {
					nil: undefined,
				}),
				fc.oneof(loose, px),
				fc.oneof(loose, px),
				(box, width, height) => {
					const svg = `<svg xmlns="http://www.w3.org/2000/svg"${attribute('width', width)}${attribute('height', height)}${box ? ` viewBox="0 0 ${box[0]} ${box[1]}"` : ''}><rect width="1" height="1"/></svg>`;
					const pinned = pinSvgSize(svg, edge);
					if (pinned === null) return false;
					const root =
						new DOMParser().parseFromString(
							pinned,
							'image/svg+xml',
						).documentElement;
					const w = Number(
						root.getAttribute('width'),
					);
					const h = Number(
						root.getAttribute('height'),
					);
					const sized =
						width !== undefined &&
						height !== undefined &&
						/^\d/.test(width) &&
						/^\d/.test(height) &&
						!/[%m]/.test(width + height);
					const [sw, sh] =
						box ??
						(sized
							? [
									parseFloat(
										width,
									),
									parseFloat(
										height,
									),
								]
							: [edge, edge]);
					const scale = edge / Math.max(sw, sh);
					return (
						Math.abs(
							Math.max(w, h) - edge,
						) < 1e-9 &&
						Math.abs(w - sw * scale) <
							1e-9 &&
						Math.abs(h - sh * scale) <
							1e-9 &&
						(box || sized
							? root.getAttribute(
									'viewBox',
								) ===
								`0 0 ${sw} ${sh}`
							: true)
					);
				},
			),
		);
	});

	test('e05e8e28 the snippet links the ico and only files the tool makes', function (assert) {
		const hrefs = [...snippet.matchAll(/href="([^"]+)"/g)].map(
			(m) => m[1],
		);
		const made = new Set([
			'/favicon.ico',
			...sizes.map((size) => `/${fileName(size)}`),
		]);
		assert.true(hrefs.includes('/favicon.ico'));
		for (const href of hrefs) assert.true(made.has(href!), href);
	});
});
