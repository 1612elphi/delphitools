import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import {
	SAMPLES,
	classifyAndDecode,
	isReadable,
} from 'delphitools-v2/components/tools/decoder/engine';

const byteCodes = new Set(['binary', 'hex', 'base64', 'base32']);
const bytes = fc.uint8Array({ minLength: 1, maxLength: 40 });
const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(data: Uint8Array): string {
	let bits = '';
	for (const b of data) bits += b.toString(2).padStart(8, '0');
	let out = '';
	for (let i = 0; i < bits.length; i += 5)
		out +=
			base32Alphabet[
				parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)
			];
	return out;
}

const encodedBytes = fc.oneof(
	bytes.map((data) => btoa(String.fromCharCode(...data))),
	bytes.map((data) =>
		[...data].map((b) => b.toString(16).padStart(2, '0')).join(''),
	),
	bytes.map((data) =>
		[...data].map((b) => b.toString(2).padStart(8, '0')).join(' '),
	),
	bytes.map(base32),
	// also valid base64/base32
	fc.string({
		unit: fc.constantFrom(
			...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij234567',
		),
		minLength: 4,
		maxLength: 64,
	}),
	fc.constantFrom(...SAMPLES.map((sample) => sample.text)),
);

module('Property | fix decoder', function () {
	test('de74fd2a byte decodings are candidates only when readable', function (assert) {
		holds(
			assert,
			fc.property(encodedBytes, (text) =>
				classifyAndDecode(text).every(
					(candidate) =>
						!byteCodes.has(
							candidate.cipherId,
						) ||
						isReadable(candidate.output),
				),
			),
		);
	});
});
