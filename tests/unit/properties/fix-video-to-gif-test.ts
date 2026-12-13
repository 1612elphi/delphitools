import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { frameLabel } from 'delphitools-v2/components/tools/video-to-gif';
import {
	frameCount,
	outputSize,
} from 'delphitools-v2/components/tools/video-to-gif/plan';

module('Property | fix video-to-gif', function () {
	// 2be50fa5
	test('the frame label is plural exactly when the count is not one', function (assert) {
		const seconds = fc.double({ min: 0, max: 60, noNaN: true });
		holds(
			assert,
			fc.property(
				seconds,
				seconds,
				fc.integer({ min: 1, max: 50 }),
				(start, end, fps) => {
					const count = frameCount(
						start,
						end,
						fps,
					);
					return (
						count >= 1 &&
						frameLabel(count) ===
							`${count} frame${count === 1 ? '' : 's'}`
					);
				},
			),
		);
		assert.strictEqual(frameLabel(1), '1 frame');
	});

	// 70d744a9
	test('outputSize never upscales and keeps the aspect', function (assert) {
		const edge = fc.integer({ min: 1, max: 8192 });
		holds(
			assert,
			fc.property(
				fc.integer({ min: 16, max: 1920 }),
				edge,
				edge,
				(asked, sourceWidth, sourceHeight) => {
					const [w, h] = outputSize(
						asked,
						sourceWidth,
						sourceHeight,
					);
					return (
						w ===
							Math.min(
								asked,
								sourceWidth,
							) &&
						Math.abs(
							h -
								(w *
									sourceHeight) /
									sourceWidth,
						) <= 0.5
					);
				},
			),
		);
	});
});
