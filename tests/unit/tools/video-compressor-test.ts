import { module, test } from 'qunit';
import {
	MB,
	autoSize,
	capSize,
	formatMB,
	planBitrate,
	retryBitrate,
	sourceVideoBitrate,
	videoBitrate,
} from 'delphitools-v2/components/tools/video-compressor/plan';

const hd = { width: 1920, height: 1080, fps: 30 };

module('Unit | Tool | video-compressor', function () {
	test('videoBitrate fills the target minus audio and the overhead margin', function (assert) {
		// 10 MB over 100 s: 800 kbps total, 3% off, 128 kbps audio
		assert.strictEqual(
			videoBitrate(10 * MB, 100, 128_000),
			648_000,
		);
		assert.strictEqual(videoBitrate(10 * MB, 100, 0), 776_000);
		const bits =
			((videoBitrate(8 * MB, 37, 96_000) + 96_000) * 37) / 8;
		assert.true(
			bits < 8 * MB,
			'the planned stream fits the target',
		);
	});

	test('videoBitrate goes non-positive when audio alone fills the target', function (assert) {
		assert.true(videoBitrate(1 * MB, 600, 160_000) < 0);
		assert.strictEqual(videoBitrate(10 * MB, 0, 0), 0);
	});

	test('retryBitrate scales by the overshoot with a margin', function (assert) {
		assert.strictEqual(
			retryBitrate(1_000_000, 10 * MB, 12.5 * MB),
			760_000,
		);
		assert.true(
			retryBitrate(500_000, 8 * MB, 9 * MB) <
				500_000 * (8 / 9),
		);
	});

	test('capSize limits the short side, keeps the aspect and even sides', function (assert) {
		assert.deepEqual(capSize(1920, 1080, null), {
			width: 1920,
			height: 1080,
		});
		assert.deepEqual(capSize(3840, 2160, 720), {
			width: 1280,
			height: 720,
		});
		assert.deepEqual(capSize(1080, 1920, 480), {
			width: 480,
			height: 854,
		});
		assert.deepEqual(
			capSize(1280, 720, 1080),
			{ width: 1280, height: 720 },
			'never upscales',
		);
		assert.deepEqual(capSize(641, 361, null), {
			width: 642,
			height: 362,
		});
		const { width, height } = capSize(1440, 1080, 480);
		assert.strictEqual(height, 480);
		assert.strictEqual(width % 2, 0);
	});

	test('planBitrate never plans above the source video bitrate', function (assert) {
		// 100 MB over 10 s wants ~77 Mbps; a 2 Mbps source caps it
		assert.deepEqual(
			planBitrate(100 * MB, 10, 128_000, 2_000_000),
			{
				bitrate: 2_000_000,
				capped: true,
			},
		);
		assert.deepEqual(planBitrate(1 * MB, 10, 128_000, 2_000_000), {
			bitrate: 648_000,
			capped: false,
		});
	});

	test('sourceVideoBitrate falls back to the file rate less audio', function (assert) {
		// 2.5 MB over 10 s is 2 Mbps; 128 kbps of it audio
		assert.strictEqual(
			sourceVideoBitrate(2.5 * MB, 10, 128_000),
			1_872_000,
		);
		assert.strictEqual(
			sourceVideoBitrate(2.5 * MB, 0, 0),
			Infinity,
			'no duration, no cap',
		);
	});

	test('formatMB is decimal megabytes, floored', function (assert) {
		assert.strictEqual(formatMB(8_400_000), '8.40 MB');
		assert.strictEqual(formatMB(599_700), '0.59 MB');
		assert.strictEqual(formatMB(24_990_000), '24.9 MB');
	});

	test('autoSize keeps the largest size the bitrate can feed', function (assert) {
		// 5 Mbps at 1080p30 is 0.08 bits per pixel, above H.264's floor
		assert.deepEqual(autoSize(hd, 5_000_000, 'avc'), {
			width: 1920,
			height: 1080,
		});
		// 2.46 Mbps (20 MB over a minute) is too thin for 1080p, fine at 720p
		assert.deepEqual(autoSize(hd, 2_460_000, 'avc'), {
			width: 1280,
			height: 720,
		});
		assert.deepEqual(
			autoSize(
				{ ...hd, width: 1080, height: 1920 },
				2_460_000,
				'avc',
			),
			{ width: 720, height: 1280 },
			'portrait steps its short side',
		);
		assert.deepEqual(
			autoSize(
				{ width: 640, height: 360, fps: 30 },
				1e9,
				'avc',
			),
			{ width: 640, height: 360 },
			'never upscales',
		);
	});

	test('autoSize gives leaner codecs more pixels per bit', function (assert) {
		assert.deepEqual(autoSize(hd, 3_000_000, 'avc'), {
			width: 1280,
			height: 720,
		});
		assert.deepEqual(autoSize(hd, 3_000_000, 'hevc'), {
			width: 1920,
			height: 1080,
		});
	});

	test('autoSize falls to the smallest rung, and honours a ceiling', function (assert) {
		assert.deepEqual(autoSize(hd, 50_000, 'av1'), {
			width: 256,
			height: 144,
		});
		assert.deepEqual(
			autoSize(hd, 1e9, 'avc', 1080),
			{ width: 1280, height: 720 },
			'below 1080 the largest is 720',
		);
		assert.deepEqual(
			autoSize(
				{ width: 641, height: 361, fps: 30 },
				1e9,
				'avc',
				362,
			),
			{ width: 426, height: 240 },
			'a rung a pixel under the source is no step',
		);
	});

	test('autoSize under the last size steps one rung, and stops at the smallest', function (assert) {
		// the steps Auto takes when nothing fits at a size
		assert.deepEqual(autoSize(hd, 2_460_000, 'avc', 720), {
			width: 960,
			height: 540,
		});
		assert.deepEqual(autoSize(hd, 2_460_000, 'avc', 540), {
			width: 854,
			height: 480,
		});
		assert.deepEqual(
			autoSize(hd, 2_460_000, 'avc', 144),
			{ width: 256, height: 144 },
			'no rung under the smallest: the same size, so Auto stops',
		);
	});
});
