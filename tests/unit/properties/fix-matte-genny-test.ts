import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	fit,
	heightOf,
	longestSide,
	maxRatio,
	minWidth,
	widthLimit,
} from 'delphitools-v2/components/tools/matte-genny/matte';

const ratio = fc.integer({ min: 1, max: maxRatio });

module('Property | fix matte-genny', function () {
	test('24aab7fb the frame has the ratio asked for, landscape included', function (assert) {
		holds(
			assert,
			fc.property(
				ratio,
				ratio,
				fc.integer({ min: minWidth, max: longestSide }),
				(w, h, asked) => {
					const width = Math.min(
						asked,
						widthLimit(w, h),
					);
					const height = heightOf(width, w, h);
					return (
						Math.abs(
							height * w - width * h,
						) <=
							w / 2 &&
						(w <= h || height <= width) &&
						Math.max(width, height) <=
							longestSide
					);
				},
			),
			1000,
		);
	});

	test('24aab7fb the photo stays inside the padding in a frame of any ratio', function (assert) {
		const side = fc.integer({ min: 1, max: 8192 });
		holds(
			assert,
			fc.property(
				side,
				side,
				ratio,
				ratio,
				fc.integer({ min: minWidth, max: 4096 }),
				fc.integer({ min: 0, max: 400 }),
				(iw, ih, w, h, width, padding) => {
					const box = {
						width,
						height: heightOf(width, w, h),
					};
					const r = fit(
						{ width: iw, height: ih },
						box,
						padding,
					);
					if (r.width === 0) return true;
					const e = 1e-6;
					return (
						r.x >= padding - e &&
						r.y >= padding - e &&
						r.x + r.width <=
							box.width -
								padding +
								e &&
						r.y + r.height <=
							box.height -
								padding +
								e &&
						Math.abs(
							r.width * ih -
								r.height * iw,
						) <=
							e * iw * ih
					);
				},
			),
			1000,
		);
	});
});
