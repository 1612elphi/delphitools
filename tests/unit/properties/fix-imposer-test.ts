import { module, test } from 'qunit';
import fc from 'fast-check';
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFRef,
	PDFStream,
	degrees,
	rgb,
} from 'pdf-lib';
import { holds, holdsAsync } from '../../helpers/property';
import {
	DEFAULT_IMPOSITION_CONFIG,
	effectiveSheetH,
	effectiveSheetW,
	getLayoutById,
	imposePdf,
	placeInCell,
	turnsTopOverBottom,
	type ImpositionConfig,
} from 'delphitools-v2/lib/imposition';
import { paperSizeFor } from 'delphitools-v2/lib/paper-sizes';

const near = (a: number, b: number) =>
	Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

module('Property | fix imposer', function () {
	// dac26ca3
	test('placeInCell: centred, aspect kept, fit inside, fill covering, actual unscaled', function (assert) {
		const side = fc.double({ min: 1, max: 2000, noNaN: true });
		holds(
			assert,
			fc.property(
				fc.record({
					x: fc.double({
						min: -500,
						max: 500,
						noNaN: true,
					}),
					y: fc.double({
						min: -500,
						max: 500,
						noNaN: true,
					}),
					width: side,
					height: side,
				}),
				fc.record({ width: side, height: side }),
				fc.constantFrom(0, 90, 180, 270),
				fc.constantFrom<ImpositionConfig['scaling']>(
					'fit',
					'fill',
					'actual',
				),
				(cell, size, rotation, scaling) => {
					const box = placeInCell(
						cell,
						size,
						rotation,
						scaling,
					);
					const turn = (rotation * Math.PI) / 180;
					const [cos, sin] = [
						Math.cos(turn),
						Math.sin(turn),
					];
					const cx =
						box.x +
						(box.width / 2) * cos -
						(box.height / 2) * sin;
					const cy =
						box.y +
						(box.width / 2) * sin +
						(box.height / 2) * cos;
					const sideways = rotation % 180 === 90;
					const [w, h] = sideways
						? [box.height, box.width]
						: [box.width, box.height];
					const touches =
						near(w, cell.width) ||
						near(h, cell.height);
					const slack = 1 + 1e-9;
					const sized =
						scaling === 'actual'
							? near(
									box.width,
									size.width,
								) &&
								near(
									box.height,
									size.height,
								)
							: scaling === 'fit'
								? touches &&
									w <=
										cell.width *
											slack &&
									h <=
										cell.height *
											slack
								: touches &&
									w *
										slack >=
										cell.width &&
									h *
										slack >=
										cell.height;
					return (
						near(
							cx,
							cell.x + cell.width / 2,
						) &&
						near(
							cy,
							cell.y +
								cell.height / 2,
						) &&
						near(
							box.width * size.height,
							box.height * size.width,
						) &&
						sized
					);
				},
			),
		);
	});

	// dd5f451e
	test('folded layouts: each page once, its leaf partner registered behind it', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(
					'saddle-stitch',
					'perfect-bind',
					'four-up-booklet',
				),
				fc.constantFrom<
					ImpositionConfig['orientation']
				>('portrait', 'landscape'),
				fc.constantFrom(
					'long-edge',
					'short-edge',
				) as fc.Arbitrary<
					NonNullable<
						ImpositionConfig['duplexFlip']
					>
				>,
				fc.constantFrom(4, 8, 16, 32),
				fc.integer({ min: 1, max: 80 }),
				(
					layoutId,
					orientation,
					duplexFlip,
					signaturePages,
					pages,
				) => {
					const config: ImpositionConfig = {
						...DEFAULT_IMPOSITION_CONFIG,
						layoutId,
						orientation,
						duplexFlip,
						signaturePages,
					};
					const width = effectiveSheetW(
						config.paperSize,
						orientation,
					);
					const height = effectiveSheetH(
						config.paperSize,
						orientation,
					);
					const tumble =
						turnsTopOverBottom(config);
					const { sheets } = getLayoutById(
						layoutId,
					)!.calculate(pages, config);
					const placed = sheets
						.flatMap((s) => [
							...s.front,
							...s.back,
						])
						.map((p) => p.pageNumber)
						.filter((n) => n > 0)
						.sort((a, b) => a - b);
					if (
						placed.length !== pages ||
						placed.some(
							(n, i) => n !== i + 1,
						)
					)
						return false;
					return sheets.every((sheet) =>
						sheet.front.every((page) => {
							if (!page.pageNumber)
								return true;
							const x =
								page.x +
								page.width / 2;
							const y =
								page.y +
								page.height / 2;
							const [sx, sy] = tumble
								? [
										x,
										height -
											y,
									]
								: [
										width -
											x,
										y,
									];
							const reverse =
								sheet.back.find(
									(b) =>
										sx >
											b.x &&
										sx <
											b.x +
												b.width &&
										sy >
											b.y &&
										sy <
											b.y +
												b.height,
								);
							if (!reverse)
								return false;
							const partner =
								page.pageNumber %
									2 ===
								1
									? page.pageNumber +
										1
									: page.pageNumber -
										1;
							const turn =
								(reverse.rotation +
									(tumble
										? 180
										: 0)) %
								360;
							return (
								reverse.pageNumber ===
									(partner <=
									pages
										? partner
										: 0) &&
								turn ===
									page.rotation
							);
						}),
					);
				},
			),
		);
	});

	// bdf83f20
	test('paperSizeFor: the id it returns resolves to the same size', function (assert) {
		const mm = fc.oneof(
			fc.integer({ min: 0, max: 1200 }).map(String),
			fc
				.tuple(
					fc.integer({ min: 0, max: 1200 }),
					fc.integer({ min: 0, max: 9999 }),
				)
				.map(([a, b]) => `${a}.${b}`),
		);
		const id = fc.oneof(
			fc.constantFrom(
				'a4',
				'a3',
				'letter',
				'tabloid',
				'infer',
				'nope',
			),
			fc
				.tuple(mm, fc.constantFrom('x', '×', ' x '), mm)
				.map((parts) => parts.join('')),
			fc.string({ maxLength: 8 }),
		);
		holds(
			assert,
			fc.property(id, (raw) => {
				const found = paperSizeFor(
					raw.toLowerCase(),
					50,
					1000,
				);
				if (!found) return true;
				const again = paperSizeFor(found.id, 50, 1000);
				return (
					again?.id === found.id &&
					again.widthMm >= 50 &&
					again.widthMm <= 1000 &&
					again.heightMm >= 50 &&
					again.heightMm <= 1000
				);
			}),
			1000,
		);
	});

	// also 9d42c025
	test('d5866fdf every page is imposed once, at its visible size, with every reference resolved', async function (assert) {
		const page = fc.record({
			w: fc.integer({ min: 50, max: 600 }),
			h: fc.integer({ min: 50, max: 600 }),
			rotation: fc.constantFrom(0, 90, 180, 270),
			crop: fc.option(
				fc.tuple(
					fc.double({
						min: 0,
						max: 0.4,
						noNaN: true,
					}),
					fc.double({
						min: 0,
						max: 0.4,
						noNaN: true,
					}),
					fc.double({
						min: 0.1,
						max: 0.6,
						noNaN: true,
					}),
					fc.double({
						min: 0.1,
						max: 0.6,
						noNaN: true,
					}),
				),
			),
			ink: fc.boolean(),
		});
		await holdsAsync(
			assert,
			fc.asyncProperty(
				fc.array(page, { minLength: 1, maxLength: 4 }),
				async (specs) => {
					const src = await PDFDocument.create();
					const want: string[] = [];
					for (const {
						w,
						h,
						rotation,
						crop,
						ink,
					} of specs) {
						const p = src.addPage([w, h]);
						if (ink)
							p.drawRectangle({
								x: 1,
								y: 1,
								width: 5,
								height: 5,
								color: rgb(
									1,
									0,
									0,
								),
							});
						p.setRotation(
							degrees(rotation),
						);
						let [cw, ch] = [w, h];
						if (crop) {
							const [x, y, fw, fh] =
								crop;
							[cw, ch] = [
								Math.round(
									w * fw,
								),
								Math.round(
									h * fh,
								),
							];
							p.setCropBox(
								Math.round(
									w * x,
								),
								Math.round(
									h * y,
								),
								cw,
								ch,
							);
						}
						want.push(
							rotation % 180
								? `${ch}x${cw}`
								: `${cw}x${ch}`,
						);
					}
					const out = await PDFDocument.load(
						await imposePdf(
							await src.save(),
							DEFAULT_IMPOSITION_CONFIG,
						),
					);
					const forms = new Map<
						string,
						PDFStream
					>();
					for (const sheet of out.getPages()) {
						const xo = sheet.node
							.Resources()
							?.lookup(
								PDFName.of(
									'XObject',
								),
								PDFDict,
							);
						for (const [
							,
							ref,
						] of xo?.entries() ?? [])
							forms.set(
								String(ref),
								out.context.lookup(
									ref,
								) as PDFStream,
							);
					}
					const got = [...forms.values()].map(
						(form) => {
							const [x0, y0, x1, y1] =
								form.dict
									.lookup(
										PDFName.of(
											'BBox',
										),
										PDFArray,
									)
									.asArray()
									.map(
										(
											n,
										) =>
											(
												n as PDFNumber
											).asNumber(),
									);
							return `${Math.round(x1! - x0!)}x${Math.round(y1! - y0!)}`;
						},
					);
					const resolved = (
						form: PDFStream,
						depth = 0,
					): boolean => {
						const xo = form.dict
							.lookup(
								PDFName.of(
									'Resources',
								),
								PDFDict,
							)
							?.lookup(
								PDFName.of(
									'XObject',
								),
								PDFDict,
							);
						return [
							...(xo?.entries() ??
								[]),
						].every(([, ref]) => {
							const inner =
								ref instanceof
								PDFRef
									? out.context.lookup(
											ref,
										)
									: ref;
							return (
								inner instanceof
									PDFStream &&
								depth < 4 &&
								resolved(
									inner,
									depth +
										1,
								)
							);
						});
					};
					return (
						got.sort().join() ===
							want.sort().join() &&
						[...forms.values()].every(
							(form) =>
								resolved(form),
						)
					);
				},
			),
			40,
		);
	});
});
