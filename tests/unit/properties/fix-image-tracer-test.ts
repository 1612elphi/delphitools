import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	DISPLAY_PIXELS,
	displaySize,
} from 'delphitools-v2/components/tools/image-tracer/engine';
import { svgSize } from 'delphitools-v2/components/tools/image-tracer/trace';

const side = fc.integer({ min: 1, max: 20000 });

module('Property | fix image-tracer', function () {
	test('2b8f8d8c the shown trace fits the display at the source shape', function (assert) {
		holds(
			assert,
			fc.property(side, side, (width, height) => {
				const shown = displaySize(width, height);
				const scale = Math.min(
					1,
					DISPLAY_PIXELS /
						Math.max(width, height),
				);
				return (
					Math.max(shown.width, shown.height) <=
						DISPLAY_PIXELS &&
					shown.width >= 1 &&
					shown.height >= 1 &&
					Math.abs(shown.width - width * scale) <=
						1 &&
					Math.abs(
						shown.height - height * scale,
					) <= 1
				);
			}),
			1000,
		);
	});

	test('2b8f8d8c a root with no viewBox is sized by its width and height', function (assert) {
		holds(
			assert,
			fc.property(
				side,
				side,
				fc.option(fc.tuple(side, side), {
					nil: undefined,
				}),
				(width, height, box) => {
					const got = svgSize(
						`<svg width="${width}" height="${height}"${box ? ` viewBox="0 0 ${box[0]} ${box[1]}"` : ''} version="1.1" xmlns="http://www.w3.org/2000/svg"><path d="M 0 0 Z" /></svg>`,
					);
					return (
						got?.width ===
							(box?.[0] ?? width) &&
						got.height ===
							(box?.[1] ?? height)
					);
				},
			),
		);
	});
});
