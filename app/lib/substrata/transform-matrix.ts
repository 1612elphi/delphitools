import { util, type TMat2D } from 'fabric';
import type { Transform } from './doc-model';

/** layer-local (centre origin) to scene, as fabric composes it */
export const layerMatrix = (t: Transform): TMat2D =>
	util.composeMatrix({
		translateX: t.x,
		translateY: t.y,
		angle: t.angle,
		scaleX: t.scaleX,
		scaleY: t.scaleY,
		flipX: t.flipX,
		flipY: t.flipY,
		skewX: t.skewX ?? 0,
		skewY: t.skewY ?? 0,
	});

/** scene position of a layer-local point */
export const layerToScene = (
	t: Transform,
	x: number,
	y: number,
): { x: number; y: number } => {
	const m = layerMatrix(t);
	return {
		x: m[0] * x + m[2] * y + m[4],
		y: m[1] * x + m[3] * y + m[5],
	};
};
