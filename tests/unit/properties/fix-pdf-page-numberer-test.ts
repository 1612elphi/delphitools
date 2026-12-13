import { module, test } from 'qunit';
import fc from 'fast-check';
import {
	FONTS,
	unitWidth,
	watermarkAt,
} from 'delphitools-v2/components/tools/pdf-page-numberer/stamp';
import { holds } from '../../helpers/property';

const text = fc.oneof(
	fc.constant('CONFIDENTIAL DRAFT COPY'),
	fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 80 }),
);
const side = fc.double({ min: 72, max: 4000, noNaN: true });

module('Property | fix pdf-page-numberer', function () {
	// 43dbef09
	test('the rotated watermark box stays inside the page', function (assert) {
		holds(
			assert,
			fc.property(
				side,
				side,
				text,
				fc.constantFrom(...FONTS),
				(w, h, stamp, font) => {
					const { x, y, size } = watermarkAt(
						w,
						h,
						stamp,
						font,
					);
					const run =
						unitWidth(stamp, font) * size;
					const k = Math.SQRT1_2;
					const eps = 1e-9 * Math.max(w, h);
					// descender to ascender
					return [
						[0, -0.25 * size],
						[run, -0.25 * size],
						[0, 0.75 * size],
						[run, 0.75 * size],
					].every(([u, v]) => {
						const cx = x + (u! - v!) * k;
						const cy = y + (u! + v!) * k;
						return (
							size > 0 &&
							cx >= -eps &&
							cx <= w + eps &&
							cy >= -eps &&
							cy <= h + eps
						);
					});
				},
			),
			1000,
		);
	});
});
