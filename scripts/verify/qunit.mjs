// usage: qunit.mjs <filter> [limitSeconds]
import puppeteer from 'puppeteer-core';
import { BASE, CHROME } from './harness.mjs';
const filter = process.argv[2] ?? '';
const limit = +(process.argv[3] ?? 200) * 1000;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 0 });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 300)));
await page.evaluateOnNewDocument(() => {
	window.__q = { done: null, fails: [], slow: [], current: null, n: 0 };
	const hook = () => {
		if (!window.QUnit) return setTimeout(hook, 5);
		window.QUnit.on('testStart', (t) => { window.__q.current = t.fullName.join(' > '); });
		window.QUnit.on('testEnd', (t) => {
			window.__q.n++;
			if (t.runtime > 1000) window.__q.slow.push([Math.round(t.runtime), t.fullName.join(' > ')]);
			if (t.status === 'failed') window.__q.fails.push({ name: t.fullName.join(' > '), errors: t.errors.map((e) => String(e.message).slice(0, 600)) });
		});
		window.QUnit.on('runEnd', (r) => { window.__q.done = r.testCounts; });
	};
	hook();
});
await page.goto(`${BASE}/tests/index.html?hidepassed&filter=${encodeURIComponent(filter)}`, { waitUntil: 'domcontentloaded', timeout: 0 });
const t0 = Date.now();
let q;
for (;;) {
	q = await page.evaluate(() => window.__q).catch(() => null);
	if (q?.done || Date.now() - t0 > limit) break;
	await new Promise((r) => setTimeout(r, 500));
}
for (const [ms, n] of (q?.slow ?? []).sort((a, b) => b[0] - a[0])) console.log('SLOW', ms, n);
for (const f of q?.fails ?? []) console.log('FAIL', f.name, '\n  ', f.errors.join('\n   '));
console.log(q?.done ? JSON.stringify(q.done) : `NOT FINISHED after ${limit / 1000}s; finished ${q?.n}; running: ${q?.current}`);
await browser.close();
process.exit(q?.done && !q.done.failed ? 0 : 1);
