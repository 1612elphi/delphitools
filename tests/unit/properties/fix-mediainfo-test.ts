import { module, test } from 'qunit';
import fc from 'fast-check';
import { trackRows, type TrackType } from 'delphitools-v2/lib/mediainfo';
import { holds } from '../../helpers/property';

const TYPES: TrackType[] = ['General', 'Video', 'Audio', 'Text'];

function seconds(clock: string): number {
	const [h, min, s] = clock.split(':');
	return Number(h) * 3600 + Number(min) * 60 + Number(s);
}

module('Property | fix mediainfo', function () {
	// 5a2d2dbb
	test('a Duration row reads the track duration as seconds', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(...TYPES),
				fc.oneof(
					fc.constant(6),
					fc.double({
						min: 0,
						max: 360000,
						noNaN: true,
					}),
				),
				fc.boolean(),
				(type, duration, asText) => {
					const row = trackRows({
						'@type': type,
						Duration: asText
							? String(duration)
							: duration,
					}).find((r) => r.label === 'Duration');
					return (
						row !== undefined &&
						Math.abs(
							seconds(row.value) -
								duration,
						) <= 0.000501
					);
				},
			),
		);
	});
});
