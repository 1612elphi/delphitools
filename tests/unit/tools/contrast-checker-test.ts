import { module, test } from 'qunit';
import {
	contrastFigure,
	contrastRatio,
	fromHsl,
	hsl,
	parseHex,
} from 'delphicanon/lib/colour';
import {
	adjust,
	apcaGrade,
	apcaScore,
	apcaTargets,
	apcaUses,
	grade,
	lcFigure,
	meets,
	share,
	suggest,
	targets,
} from 'delphitools-v2/components/tools/contrast-checker/contrast';

const colour = (code: string) => parseHex(code)!;
const white = colour('FFFFFF');
const black = colour('000000');

module('Unit | Tool | contrast-checker', function () {
	test('grades at the thresholds', function (assert) {
		assert.deepEqual([21, 7, 6.99, 4.5, 4.49, 3, 2.99].map(grade), [
			'AAA',
			'AAA',
			'AA',
			'AA',
			'AA Large',
			'AA Large',
			'Fail',
		]);
	});

	test('the figure never rounds up past a threshold', function (assert) {
		assert.strictEqual(contrastFigure(4.499), '4.49');
		assert.strictEqual(contrastFigure(4.5), '4.5');
		assert.strictEqual(contrastFigure(7.001), '7');
		assert.strictEqual(
			contrastFigure(contrastRatio(white, black)),
			'21',
		);
	});

	test('the scale is logarithmic from 1 to 21', function (assert) {
		assert.strictEqual(share(1), 0);
		assert.strictEqual(share(0.5), 0);
		assert.strictEqual(share(21), 1);
		assert.true(Math.abs(share(Math.sqrt(21)) - 0.5) < 1e-9);
	});

	test('adjust moves grey to the nearest passing lightness, darker on white', function (assert) {
		const grey = colour('777777');
		const fixed = adjust(grey, white, 4.5);
		assert.true(contrastRatio(fixed, white) >= 4.5);
		assert.true(hsl(fixed)[2] < hsl(grey)[2]);
		// nearest lightness, not extreme
		const [h, s, l] = hsl(fixed);
		assert.true(contrastRatio(fromHsl(h, s, l + 1), white) < 4.5);
	});

	test('adjust moves lighter on a dark ground', function (assert) {
		const dark = colour('1A1A2E');
		const ink = colour('444444');
		const fixed = adjust(ink, dark, 7);
		assert.true(contrastRatio(fixed, dark) >= 7);
		assert.true(hsl(fixed)[2] > hsl(ink)[2]);
	});

	test('suggestions are empty once the level passes, and when none reaches it', function (assert) {
		const [fgAa, fgAaa, bgAa] = targets;
		assert.strictEqual(suggest(fgAa!, black, white), undefined);
		const grey = colour('808080');
		const candidate = suggest(fgAa!, grey, grey);
		assert.true(contrastRatio(candidate!, grey) >= 4.5);
		const moved = suggest(bgAa!, grey, grey);
		assert.true(contrastRatio(grey, moved!) >= 4.5);
		// max 5.32:1 on grey
		assert.strictEqual(suggest(fgAaa!, grey, grey), undefined);
	});

	test('APCA uses compare the absolute Lc with their threshold', function (assert) {
		const lit = (lc: number) =>
			apcaUses
				.filter((use) => meets(use, lc))
				.map((use) => use.name);
		assert.deepEqual(lit(75), [
			'Body text',
			'Large text',
			'Controls',
			'Decoration',
		]);
		assert.deepEqual(lit(-75), lit(75));
		assert.deepEqual(lit(74.9), [
			'Large text',
			'Controls',
			'Decoration',
		]);
		assert.deepEqual(lit(-74.9), lit(74.9));
		assert.deepEqual(lit(15), []);
		assert.deepEqual(lit(-15), []);
		assert.deepEqual(lit(14.9), ['Hidden']);
		assert.deepEqual(lit(-14.9), ['Hidden']);
		assert.deepEqual(lit(0), ['Hidden']);
	});

	test('APCA grade is the first use met', function (assert) {
		assert.deepEqual(
			[106, -75, 74.9, 60, -45, 30, 29.9, 14.9].map(
				apcaGrade,
			),
			[
				'Body text',
				'Body text',
				'Large text',
				'Large text',
				'Controls',
				'Decoration',
				'Fail',
				'Fail',
			],
		);
	});

	test('the Lc figure keeps the sign and never rounds up past a threshold', function (assert) {
		assert.strictEqual(lcFigure(74.96), '74.9');
		assert.strictEqual(lcFigure(-74.96), '\u221274.9');
		assert.strictEqual(lcFigure(75), '75.0');
		assert.strictEqual(lcFigure(-0.05), '0.0');
		assert.strictEqual(lcFigure(0), '0.0');
	});

	test('APCA suggestions reach their Lc', function (assert) {
		const grey = colour('808080');
		const [fg75, fg90, bg75] = apcaTargets;
		assert.strictEqual(
			suggest(fg75!, black, white, apcaScore),
			undefined,
		);
		const text = suggest(fg75!, grey, white, apcaScore)!;
		assert.true(apcaScore(text, white) >= 75);
		const ink = colour('333333');
		const ground = suggest(
			bg75!,
			ink,
			colour('A0A0A0'),
			apcaScore,
		)!;
		assert.true(apcaScore(ink, ground) >= 75);
		// max |Lc| on mid grey is below 90
		assert.strictEqual(
			suggest(fg90!, grey, grey, apcaScore),
			undefined,
		);
	});
});
