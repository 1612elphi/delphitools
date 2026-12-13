import { module, test } from 'qunit';
import fc from 'fast-check';
import { Canvas } from 'fabric';
import { holds } from '../../helpers/property';
import {
	createEmptyDoc,
	createShapeLayer,
	type Transform,
} from 'delphitools-v2/lib/substrata/doc-model';
import {
	createReconcileState,
	reconcile,
} from 'delphitools-v2/lib/substrata/sync';
import { layerMatrix } from 'delphitools-v2/lib/substrata/transform-matrix';
import { cssColour } from 'delphitools-v2/components/colour-field';

const skew = fc.double({ min: -60, max: 60, noNaN: true });
const transform = fc.record({
	x: fc.double({ min: -2000, max: 2000, noNaN: true }),
	y: fc.double({ min: -2000, max: 2000, noNaN: true }),
	scaleX: fc.double({ min: 0.05, max: 20, noNaN: true }),
	scaleY: fc.double({ min: 0.05, max: 20, noNaN: true }),
	angle: fc.double({ min: 0, max: 360, maxExcluded: true, noNaN: true }),
	flipX: fc.boolean(),
	flipY: fc.boolean(),
	skewX: fc.oneof(fc.constant(0), skew),
	skewY: fc.oneof(fc.constant(0), skew),
});

// fabric needs real canvas
module('Property | fix substrata sync', function () {
	test('d6f76b8f after any shear drag, a reconcile draws the layer with the document transform', function (assert) {
		const canvas = new Canvas(document.createElement('canvas'), {
			renderOnAddRemove: false,
		});
		canvas.requestRenderAll = () => {};
		const state = createReconcileState();
		const layer = createShapeLayer({
			name: 's',
			params: {
				shape: 'rectangle',
				width: 40,
				height: 30,
				cornerRadius: 0,
			},
			fill: '#000000',
			stroke: null,
			transform: {
				x: 0,
				y: 0,
				scaleX: 1,
				scaleY: 1,
				angle: 0,
				flipX: false,
				flipY: false,
			},
		});
		try {
			holds(
				assert,
				fc.property(
					fc.array(
						fc.tuple(transform, skew, skew),
						{
							minLength: 1,
							maxLength: 6,
						},
					),
					(steps) => {
						for (const [
							t,
							dragX,
							dragY,
						] of steps) {
							const obj =
								state.byId.get(
									layer.id,
								);
							obj?.set({
								skewX: dragX,
								skewY: dragY,
							});
							const doc = {
								...createEmptyDoc(
									't',
								),
								layers: [
									{
										...layer,
										transform: t as Transform,
									},
								],
							};
							reconcile(
								canvas,
								doc,
								state,
							);
							const drawn = state.byId
								.get(layer.id)!
								.calcOwnMatrix();
							const want =
								layerMatrix(t);
							if (
								!want.every(
									(
										v,
										i,
									) =>
										Math.abs(
											v -
												drawn[
													i
												]!,
										) <=
										1e-9 *
											Math.max(
												1,
												Math.abs(
													v,
												),
											),
								)
							)
								return false;
						}
						return true;
					},
				),
				100,
			);
		} finally {
			void canvas.dispose();
		}
	});

	const docColour = fc.oneof(
		fc.string(),
		fc
			.array(
				fc.constantFrom(
					'#ff0000',
					'red',
					'rgb(1, 2, 3)',
					';',
					':',
					'"',
					'background-image',
					'url(',
					'URL(',
					')',
					'//a.example/x.png',
					' ',
				),
				{ maxLength: 6 },
			)
			.map((parts) => parts.join('')),
	);

	test('6c5a8f82 a doc colour is one declaration value, or nothing', function (assert) {
		holds(
			assert,
			fc.property(docColour, (value) => {
				const out = cssColour(value);
				return (
					(out === value || out === '') &&
					!/[;:"'{}<>\\]/.test(out)
				);
			}),
			500,
		);
	});

	test('6c5a8f82 a doc colour never names a resource to fetch', function (assert) {
		holds(
			assert,
			fc.property(
				docColour,
				(value) => !/url\s*\(/i.test(cssColour(value)),
			),
			500,
		);
	});
});
