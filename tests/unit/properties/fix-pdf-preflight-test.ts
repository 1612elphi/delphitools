import { module, test } from 'qunit';
import fc from 'fast-check';
import { PDFDocument } from 'pdf-lib';
import {
	analyseWithPdfLib,
	runPreflight,
} from 'delphitools-v2/lib/pdf-preflight';
import {
	insetOf,
	rectInsets,
} from 'delphitools-v2/components/tools/pdf-preflight/report';
import { holds } from '../../helpers/property';

// matches holds() seed
const SEED = 0x64656c70;

// 16x16 png
const PNG =
	'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGP8z0AaYBzVMKph+GoAAMjXAiFqhH3bAAAAAElFTkSuQmCC';

const side = fc.integer({ min: 100, max: 2000 });

module('Property | fix pdf-preflight', function () {
	// e07d2576
	test('encryption is an error, versions under 1.4 warn, each page reports its orientation', async function (assert) {
		await fc.assert(
			fc.asyncProperty(
				fc.array(fc.tuple(side, side), {
					minLength: 1,
					maxLength: 4,
				}),
				fc.constantFrom(
					'1.0',
					'1.1',
					'1.2',
					'1.3',
					'1.4',
					'1.5',
					'1.6',
					'1.7',
					'2.0',
				),
				fc.boolean(),
				async (sizes, version, encrypted) => {
					const doc = await PDFDocument.create();
					for (const size of sizes)
						doc.addPage(size);
					if (encrypted)
						doc.context.trailerInfo.Encrypt =
							doc.context.obj({});
					const bytes = await doc.save({
						useObjectStreams: false,
					});
					bytes.set(
						[...version].map((c) =>
							c.charCodeAt(0),
						),
						5,
					);
					const report = await analyseWithPdfLib(
						bytes.slice().buffer,
						'x.pdf',
						bytes.length,
					);
					const count = (
						severity: string,
						message: string,
						page?: number,
					) =>
						report.issues.filter(
							(i) =>
								i.severity ===
									severity &&
								i.message ===
									message &&
								i.page === page,
						).length;
					const landscape = sizes.map(
						([w, h]) => w > h,
					);
					return (
						report.encrypted ===
							encrypted &&
						count(
							'error',
							'PDF is encrypted or has security restrictions',
						) === (encrypted ? 1 : 0) &&
						count(
							'warning',
							`PDF version ${version} is below 1.4`,
						) ===
							(Number(version) < 1.4
								? 1
								: 0) &&
						landscape.every(
							(wide, i) =>
								count(
									'info',
									'Landscape orientation',
									i + 1,
								) ===
									(wide
										? 1
										: 0) &&
								count(
									'info',
									'Portrait orientation',
									i + 1,
								) ===
									(wide
										? 0
										: 1),
						) &&
						count(
							'warning',
							'Mixed page orientations detected',
						) ===
							(new Set(landscape)
								.size > 1
								? 1
								: 0)
					);
				},
			),
			{ seed: SEED, numRuns: 60 },
		);
		assert.ok(true);
	});

	// d496f193
	test('an image drawn n times on a page raises one resolution finding', async function (assert) {
		await fc.assert(
			fc.asyncProperty(
				fc.array(
					fc.tuple(
						fc.integer({
							min: 0,
							max: 500,
						}),
						fc.integer({
							min: 0,
							max: 700,
						}),
					),
					{ minLength: 1, maxLength: 4 },
				),
				async (spots) => {
					const doc = await PDFDocument.create();
					const png = await doc.embedPng(
						Uint8Array.from(
							atob(PNG),
							(c) => c.charCodeAt(0),
						),
					);
					const page = doc.addPage([600, 800]);
					for (const [x, y] of spots)
						page.drawImage(png, {
							x,
							y,
							width: 50,
							height: 60,
						});
					const bytes = await doc.save();
					const { report, pdfDoc } =
						await runPreflight(
							bytes.slice().buffer,
							'a.pdf',
							bytes.length,
						);
					void pdfDoc?.destroy();
					const found = report.issues.filter(
						(i) =>
							/resolution image/.test(
								i.message,
							),
					);
					return (
						found.length === 1 &&
						found[0]!.severity ===
							'error' &&
						found[0]!.page === 1 &&
						found[0]!.rects?.length ===
							spots.length
					);
				},
			),
			{ seed: SEED, numRuns: 20 },
		);
		assert.ok(true);
	});

	// d2472051
	test('insets reproduce the rect, whichever corners are given', function (assert) {
		const page = fc.double({ min: 50, max: 5000, noNaN: true });
		const share = fc.double({ min: 0, max: 1, noNaN: true });
		holds(
			assert,
			fc.property(
				page,
				page,
				fc.tuple(share, share, share, share),
				(width, height, [a, b, c, d]) => {
					const x = Math.min(a, c) * width;
					const y = Math.min(b, d) * height;
					const w = Math.abs(a - c) * width;
					const h = Math.abs(b - d) * height;
					const [inset] = rectInsets(
						[{ x, y, width: w, height: h }],
						{ width, height },
					);
					const [top, right, bottom, left] =
						inset!
							.replace('inset: ', '')
							.split(' ')
							.map(
								(p) =>
									parseFloat(
										p,
									) / 100,
							);
					const near = (
						got: number,
						want: number,
					) =>
						got >= 0 &&
						got <= 1 &&
						Math.abs(got - want) <=
							0.5e-5 + 1e-9;
					return (
						near(left!, x / width) &&
						near(top!, y / height) &&
						near(
							right!,
							1 - (x + w) / width,
						) &&
						near(
							bottom!,
							1 - (y + h) / height,
						) &&
						inset ===
							insetOf(
								[
									x + w,
									y + h,
									x,
									y,
								],
								width,
								height,
							) &&
						inset ===
							insetOf(
								[
									x,
									y + h,
									x + w,
									y,
								],
								width,
								height,
							)
					);
				},
			),
		);
	});
});
