import { module, test } from 'qunit';
import { launchState } from 'delphitools-v2/components/tools/crop-factor/flags';
import {
	drawLens,
	lenses,
	STOPS,
	zoomFocal,
	zoomPosition,
} from 'delphitools-v2/components/tools/crop-factor/lens-geometry';
import {
	cropText,
	equivalents,
	sensors,
} from 'delphitools-v2/components/tools/crop-factor/optics';

const sensor = (id: string) => sensors.find((s) => s.id === id)!;
const size = { width: 540, height: 300 };

module('Unit | Tool | crop-factor', function () {
	test('crop factors are measured on the diagonal against 36 x 24', function (assert) {
		assert.deepEqual(
			['medium', 'full', 'aps-c', 'mft'].map((id) =>
				cropText(sensor(id)),
			),
			['0.79×', '1.00×', '1.53×', '2.00×'],
		);
	});

	test('equivalents scale focal and aperture by the crop, ISO by its square', function (assert) {
		assert.deepEqual(equivalents(sensor('mft'), 25, 1.4, 400), {
			focal: 50,
			aperture: 2.8,
			iso: 1600,
			angle: 38,
		});
	});

	test('a 1.00× sensor changes nothing', function (assert) {
		const same = equivalents(sensor('full'), 400, 0.95, 400);
		assert.strictEqual(same.focal, 400);
		assert.strictEqual(same.aperture, 0.95);
		assert.strictEqual(same.iso, 400);
	});

	test('the zoom position and focal length are inverses', function (assert) {
		for (const focal of [18, 19, 50, 200, 399, 400])
			assert.strictEqual(
				zoomFocal(zoomPosition(focal)),
				focal,
			);
	});

	test('every lens draws at every stop with finite coordinates', function (assert) {
		for (const { id, focal } of lenses)
			for (const stop of STOPS) {
				const drawing = drawLens({
					lens: id,
					focal: focal ?? 35,
					stop,
					tc: 1,
					...size,
				});
				const text = JSON.stringify(drawing);
				assert.notOk(
					/NaN|Infinity|null/.test(text),
					`${id} f/${stop}`,
				);
				assert.strictEqual(
					drawing.nox !== undefined,
					stop === 0.95,
				);
			}
	});

	test('the barrel stays centred while the zoom extends', function (assert) {
		for (const focal of [18, 70, 400]) {
			const { ink } = drawLens({
				lens: 'zoom',
				focal,
				stop: 4,
				tc: 1,
				...size,
			});
			const xs = [...ink.matchAll(/[MHL](-?[\d.]+)/g)].map(
				(m) => Number(m[1]),
			);
			const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
			assert.true(
				Math.abs(middle - size.width / 2) < 4,
				`${focal} mm: ${middle}`,
			);
		}
	});

	test('launch flags are checked against the lists', function (assert) {
		const state = launchState(
			'?cfSensor=aps-c&cfLens=zoom&cfFocal=200&cfStop=4&cfTc=1.4',
		);
		assert.strictEqual(state.sensor.id, 'aps-c');
		assert.deepEqual(
			[state.lens, state.focal, state.stop, state.tc],
			['zoom', 200, 4, 1.4],
		);
		const fallback = launchState(
			'?cfSensor=x&cfLens=x&cfFocal=9999&cfStop=3&cfTc=9',
		);
		assert.deepEqual(
			[
				fallback.sensor.id,
				fallback.lens,
				fallback.focal,
				fallback.stop,
				fallback.tc,
			],
			['mft', 'gon', 35, 2.8, 1],
		);
	});
});
