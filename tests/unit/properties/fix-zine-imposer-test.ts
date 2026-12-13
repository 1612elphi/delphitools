import { module, test } from 'qunit';
import fc from 'fast-check';
import { PDFDocument } from 'pdf-lib';
import { holds, holdsAsync } from '../../helpers/property';
import {
	move,
	zinePdf,
} from 'delphitools-v2/components/tools/zine-imposer/images';
import { BLEED_MM, MM_TO_POINTS } from 'delphitools-v2/lib/imposition';
import { buildFoldLayout } from 'delphitools-v2/lib/zine-folds';

module('Property | fix zine-imposer', function () {
	// 1ec517d4
	test('move puts the page at its new index and keeps the order of the rest', function (assert) {
		holds(
			assert,
			fc.property(
				fc
					.integer({ min: 1, max: 16 })
					.chain((length) =>
						fc.tuple(
							fc.constant(length),
							fc.nat(length - 1),
							fc.nat(length - 1),
						),
					),
				([length, from, to]) => {
					const pages = Array.from(
						{ length },
						(_, i) => i,
					);
					const moved = move(pages, from, to);
					const rest = (list: number[]) =>
						list.filter(
							(page) => page !== from,
						);
					return (
						moved.length === length &&
						moved[to] === from &&
						rest(moved).join() ===
							rest(pages).join()
					);
				},
			),
			1000,
		);
	});

	test('3a3882a8 bleed grows every page by 3 mm a side around a trim box at the sheet edge', async function (assert) {
		await holdsAsync(
			assert,
			fc.asyncProperty(
				fc.oneof(
					fc.constant(buildFoldLayout('mini-8')),
					fc
						.record({
							panels: fc.constantFrom(
								4,
								6,
								8,
							),
							doubleSided:
								fc.boolean(),
							split: fc.boolean(),
						})
						.map((p) =>
							buildFoldLayout(
								'accordion',
								p,
							),
						),
				),
				fc.integer({ min: 50, max: 600 }),
				fc.integer({ min: 50, max: 600 }),
				fc.boolean(),
				async (
					layout,
					sheetWidthMm,
					sheetHeightMm,
					bleed,
				) => {
					const doc = await PDFDocument.load(
						await zinePdf({
							layout,
							images: [],
							sheetWidthMm,
							sheetHeightMm,
							bleed,
						}),
					);
					const b = bleed
						? BLEED_MM * MM_TO_POINTS
						: 0;
					const w = sheetWidthMm * MM_TO_POINTS;
					const h = sheetHeightMm * MM_TO_POINTS;
					const near = (a: number, x: number) =>
						Math.abs(a - x) < 1e-3;
					return (
						doc.getPageCount() ===
							layout.sides.length &&
						doc.getPages().every((page) => {
							const size =
								page.getSize();
							const trim =
								page.getTrimBox();
							return (
								near(
									size.width,
									w +
										2 *
											b,
								) &&
								near(
									size.height,
									h +
										2 *
											b,
								) &&
								near(
									trim.x,
									b,
								) &&
								near(
									trim.y,
									b,
								) &&
								near(
									trim.width,
									w,
								) &&
								near(
									trim.height,
									h,
								)
							);
						})
					);
				},
			),
			40,
		);
	});
});
