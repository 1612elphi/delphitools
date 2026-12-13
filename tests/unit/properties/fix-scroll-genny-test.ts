import { module, test } from 'qunit';
import fc from 'fast-check';
import {
	geometry,
	maxRatioSide,
	slices,
} from 'delphitools-v2/components/tools/scroll-genny/scroll';
import { holds } from '../../helpers/property';

const side = fc.integer({ min: 1, max: maxRatioSide });

module('Property | fix scroll-genny', function () {
	test('c37af27a the slides hold the whole image, in order, with no slide to spare', function (assert) {
		holds(
			assert,
			fc.property(
				fc.integer({ min: 1, max: 20000 }),
				fc.integer({ min: 1, max: 8000 }),
				side,
				side,
				(width, height, across, down) => {
					const g = geometry(
						width,
						height,
						across / down,
					)!;
					const strip =
						g.tileWidth * g.slideCount;
					if (strip < width) return false;
					if (strip - width >= g.tileWidth)
						return false;
					if (g.needsFill !== strip > width)
						return false;
					let taken = 0;
					const cut = slices(g);
					if (cut.length !== g.slideCount)
						return false;
					for (const [
						index,
						slice,
					] of cut.entries()) {
						if (slice.sourceX !== taken)
							return false;
						if (slice.sourceWidth < 1)
							return false;
						if (
							slice.drawX +
								slice.sourceWidth >
							g.tileWidth
						)
							return false;
						if (
							slice.sourceWidth <
								g.tileWidth &&
							!slice.isFillEdge
						)
							return false;
						if (
							slice.isFillEdge &&
							index !== 0 &&
							index !==
								g.slideCount - 1
						)
							return false;
						taken += slice.sourceWidth;
					}
					return taken === width;
				},
			),
			1000,
		);
	});
});
