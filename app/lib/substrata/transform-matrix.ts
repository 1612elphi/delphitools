import { util, type TMat2D, type XY } from 'fabric';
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
		skewX: t.skewX,
		skewY: t.skewY,
	});

/** scene position of a layer-local point */
export const layerToScene = (t: Transform, x: number, y: number): XY =>
	util.transformPoint({ x, y }, layerMatrix(t));
