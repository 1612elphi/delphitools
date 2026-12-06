// proves wiring; the unit suite covers the parser
// usage: npm start, then node scripts/verify/cert-decoder.mjs

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { BASE, launch, visit, check, finish, sleep } from './harness.mjs';

const fixtures = readFileSync(new URL('../../tests/unit/tools/cert-decoder-fixtures.ts', import.meta.url), 'utf8');
const pem = (name) => new RegExp(`export const ${name} = \`([^\`]+)\``).exec(fixtures)[1];
const LEAF = pem('LEAF');
const ROOT = pem('ROOT');
const REQUEST = pem('REQUEST');
const CHAIN = `${LEAF}\n${ROOT}\n`;
const LEAF_SHA1 = '6E:A6:ED:30:A9:59:8E:3D:97:AB:40:EF:72:9F:F3:B5:ED:47:6B:5C';
const LEAF_SHA256 = '9D:06:CF:34:BE:F9:FE:9F:85:0D:CD:92:C3:D5:4D:AA:75:1E:4A:9C:5F:47:8D:B4:E2:B1:FC:32:46:44:B3:18';
const daysLeft = (iso) => String(Math.floor((Date.parse(iso) - Date.now()) / 86_400_000));

const { browser, page } = await launch();
await page.browserContext().overridePermissions(BASE, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);

const setText = async (value) => {
	await page.evaluate((v) => {
		const el = document.querySelector('.media-marked-source');
		Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v);
		el.dispatchEvent(new Event('input', { bubbles: true }));
	}, value);
	await sleep(150);
};

const snapshot = () =>
	page.evaluate(() => {
		const text = (el) => el?.textContent.replace(/\s+/g, ' ').trim();
		const main = document.querySelector('.cert-decoder .canon-split-main');
		return {
			headings: [...main.querySelectorAll('.canon-heading')].map(text),
			lines: [...main.querySelectorAll('.canon-value-line')].map((el) => [
				text(el.querySelector('.canon-value-line-label')),
				text(el.querySelector('.canon-value-line-value')),
			]),
			tiles: [...main.querySelectorAll('.canon-tiles-tile')]
				.filter((el) => el.querySelector('.canon-tiles-value'))
				.map((el) => [text(el.querySelector('.canon-tiles-label')), text(el.querySelector('.canon-tiles-value'))]),
			statuses: [...main.querySelectorAll('.canon-status')].map(text),
			empty: text(main.querySelector('.canon-empty-row')),
			headStatus: text(document.querySelector('.cert-picture-head .canon-status')),
			figure: text(document.querySelector('.cert-picture-figure .canon-figure-said')),
			word: text(document.querySelector('.cert-picture-word')),
			chain: [...document.querySelectorAll('.cert-chain > li')].map((el) => [el.className.replace(/\s+/g, ' ').trim(), text(el)]),
			marks: [...document.querySelectorAll('.media-marked-marks > span')].map((el) => el.className),
		};
	});
const value = (s, label, nth = 0) => s.lines.filter(([l]) => l === label)[nth]?.[1];

await visit(page, '/tools/cert-decoder');
check(
	'the split fills the sheet',
	await page.evaluate(
		() =>
			document.querySelector('.dt-canon-tool').getBoundingClientRect().height ===
			document.querySelector('.cert-decoder').getBoundingClientRect().height,
	),
);
let s = await snapshot();
check('empty: one empty row, nothing decoded', s.empty === 'Paste a certificate' && s.headings.length === 0, s.empty);
const editor = await page.evaluate(() => {
	const area = document.querySelector('.media-marked-source');
	return {
		inPicture: document.querySelector('.canon-split-sidebar').contains(area),
		named: area.getAttribute('aria-label'),
		dashed: getComputedStyle(area).borderTopStyle,
		share: area.getBoundingClientRect().width / document.querySelector('.cert-decoder').getBoundingClientRect().width,
	};
});
check(
	'the PEM is typed in the picture pane, the dashed box when empty',
	editor.inPicture && editor.named === 'Certificate' && editor.dashed === 'dashed' && editor.share > 0.4,
	JSON.stringify(editor),
);

await page.click('.media-marked-source');
await setText(CHAIN);
await sleep(200);
s = await snapshot();
check('two certificates, leaf then root', s.headings.filter((h) => h.includes('·')).join(' | ') === 'Leaf · delphi.tools | Root · Delphi Test Root', s.headings.join(' | '));
check('the leaf subject', value(s, 'Subject') === 'C=GB, ST=England, O=Delphi, CN=delphi.tools', value(s, 'Subject'));
check('the leaf issuer', value(s, 'Issuer') === 'C=GB, O=Delphi Test, CN=Delphi Test Root');
check(
	'every alternative name',
	['DNS delphi.tools', 'DNS *.delphi.tools', 'IP 192.0.2.7', 'IP 2001:db8::1', 'Email ruby@delphi.tools', 'URI https://delphi.tools/'].every((n) =>
		s.lines.some(([l, v]) => `${l} ${v}` === n),
	),
	s.lines.filter(([l]) => ['DNS', 'IP', 'Email', 'URI'].includes(l)).map((x) => x.join(' ')).join(', '),
);
check('key and signature', value(s, 'Public key') === 'EC P-256' && value(s, 'Signature') === 'sha256WithRSAEncryption' && value(s, 'Public key', 1) === 'RSA 2048 bits');
check('extensions read', value(s, 'Extended key usage') === 'serverAuth, clientAuth' && value(s, 'Key usage · critical') === 'digitalSignature, keyEncipherment' && value(s, 'Authority info access')?.startsWith('OCSP: http://ocsp.delphi.tools'), value(s, 'Key usage · critical'));
const leafDays = daysLeft('2036-01-01T12:00:00Z');
check(
	'expiry: valid, the days left live from now',
	s.tiles[0]?.join() === 'Status,Valid' && s.tiles[1]?.join() === `Expires in,${leafDays} d` && s.figure?.replace(/\s/g, '') === `${leafDays}d` && s.word === 'Valid',
	`${s.tiles.map((t) => t.join(':')).join(' ')} | ${s.figure} ${s.word}`,
);
check('fingerprints via WebCrypto', value(s, 'SHA-1') === LEAF_SHA1 && value(s, 'SHA-256') === LEAF_SHA256, `${value(s, 'SHA-1')} ${value(s, 'SHA-256')}`);
check('the chain matches: the leaf issuer is the root subject', s.statuses.join() === 'Issuer matches', s.statuses.join());
check(
	'the picture draws the chain and the link',
	s.chain.length === 3 && s.chain[1][0] === 'cert-link' && s.chain[1][1] === 'Issuer matches' && s.chain[0][1].startsWith('delphi.tools Leaf'),
	JSON.stringify(s.chain),
);
check(
	'the marks follow the blocks',
	s.marks.join() === 'cert-mark--frame,cert-mark--body,cert-mark--frame,,cert-mark--frame,cert-mark--alt,cert-mark--frame,',
	s.marks.join(),
);
check('the editor keeps focus', await page.evaluate(() => document.activeElement?.classList.contains('media-marked-source')));

await page.$$eval('.cert-decoder .canon-split-main .canon-value-line', (els) =>
	els.find((el) => el.querySelector('.canon-value-line-label').textContent.trim() === 'SHA-256').click(),
);
await sleep(200);
check('a value copies', (await page.evaluate(() => navigator.clipboard.readText())) === LEAF_SHA256);
check('the copy confirms with the toast', await page.evaluate(() => !!document.querySelector('.canon-toast')?.textContent.trim()));

await setText(`${ROOT}\n${LEAF}\n`);
await sleep(200);
s = await snapshot();
check('out of order: the issuer differs', s.statuses.join() === 'Issuer differs' && s.chain[1][0].includes('cert-link--broken'), s.statuses.join());

await setText('this is not a certificate at all');
s = await snapshot();
check(
	'garbage: the error state, no sections',
	s.statuses.join() === 'No certificate found' && s.headStatus === 'No certificate found' && s.headings.length === 0 && s.marks.join() === 'cert-mark--failed',
	`${s.statuses.join()} | ${s.headStatus}`,
);
await setText('-----BEGIN CERTIFICATE-----\nMIIBAAAA\n-----END CERTIFICATE-----');
check('a broken block names its fault', (await snapshot()).statuses.join() === 'Truncated DER');

await setText(REQUEST);
await sleep(200);
s = await snapshot();
check(
	'a CSR: subject, key, requested names, no validity',
	s.headings[0] === 'Request · request.delphi.tools' &&
		value(s, 'Public key') === 'Ed25519' &&
		s.lines.filter(([l]) => l === 'DNS').map(([, v]) => v).join() === 'request.delphi.tools,www.request.delphi.tools' &&
		s.tiles.length === 0 &&
		!value(s, 'Not after'),
	s.headings.join(' | '),
);

// a DER file dropped on the tool turns into PEM in the editor
const der = Buffer.from(LEAF.split('\n').slice(1, -1).join(''), 'base64').toString('base64');
await page.evaluate((b64) => {
	const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
	const data = new DataTransfer();
	data.items.add(new File([bytes], 'leaf.der'));
	const target = document.querySelector('.cert-picture');
	target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }));
	target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
}, der);
await sleep(300);
s = await snapshot();
check(
	'a dropped .der becomes PEM in the editor',
	(await page.$eval('.media-marked-source', (el) => el.value.startsWith('-----BEGIN CERTIFICATE-----'))) && s.headings[0] === 'Leaf · delphi.tools',
	s.headings.join(' | '),
);

await page.$$eval('.cert-picture-tools .canon-button', (els) => els.find((el) => el.getAttribute('aria-label') === 'Clear').click());
await sleep(100);
s = await snapshot();
check('Clear resets the tool', (await page.$eval('.media-marked-source', (el) => el.value)) === '' && s.empty === 'Paste a certificate');

await page.evaluate((t) => navigator.clipboard.writeText(t), CHAIN);
await page.$$eval('.cert-picture-tools .canon-button', (els) => els.find((el) => el.getAttribute('aria-label') === 'Paste').click());
await sleep(300);
check('Paste reads the clipboard', (await snapshot()).headings.filter((h) => h.includes('·')).length === 2);

await page.setViewport({ width: 390, height: 844 });
await visit(page, `/tools/cert-decoder?certPem=${encodeURIComponent(CHAIN)}`);
await sleep(200);
check(
	'launch flag decodes, no horizontal scroll on a phone',
	(await snapshot()).headings.length > 2 &&
		(await page.evaluate(
			() =>
				document.documentElement.scrollWidth <= document.documentElement.clientWidth &&
				document.querySelector('.cert-picture-body').scrollWidth <= document.querySelector('.cert-picture-body').clientWidth &&
				document.querySelector('.cert-decoder .canon-split-main').scrollWidth <= document.querySelector('.cert-decoder .canon-split-main').clientWidth,
		)),
);

// expired RSA-2048 and RSA-4096, alone and chained: the editor grows to its text, each 64-char line on one row
const rsa = (bits) =>
	execFileSync('openssl', ['req', '-x509', '-newkey', `rsa:${bits}`, '-nodes', '-keyout', '/dev/null', '-subj', '/CN=expired.delphi.tools', '-not_before', '20190101000000Z', '-not_after', '20200101000000Z'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const RSA2048 = rsa(2048);
const RSA4096 = rsa(4096);
for (const [name, text] of [['RSA-2048', RSA2048], ['RSA-4096', RSA4096], ['RSA chain', `${RSA2048}${RSA4096}`]]) {
	for (const width of [390, 1400, 2200]) {
		await page.setViewport({ width, height: 1000 });
		await visit(page, `/tools/cert-decoder?certPem=${encodeURIComponent(text)}`);
		await sleep(200);
		const fit = await page.evaluate(() => {
			const area = document.querySelector('.media-marked-source');
			const rows = Math.round(area.clientHeight / parseFloat(getComputedStyle(area).lineHeight));
			return { scroll: area.scrollHeight, client: area.clientHeight, marks: document.querySelector('.media-marked-marks').offsetHeight, rows, lines: area.value.split('\n').length };
		});
		check(`${name} at ${width}: the editor fits its text, no wrapped line`, fit.scroll === fit.client && fit.marks === fit.client && fit.rows === fit.lines, JSON.stringify(fit));
	}
}

// every window width: a 64-char PEM line in the editor's font is no wider than the editor
const wraps = [];
await visit(page, `/tools/cert-decoder?certPem=${encodeURIComponent(RSA2048)}`);
for (let width = 360; width <= 2400; width += 10) {
	await page.setViewport({ width, height: 1000 });
	await sleep(50);
	const fit = await page.evaluate(() => {
		const area = document.querySelector('.media-marked-source');
		const probe = document.createElement('span');
		probe.textContent = 'M'.repeat(64);
		document.querySelector('.media-marked-marks').append(probe);
		const line = probe.getBoundingClientRect().width;
		probe.remove();
		return { line, box: area.clientWidth };
	});
	if (fit.line > fit.box) wraps.push(`${width}: ${fit.line} > ${fit.box}`);
}
check('360 to 2400: a 64-char line never wraps', wraps.length === 0, wraps.join(', '));

await finish(browser);
