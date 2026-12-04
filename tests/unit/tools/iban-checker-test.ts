import { module, test } from 'qunit';
import {
	bicReport,
	byBic,
	electronic,
	expectedCheck,
	ibanReport,
	kindOf,
	mod97,
	partsOf,
	search,
	type Bank,
} from 'delphitools-v2/components/tools/iban-checker/anatomy';

const table: Bank[] = [
	['37040044', 'COBADEFFXXX', 'Commerzbank Köln', 'Köln'],
	['10010010', 'PBNKDEFFXXX', 'Postbank Ndl Deutsche Bank', 'Berlin'],
	['30040000', 'COBADEFFXXX', 'Commerzbank Düsseldorf', 'Düsseldorf'],
	['20040000', 'COBADEHHXXX', 'Commerzbank Hamburg', 'Hamburg'],
];

module('Unit | Tool | iban-checker', function () {
	test('electronic: capitals, no separators', function (assert) {
		assert.strictEqual(
			electronic('de89 3704-0044.0532 0130 00'),
			'DE89370400440532013000',
		);
	});

	test('kindOf: iban, bic, search, empty', function (assert) {
		assert.strictEqual(
			kindOf('DE89 3704 0044 0532 0130 00'),
			'iban',
		);
		assert.strictEqual(kindOf('cobadeffxxx'), 'bic');
		assert.strictEqual(kindOf('COBADEFF'), 'bic');
		assert.strictEqual(
			kindOf('Postbank'),
			'search',
			'eight letters',
		);
		assert.strictEqual(kindOf('37040044'), 'search');
		assert.strictEqual(kindOf('  '), 'empty');
	});

	test('mod97: a valid IBAN leaves 1', function (assert) {
		assert.strictEqual(mod97('DE89370400440532013000'), 1);
		assert.strictEqual(mod97('GB82WEST12345698765432'), 1);
		assert.notStrictEqual(mod97('DE12370400440532013000'), 1);
	});

	test('expectedCheck: the digits a wrong IBAN needs', function (assert) {
		assert.strictEqual(
			expectedCheck('DE00370400440532013000'),
			'89',
		);
		assert.strictEqual(expectedCheck('NL00ABNA0417164300'), '91');
	});

	test('partsOf: bank and branch from the registry, account after', function (assert) {
		const fr = partsOf('FR1420041010050500013M02606').map((p) => [
			p.kind,
			p.text,
		]);
		assert.deepEqual(fr, [
			['country', 'FR'],
			['check', '14'],
			['bank', '20041'],
			['branch', '01005'],
			['account', '0500013M02606'],
		]);
		const it = partsOf('IT60X0542811101000000123456').map(
			(p) => p.kind,
		);
		assert.deepEqual(
			it,
			[
				'country',
				'check',
				'other',
				'bank',
				'branch',
				'account',
			],
			'the CIN letter before the bank is its own part',
		);
	});

	test('partsOf: a half-typed IBAN cuts what is there', function (assert) {
		assert.deepEqual(
			partsOf('DE8937').map((p) => [p.kind, p.text]),
			[
				['country', 'DE'],
				['check', '89'],
				['bank', '37'],
			],
		);
	});

	test('ibanReport: valid German IBAN', function (assert) {
		const r = ibanReport('DE89 3704 0044 0532 0130 00');
		assert.true(r.valid);
		assert.strictEqual(r.print, 'DE89 3704 0044 0532 0130 00');
		assert.strictEqual(r.bank, '37040044');
		assert.strictEqual(r.countryName, 'Germany');
		assert.true(r.sepa);
		assert.deepEqual(r.errors, []);
	});

	test('ibanReport: wrong check digits name the right ones', function (assert) {
		const r = ibanReport('DE12370400440532013000');
		assert.false(r.valid);
		assert.strictEqual(r.expectedCheck, '89');
		assert.deepEqual(r.errors, ['Wrong check digits']);
	});

	test('bicReport: parts, head office, test BIC', function (assert) {
		const r = bicReport('COBADEFF');
		assert.true(r.valid);
		assert.strictEqual(r.branch, 'XXX');
		assert.strictEqual(r.countryName, 'Germany');
		assert.deepEqual(
			r.parts.map((p) => p.text),
			['COBA', 'DE', 'FF'],
		);
		assert.true(bicReport('COBADEF0XXX').test);
	});

	test('byBic: head office BIC finds every bank code under it', function (assert) {
		assert.deepEqual(
			byBic(table, 'COBADEFFXXX').map(([code]) => code),
			['37040044', '30040000'],
		);
		assert.deepEqual(
			byBic(table, 'COBADEFF').map(([code]) => code),
			['37040044', '30040000'],
		);
	});

	test('search: every word must match, any column', function (assert) {
		assert.deepEqual(
			search(table, 'commerzbank hamburg').map(
				([code]) => code,
			),
			['20040000'],
		);
		assert.deepEqual(
			search(table, '1001').map(([code]) => code),
			['10010010'],
		);
		assert.deepEqual(search(table, ''), []);
	});
});
