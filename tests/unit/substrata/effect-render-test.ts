import { module, test } from 'qunit';
import { Point, util } from 'fabric';
import {
	bakedOffset,
	type EffectGeom,
} from 'delphitools-v2/lib/substrata/effect-render';

module('Unit | Substrata | effect-render', function () {
	test('bakedOffset lands the scene offset through the layer matrix', function (assert) {
		const cases: Omit<EffectGeom, 'kx' | 'ky'>[] = [
			{
				sx: 1,
				sy: 1,
				angle: 0,
				flipX: false,
				flipY: false,
				skewX: 0,
				skewY: 0,
			},
			{
				sx: 2,
				sy: 1,
				angle: 0,
				flipX: false,
				flipY: false,
				skewX: 45,
				skewY: 0,
			},
			{
				sx: 0.5,
				sy: 3,
				angle: 30,
				flipX: true,
				flipY: false,
				skewX: 20,
				skewY: -35,
			},
			{
				sx: 1.5,
				sy: 0.8,
				angle: 200,
				flipX: false,
				flipY: true,
				skewX: -10,
				skewY: 25,
			},
		];
		const [ox, oy] = [7, -12];
		for (const c of cases) {
			const g = { ...c, kx: 3, ky: 3 };
			const { dx, dy } = bakedOffset(ox, oy, g);
			// cache pixels to layer-local units, then through fabric's matrix
			const local = new Point(
				dx / (g.kx * g.sx),
				dy / (g.ky * g.sy),
			);
			const scene = util.transformPoint(
				local,
				util.composeMatrix({
					angle: c.angle,
					scaleX: c.sx,
					scaleY: c.sy,
					flipX: c.flipX,
					flipY: c.flipY,
					skewX: c.skewX,
					skewY: c.skewY,
				}),
				true,
			);
			const label = JSON.stringify(c);
			assert.true(
				Math.abs(scene.x - ox) < 1e-9,
				`${label} x`,
			);
			assert.true(
				Math.abs(scene.y - oy) < 1e-9,
				`${label} y`,
			);
		}
	});
});
