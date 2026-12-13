// usage: node perf-budget.mjs [dist]

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import puppeteer, { PredefinedNetworkConditions } from 'puppeteer-core';
import { serve } from '../static-server.mjs';
import { CHROME, check, finish } from './harness.mjs';

const PORT = 4311;
const ORIGIN = `http://localhost:${PORT}`;
const PATHS = ['/', '/tools/json-formatter', '/tools/pdf-organiser'];
const MODES = [
	{ name: 'unthrottled' },
	{
		name: '4x cpu + fast 3g',
		cpu: 4,
		network: PredefinedNetworkConditions['Fast 3G'],
	},
];

const flag = (name, fallback) => {
	const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
	return arg ? Number(arg.split('=')[1]) : fallback;
};
const dist = resolve(
	process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist',
);
const BUDGET = flag('budget', 320_000);
const RUNS = flag('runs', 5);

const gzipped = new Map();
function gzipOf(path) {
	if (!gzipped.has(path)) {
		const file = join(dist, path);
		gzipped.set(
			path,
			existsSync(file) && statSync(file).isFile()
				? gzipSync(readFileSync(file))
				: null,
		);
	}
	return gzipped.get(path);
}
const isCode = (path) => /\.(js|css)$/.test(path);

// hosts compress, server doesn't
function compress(server) {
	const [handle] = server.listeners('request');
	server.removeAllListeners('request');
	server.on('request', (req, res) => {
		const writeHead = res.writeHead.bind(res);
		const end = res.end.bind(res);
		let head;
		res.writeHead = (status, headers) => {
			head = { status, headers };
			return res;
		};
		res.end = (body) => {
			const zip =
				/text|javascript|svg/.test(
					head.headers['content-type'],
				) &&
				/gzip/.test(req.headers['accept-encoding'] ?? '');
			const out = zip ? gzipSync(body) : body;
			writeHead(head.status, {
				...head.headers,
				...(zip ? { 'content-encoding': 'gzip' } : {}),
				'content-length': out.length,
			});
			end(out);
		};
		handle(req, res);
	});
}

const median = (values) => {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2
		? sorted[mid]
		: (sorted[mid - 1] + sorted[mid]) / 2;
};

async function measure(browser, path, mode) {
	const context = await browser.createBrowserContext();
	const page = await context.newPage();
	await page.setViewport({ width: 1400, height: 1000 });
	if (mode.cpu) await page.emulateCPUThrottling(mode.cpu);
	if (mode.network) await page.emulateNetworkConditions(mode.network);
	await page.evaluateOnNewDocument(() => {
		window.__lcp = 0;
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries())
				window.__lcp = entry.startTime;
		}).observe({ type: 'largest-contentful-paint', buffered: true });
	});
	let requests = 0;
	let codeBytes = 0;
	const errors = [];
	page.on('requestfinished', (request) => {
		const url = new URL(request.url());
		if (url.origin !== ORIGIN) return;
		requests += 1;
		if (isCode(url.pathname))
			codeBytes += gzipOf(url.pathname)?.length ?? 0;
	});
	page.on('pageerror', (error) => errors.push(error.message));
	await page.goto(ORIGIN + path, {
		waitUntil: 'networkidle0',
		timeout: 240_000,
	});
	await page.waitForFunction(
		() => document.querySelector('#main-content')?.children.length,
		{ timeout: 240_000 },
	);
	await page.waitForNetworkIdle({ idleTime: 500, timeout: 240_000 });
	const paint = await page.evaluate(() => ({
		fcp:
			performance.getEntriesByName('first-contentful-paint')[0]
				?.startTime ?? NaN,
		lcp: window.__lcp,
	}));
	const { ScriptDuration } = await page.metrics();
	await context.close();
	return {
		requests,
		codeBytes,
		...paint,
		script: ScriptDuration * 1000,
		errors,
	};
}

function entryClosure() {
	const html = readFileSync(join(dist, 'index.html'), 'utf8');
	const files = new Set(
		[...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css))"/g)].map(
			(m) => m[1],
		),
	);
	let bytes = 0;
	for (const file of files) bytes += gzipOf(file)?.length ?? 0;
	return { files: files.size, bytes };
}

const server = await serve(dist, PORT);
compress(server);
const browser = await puppeteer.launch({
	executablePath: CHROME,
	headless: 'new',
	protocolTimeout: 0,
});

try {
	console.log(`dist ${dist}, median of ${RUNS}`);
	console.log(
		'| path | mode | requests | js+css gzip kB | FCP ms | LCP ms | script ms |',
	);
	console.log('| --- | --- | ---: | ---: | ---: | ---: | ---: |');
	const errors = [];
	for (const path of PATHS)
		for (const mode of MODES) {
			const runs = [];
			for (let i = 0; i < RUNS; i++)
				runs.push(await measure(browser, path, mode));
			const mid = (key) => median(runs.map((run) => run[key]));
			console.log(
				`| ${path} | ${mode.name} | ${mid('requests')} | ${(mid('codeBytes') / 1000).toFixed(1)} | ${mid('fcp').toFixed(0)} | ${mid('lcp').toFixed(0)} | ${mid('script').toFixed(0)} |`,
			);
			for (const run of runs)
				for (const error of run.errors)
					errors.push(`${path}: ${error}`);
		}
	const closure = entryClosure();
	check(
		'entry closure within gzip budget',
		closure.files > 0 && closure.bytes <= BUDGET,
		`${closure.files} files, ${closure.bytes} bytes gzip, budget ${BUDGET}`,
	);
	check(
		'no uncaught exception',
		errors.length === 0,
		errors.length ? [...new Set(errors)].join('; ') : 'none',
	);
} finally {
	await browser.close();
	server.closeAllConnections();
	await new Promise((done) => server.close(done));
}
await finish();
