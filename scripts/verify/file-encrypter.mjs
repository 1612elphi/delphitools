// usage: npm start, then node scripts/verify/file-encrypter.mjs

import { BASE, launch, visit, check, finish, sleep } from './harness.mjs';

const ARMOUR = '-----BEGIN AGE ENCRYPTED FILE-----';
const PLAIN = 'Grüße, age ✓\nline two\n';
const PASS = 'correct horse battery staple';
const TIMEOUT = 30000;

const { browser, page } = await launch();
await page.evaluateOnNewDocument(() => {
	const original = URL.createObjectURL.bind(URL);
	URL.createObjectURL = (blob) => {
		window.__result = blob;
		return original(blob);
	};
	const click = HTMLAnchorElement.prototype.click;
	HTMLAnchorElement.prototype.click = function () {
		window.__saved = this.download;
		if (!this.download) click.call(this);
	};
});

const setArea = (value, selector = '.fe-text') =>
	page.evaluate((v, s) => {
		const el = document.querySelector(s);
		Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v);
		el.dispatchEvent(new Event('input', { bubbles: true }));
	}, value, selector);

const setPass = async (value) => {
	await page.$eval('.fe-pass', (el) => {
		el.focus();
		el.select();
	});
	await page.keyboard.type(value);
};

const mode = () =>
	page.$eval('.fe-mode [aria-checked="true"]', (el) => el.textContent.trim());

const settle = () =>
	page.waitForFunction(
		() =>
			!document.querySelector('.media-job-progress') &&
			(document.querySelector('.fe-result, .fe-output, .fe-error') ?? false),
		{ timeout: TIMEOUT },
	);

const run = async () => {
	const start = Date.now();
	await page.click('.fe-run');
	const shown = await page
		.waitForSelector('.media-job-progress', { timeout: 400 })
		.then(() => Date.now() - start)
		.catch(() => null);
	await settle();
	return { shown, total: Date.now() - start };
};

const resultText = () =>
	page.$eval('.fe-result .tt-result-text', (el) => el.textContent);

// the 404 page has no shell, so no visit()
await page.goto(`${BASE}/tools/file-encryptor`, { waitUntil: 'networkidle2' });
await page.waitForSelector('.dt-404-page', { timeout: 15000 }).catch(() => {});
check(
	'the old URL is gone',
	!!(await page.$('.dt-404-page')) && !(await page.$('.file-encrypter')),
);

await visit(page, '/tools/file-encrypter');
check(
	'the split fills the sheet',
	await page.evaluate(
		() =>
			document.querySelector('.dt-canon-tool').getBoundingClientRect().height ===
			document.querySelector('.file-encrypter').getBoundingClientRect().height,
	),
);
const editor = await page.evaluate(() => {
	const area = document.querySelector('.fe-text');
	return {
		inMain: document.querySelector('.canon-split-main').contains(area),
		named: area.getAttribute('aria-label'),
		height: area.getBoundingClientRect().height,
	};
});
check('the text is typed in the big pane', editor.inMain && editor.named === 'Text' && editor.height >= 300, JSON.stringify(editor));
check('nothing to run without input', await page.$eval('.fe-run', (el) => el.disabled));
const info = await page.evaluate(() => {
	const box = document.querySelector('.fe-info');
	const main = document.querySelector('.canon-split-main');
	const codes = [...(box?.querySelectorAll('.canon-code-block-code') ?? [])].map((el) => el.textContent);
	return {
		inMain: !!box && main.contains(box),
		last: !!box && [...main.querySelectorAll('.canon-rows')].at(-1) === box,
		texts: box?.querySelectorAll('.fe-info-text').length ?? 0,
		// heading plus one cell per group: the only hairlines
		cells: box ? [...box.children].map((el) => el.className.split(' ')[0]) : [],
		copies: box?.querySelectorAll('.canon-code-block-copy').length ?? 0,
		codes,
	};
});
check(
	'the info box sits at the bottom of the main pane',
	info.inMain && info.last && info.texts === 4,
	JSON.stringify(info),
);
check(
	'the info box is four groups, one copy button per command block',
	info.cells.join() === 'canon-heading,fe-info-group,fe-info-group,fe-info-group,fe-info-group' && info.codes.length === 3 && info.copies === 3,
	JSON.stringify(info),
);
check(
	'the info box has the decrypt and install commands as code',
	['age -d -o out file.age', 'age -d -i key.txt -o out file.age', 'brew install age', 'cargo install rage', 'rage -d -i key.txt -o out file.age'].every((c) => info.codes.some((code) => code.split('\n').includes(c))),
	JSON.stringify(info.codes),
);

// text round trip, armoured
await page.click('.fe-text');
await page.keyboard.type(PLAIN);
await setPass(PASS);
check('plain text encrypts', (await mode()) === 'Encrypt');
check('typed passphrase is hidden', (await page.$eval('.fe-pass', (el) => el.type)) === 'password');
check('strength reads band and bits', /· \d+ bits$/.test(await page.$eval('.fe-strength', (el) => el.textContent.replace(/\s+/g, ' ').trim())));
const armourInfo = await page.$eval('.fe-armour-row .dt-info-open', (el) => el.getAttribute('aria-label')).catch(() => null);
check('the armour switch has a named info button', armourInfo === 'About ASCII armour', armourInfo);
await page.click('.fe-armour-row .dt-info-open');
await sleep(200);
check(
	'which opens its explanation',
	await page.evaluate(() => {
		const open = document.querySelector('.fe-armour-info:popover-open');
		return open?.querySelector('[role="dialog"]').getAttribute('aria-label') === 'ASCII armour' && !!open.querySelector('.dt-info-text').textContent.trim();
	}),
);
await page.keyboard.press('Escape');
await sleep(100);
check('Escape closes it', !(await page.$('.fe-armour-info:popover-open')));
let t = await run();
const armoured = await resultText();
check('armoured output starts with the age armour line', armoured.startsWith(ARMOUR), armoured.slice(0, 40));
check('progress shows within 400 ms', t.shown !== null && t.shown < 400, `${t.shown} ms`);
console.log(`       text encrypt ${t.total} ms`);

await setArea(armoured);
await sleep(50);
check('armoured text switches to decrypt', (await mode()) === 'Decrypt');
check('Generate is encrypt only', !(await page.$('.fe-generate')));
t = await run();
check('text round-trips', (await resultText()) === PLAIN);
console.log(`       text decrypt ${t.total} ms`);

await setPass('wrong');
await run();
const error = await page.$eval('.fe-error', (el) => ({ role: el.getAttribute('role'), text: el.textContent.trim() })).catch(() => null);
check('wrong passphrase shows the error', error?.role === 'alert' && !!error.text, JSON.stringify(error));
check('no output after a failure', !(await page.$('.fe-result')));

// manual switch survives typing that does not change the detection
await setArea('plain');
await page.click('.fe-mode [role="radio"]:nth-child(2)');
await page.click('.fe-text');
await page.keyboard.type('x');
check('manual mode holds while typing', (await mode()) === 'Decrypt');
await setArea('');

// file round trip: drop, encrypt, then the .age back in by paste
await page.evaluate(() => {
	const data = new Uint8Array(300_000);
	for (let i = 0; i < data.length; i += 65536) crypto.getRandomValues(data.subarray(i, i + 65536));
	window.__source = data;
	const transfer = new DataTransfer();
	transfer.items.add(new File([data], 'data.bin'));
	document.querySelector('.file-encrypter').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
});
await page.waitForSelector('.fe-file');
check('a dropped file loads', (await page.$eval('.fe-file', (el) => el.textContent)).includes('data.bin'));
check('a plain file encrypts', (await mode()) === 'Encrypt');
check('no armour switch for files', !(await page.$('.fe-armour')));
await setPass(PASS);
t = await run();
await page.click('.fe-save');
const encrypted = await page.evaluate(async () => ({
	name: window.__saved,
	head: await window.__result.slice(0, 22).text(),
}));
check('encrypted file is <name>.age in the binary format', encrypted.name === 'data.bin.age' && encrypted.head === 'age-encryption.org/v1\n', JSON.stringify(encrypted));
console.log(`       300 KB file encrypt ${t.total} ms`);

await page.evaluate(() => {
	const transfer = new DataTransfer();
	transfer.items.add(new File([window.__result], 'data.bin.age'));
	document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
});
await page.waitForFunction(() => document.querySelector('.fe-file')?.textContent.includes('data.bin.age'));
check('a pasted .age file switches to decrypt', (await mode()) === 'Decrypt');
t = await run();
await page.click('.fe-save');
const decrypted = await page.evaluate(async () => {
	const out = new Uint8Array(await window.__result.arrayBuffer());
	const same = out.length === window.__source.length && out.every((b, i) => b === window.__source[i]);
	return { name: window.__saved, same };
});
check('file round-trips with the original name', decrypted.name === 'data.bin' && decrypted.same, JSON.stringify(decrypted));
console.log(`       300 KB file decrypt ${t.total} ms`);

// large file: progress, a responsive page, cancel
await page.click('.fe-file .canon-button');
await page.evaluate(() => {
	const transfer = new DataTransfer();
	transfer.items.add(new File([new Uint8Array(200 * 2 ** 20)], 'big.bin'));
	document.querySelector('.file-encrypter').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
});
await page.waitForSelector('.fe-file');
await page.evaluate(() => {
	window.__gap = 0;
	let last = performance.now();
	const tick = (now) => {
		window.__gap = Math.max(window.__gap, now - last);
		last = now;
		if (!window.__stop) requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
});
const bigStart = Date.now();
await page.click('.fe-run');
await page.waitForFunction(() => /\d+%/.test(document.querySelector('.media-job-percent')?.textContent ?? ''), { timeout: TIMEOUT });
check('a large file reports a percentage', true);
await page.click('.media-job-cancel');
await sleep(50);
const gap = await page.evaluate(() => ((window.__stop = true), window.__gap));
check('cancel stops the job', !(await page.$('.media-job-progress')) && !(await page.$('.fe-output')));
check('the page stays responsive while encrypting', gap < 200, `longest frame gap ${Math.round(gap)} ms`);
await page.click('.fe-run');
await page.waitForSelector('.fe-output', { timeout: 120000 });
console.log(`       200 MB file encrypt ${Date.now() - bigStart} ms (incl. cancelled run)`);

// generate
await page.click('.fe-file .canon-button');
await page.click('.fe-mode [role="radio"]:nth-child(1)');
await page.click('.fe-generate');
const generated = await page.$eval('.fe-pass', (el) => ({ type: el.type, length: el.value.length }));
check('Generate fills and shows a passphrase', generated.type === 'text' && generated.length === 16, JSON.stringify(generated));

// key mode
const method = () =>
	page.$eval('.fe-method [aria-checked="true"]', (el) => el.textContent.trim());
const dropFile = (name) =>
	page.evaluate((n) => {
		const transfer = new DataTransfer();
		transfer.items.add(new File([window.__result], n));
		document.querySelector('.file-encrypter').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
	}, name);
const fieldValue = (selector) => page.$eval(selector, (el) => el.value);

await page.click('.fe-method [role="radio"]:nth-child(2)');
check('Key hides the passphrase', !(await page.$('.fe-pass')) && (await method()) === 'Key');
await page.click('.fe-text');
await page.keyboard.type(PLAIN);
check('nothing to run without a recipient', await page.$eval('.fe-run', (el) => el.disabled));
await page.click('.fe-recipients');
await page.keyboard.type('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI user@host');
const invalid = await page.$eval('.fe-invalid', (el) => el.textContent.trim()).catch(() => null);
check('an ssh key is flagged by line', invalid === 'Invalid line 1', invalid);
check('an invalid recipient blocks the run', await page.$eval('.fe-run', (el) => el.disabled));
await setArea('', '.fe-recipients');

let start = Date.now();
await page.click('.fe-new-key');
await page.waitForFunction(() => /^age1[a-z0-9]{58}$/.test(document.querySelector('.fe-recipients').value));
check('New key fills a recipient within 400 ms', Date.now() - start < 400, `${Date.now() - start} ms`);
await page.click('.fe-save-key');
const keyFile = await page.evaluate(async () => {
	const text = await window.__result.text();
	window.__key = window.__result;
	return { name: window.__saved, text };
});
check(
	'the new key downloads as an age-keygen file',
	keyFile.name === 'key.txt' && /^# created: .+\n# public key: age1\S+\nAGE-SECRET-KEY-1[A-Z0-9]+\n$/.test(keyFile.text),
	JSON.stringify(keyFile),
);

t = await run();
const keyArmoured = await resultText();
check('key encryption armours the text', keyArmoured.startsWith(ARMOUR));
console.log(`       key encrypt ${t.total} ms`);

await setArea(armoured);
await sleep(50);
check('a passphrase file switches to Passphrase', (await mode()) === 'Decrypt' && (await method()) === 'Passphrase');
await setArea(keyArmoured);
await sleep(50);
check('a key file switches to Key', (await mode()) === 'Decrypt' && (await method()) === 'Key');

const masked = () => page.$eval('.fe-identities', (el) => getComputedStyle(el).webkitTextSecurity === 'disc');
check('secret keys are masked by default', await masked());
await page.click('.fe-reveal-keys');
check('Show reveals the secret keys', !(await masked()) && (await page.$eval('.fe-reveal-keys', (el) => el.textContent.trim())) === 'Hide');
await page.click('.fe-reveal-keys');
check('Hide masks them again', await masked());
await setArea('', '.fe-identities');
check('nothing to run without a secret key', await page.$eval('.fe-run', (el) => el.disabled));
await page.evaluate(() => (window.__result = window.__key));
await dropFile('key.txt');
await page.waitForFunction(() => document.querySelector('.fe-identities').value.includes('AGE-SECRET-KEY-1'));
check('a dropped key file fills the secret keys, not the input', !(await page.$('.fe-file')) && (await fieldValue('.fe-identities')) === keyFile.text);
t = await run();
check('text round-trips with a key', (await resultText()) === PLAIN);
console.log(`       key decrypt ${t.total} ms`);

// binary file with a key
await page.evaluate(() => {
	const data = new Uint8Array(100_000);
	crypto.getRandomValues(data.subarray(0, 65536));
	window.__source = data;
	window.__result = new Blob([data]);
});
await dropFile('data.bin');
await page.waitForSelector('.fe-file');
check('a plain file encrypts with the key', (await mode()) === 'Encrypt' && (await method()) === 'Key');
await run();
await page.click('.fe-save');
await page.click('.fe-file .canon-button');
await dropFile('data.bin.age');
await page.waitForFunction(() => document.querySelector('.fe-file')?.textContent.includes('data.bin.age'));
check('a key-encrypted file switches to decrypt with Key', (await mode()) === 'Decrypt' && (await method()) === 'Key');
await run();
await page.click('.fe-save');
const keyDecrypted = await page.evaluate(async () => {
	const out = new Uint8Array(await window.__result.arrayBuffer());
	return out.length === window.__source.length && out.every((b, i) => b === window.__source[i]);
});
check('file round-trips with a key', keyDecrypted);

// another key cannot open it
await page.click('.fe-mode [role="radio"]:nth-child(1)');
await page.click('.fe-new-key');
await page.waitForFunction(() => document.querySelector('.fe-recipients')?.value.split('\n').length === 2);
await page.click('.fe-mode [role="radio"]:nth-child(2)');
check('New key carries over to decrypt', (await fieldValue('.fe-identities')) !== keyFile.text && (await fieldValue('.fe-identities')).includes('AGE-SECRET-KEY-1'));
check('New key keeps the secret keys masked', await masked());
await run();
const keyError = await page.$eval('.fe-error', (el) => el.getAttribute('role')).catch(() => null);
check('the wrong key shows the error', keyError === 'alert' && !(await page.$('.fe-output')));

await finish(browser);
