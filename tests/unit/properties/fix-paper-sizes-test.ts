import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	mediaBox,
	pageQuery,
} from 'delphitools-v2/components/tools/paper-sizes/paper';

const token = fc.oneof(
	fc
		.double({ min: -20000, max: 20000, noNaN: true })
		.map((n) => n.toFixed(2)),
	fc.string({
		unit: fc.constantFrom('-', '.', '0', '1', '7', ' ', 'x'),
		minLength: 1,
		maxLength: 5,
	}),
);
const source = fc.oneof(
	fc.string(),
	fc
		.tuple(
			fc.string(),
			fc.array(token, { maxLength: 5 }),
			fc.string(),
		)
		.map(
			([before, tokens, after]) =>
				`${before}/MediaBox [${tokens.join(' ')}]${after}`,
		),
);

module('Property | fix paper-sizes', function () {
	// b1ac1867
	test('a corrupted PDF gives no page size or a finite one', function (assert) {
		holds(
			assert,
			fc.property(source, (source) => {
				const box = mediaBox(source);
				return (
					box === undefined ||
					(box.length === 2 &&
						box.every(
							(side) =>
								Number.isFinite(
									side,
								) && side >= 0,
						) &&
						/^\d+x\d+mm$/.test(
							pageQuery(box),
						))
				);
			}),
			3000,
		);
	});

	test('a well-formed MediaBox reads as its width and height', function (assert) {
		const n = fc
			.integer({ min: -2000000, max: 2000000 })
			.map((n) => n / 100);
		holds(
			assert,
			fc.property(n, n, n, n, (x0, y0, x1, y1) => {
				assert.deepEqual(
					mediaBox(
						`<< /Type /Page /MediaBox [${x0} ${y0} ${x1} ${y1}] >>`,
					),
					[Math.abs(x1 - x0), Math.abs(y1 - y0)],
				);
			}),
		);
	});
});
