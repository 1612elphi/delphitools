import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	BARCODE_TYPES,
	mod10CheckDigit,
} from 'delphitools-v2/components/tools/code-genny/barcode';
import {
	fullNumber,
	sheetOf,
} from 'delphitools-v2/components/tools/code-genny/sheet';

const look = { padding: 2, ink: '#000000', paper: '#ffffff', numbers: true };

module('Property | fix code-genny', function () {
	test('d1afc4e5 a matrix draws every stored row, rowmult tall', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(
					'pdf417',
					'datamatrix',
					'azteccode',
					'microqr',
				),
				fc.integer({ min: 1, max: 12 }),
				fc.integer({ min: 1, max: 12 }),
				fc.integer({ min: 1, max: 5 }),
				fc.infiniteStream(
					fc.integer({ min: 0, max: 1 }),
				),
				(type, pixx, rows, rowmult, bits) => {
					const pixs = [
						...bits.take(pixx * rows),
					];
					const sheet = sheetOf(
						type,
						{
							pixs,
							pixx,
							pixy: rows * rowmult,
						},
						look,
					);
					return (
						sheet.rowHeight === rowmult &&
						sheet.modules.length === rows &&
						sheet.modules.every(
							(row, y) =>
								row.length ===
									pixx &&
								row.every(
									(
										on,
										x,
									) =>
										on ===
										(pixs[
											y *
												pixx +
												x
										] ===
											1),
								),
						)
					);
				},
			),
		);
	});

	test('68c3d57e validate takes the right check digit only and names it', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom('ean13', 'upca'),
				fc.array(fc.integer({ min: 0, max: 9 }), {
					minLength: 12,
					maxLength: 12,
				}),
				fc.integer({ min: 0, max: 9 }),
				(type, twelve, last) => {
					const ean = type === 'ean13';
					const body = twelve
						.join('')
						.slice(ean ? 0 : 1);
					const check = mod10CheckDigit(
						body,
						ean ? 1 : 3,
						ean ? 3 : 1,
					);
					const full = fullNumber(type, body);
					// gs1 check-digit weights
					const sum = [...full]
						.reverse()
						.reduce(
							(total, d, i) =>
								total +
								Number(d) *
									(i % 2
										? 3
										: 1),
							0,
						);
					const validate =
						BARCODE_TYPES[type].validate!;
					const answer = validate(body + last);
					return (
						full === body + check &&
						sum % 10 === 0 &&
						validate(body) === null &&
						(last === check
							? answer === null
							: !!answer?.includes(
									`should be ${check} `,
								))
					);
				},
			),
		);
	});
});
