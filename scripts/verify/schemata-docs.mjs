// BASE_URL=http://localhost:<port> node scripts/verify/schemata-docs.mjs

import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, check, finish, launch } from './harness.mjs';

const PNG_1PX =
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// two pages, one embedded image, one attachment
const pdf = await PDFDocument.create();
const first = pdf.addPage([300, 200]);
first.drawText('Hello from page one', { x: 20, y: 150, size: 14 });
first.drawImage(await pdf.embedPng(Buffer.from(PNG_1PX, 'base64')), { x: 20, y: 20, width: 40, height: 40 });
pdf.addPage([300, 200]).drawText('Second page', { x: 20, y: 150, size: 14 });
await pdf.attach(Buffer.from('attached note'), 'note.txt', { mimeType: 'text/plain' });
const pdfBase64 = Buffer.from(await pdf.save()).toString('base64');
const bare = await PDFDocument.create();
bare.addPage([300, 200]).drawText('Only page', { x: 20, y: 150, size: 14 });
const bareBase64 = Buffer.from(await bare.save()).toString('base64');
const many = await PDFDocument.create();
for (let i = 0; i < 400; i++) many.addPage([600, 800]).drawText(`Page ${i + 1}`, { x: 40, y: 700, size: 40 });
const manyBase64 = Buffer.from(await many.save()).toString('base64');
const RTF = '{\\rtf1\\ansi{\\fonttbl\\f0 Times;}\\f0\\pard {\\b Sample} rich text.\\par}';
const UTF16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('# Grüße\n\nText ünïcode.\n', 'utf16le')]).toString('base64');

// mupdf logs its repair of the broken fixture to the console
const { browser, page } = await launch({ ignore: [/^(syntax|format) error:/, /^warning:/] });
await page.goto(`${BASE}/schemata`, { waitUntil: 'domcontentloaded' });

const TEXTS = {
	'notes.md': '# Title\n\nSome *emphasis* and a [link](https://example.com).\n\n## Part\n\n- one\n- two\n',
	'notes.txt': 'Plain words with no markup at all.\n',
	'plain.rst': 'Plain words with no markup at all.\n',
	'page.html': '<!doctype html><html><head><title>t</title></head><body><h1>Title</h1><p>Body</p></body></html>',
	'paper.tex': '\\documentclass{article}\n\\begin{document}\n\\section{Title}\nBody\n\\end{document}\n',
	'guide.rst': 'Title\n=====\n\n.. note:: a note\n\nBody with ``code``.\n',
	'todo.org': '#+TITLE: Title\n\n* Heading\nBody\n',
	'book.ipynb': '{"cells":[{"cell_type":"markdown","metadata":{},"source":["# Title"]}],"metadata":{},"nbformat":4,"nbformat_minor":5}',
	'data.json': '{"a": 1}',
	'feed.xml': '<?xml version="1.0"?><rss><channel><title>t</title></channel></rss>',
};

const out = await page.evaluate(
	async (TEXTS, pdfBase64, bareBase64, RTF, UTF16) => {
		const { DOCUMENT_CONVERSIONS } = await import('/app/lib/schemata/documents.ts');
		const { detectDocument: detect } = await import('/app/lib/schemata/detect.ts');
		const { PDF_CONVERSIONS } = await import('/app/lib/schemata/pdf.ts');
		const { identify } = await import('/app/lib/schemata/identify.ts');
		const { initialValues } = await import('/app/lib/schemata/convert.ts');

		const base64 = async (blob) => {
			const bytes = new Uint8Array(await blob.arrayBuffer());
			let s = '';
			for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
			return btoa(s);
		};
		const named = async (file) => {
			const identity = await identify(file);
			const head = new Uint8Array(await file.slice(0, 1 << 20).arrayBuffer());
			const raw = identity.mime;
			identity.mime = detect(head, file, raw) ?? raw;
			return { identity, raw };
		};
		const result = { identified: {}, targets: {}, outputs: {}, errors: {} };
		let fractions = [];
		const run = async (list, id, file, identity, values = {}) => {
			const conversion = list.find((c) => c.id === id);
			if (!conversion.accepts(identity)) throw new Error(`${id} refuses ${identity.mime}`);
			const run = conversion.run;
			const blob = await run(file, identity, { ...initialValues(conversion.settings), ...values }, (f) => fractions.push(f), new AbortController().signal);
			((t) => { t.n++; if (conversion.output && blob.type.split(';')[0].toLowerCase() !== conversion.output.mime) t.wrong.push(`${conversion.id}: ${blob.type}`); })((window.__types ??= { n: 0, wrong: [] }));
			return blob;
		};

		const files = {};
		for (const [name, text] of Object.entries(TEXTS)) {
			files[name] = new File([text], name);
			const { identity, raw } = await named(files[name]);
			result.identified[name] = { raw, mime: identity.mime, description: identity.description };
			result.targets[name] = DOCUMENT_CONVERSIONS.filter((c) => c.accepts(identity)).map((c) => c.id);
		}
		result.count = DOCUMENT_CONVERSIONS.length;
		result.ids = DOCUMENT_CONVERSIONS.map((c) => c.id);
		result.settings = Object.fromEntries(DOCUMENT_CONVERSIONS.map((c) => [c.id, c.settings.map((s) => s.id + (s.offWhen ? '>' + s.offWhen : '')).join()]));
		const rtf = new File([RTF], 'letter.rtf');
		const rtfIdentity = (await named(rtf)).identity;
		result.targets['letter.rtf'] = DOCUMENT_CONVERSIONS.filter((c) => c.accepts(rtfIdentity)).map((c) => c.id);
		try {
			result.outputs['rtf>markdown'] = { head: await base64(await run(DOCUMENT_CONVERSIONS, 'markdown', rtf, rtfIdentity)) };
		} catch (e) {
			result.errors['rtf>markdown'] = String(e);
		}
		const utf16 = new File([Uint8Array.from(atob(UTF16), (c) => c.charCodeAt(0))], 'wide.txt');
		const utf16Identity = (await named(utf16)).identity;
		result.identified['wide.txt'] = { mime: utf16Identity.mime };
		result.outputs['utf16>markdown'] = { head: await base64(await run(DOCUMENT_CONVERSIONS, 'markdown', utf16, utf16Identity, { standalone: false })) };

		const md = files['notes.md'];
		const mdIdentity = (await named(md)).identity;
		for (const id of DOCUMENT_CONVERSIONS.map((c) => c.id)) {
			try {
				const blob = await run(DOCUMENT_CONVERSIONS, id, md, mdIdentity);
				result.outputs[`md>${id}`] = { type: blob.type, size: blob.size, head: await base64(blob.slice(0, id === 'html' ? 1 << 20 : 600)) };
				if (['docx', 'odt', 'epub'].includes(id)) {
					const back = new File([blob], `back.${id}`);
					const { identity, raw } = await named(back);
					result.identified[`back.${id}`] = { raw, mime: identity.mime, description: identity.description };
					const text = await run(DOCUMENT_CONVERSIONS, 'markdown', back, identity, { standalone: false });
					result.outputs[`${id}>markdown`] = { type: text.type, size: text.size, head: await base64(text.slice(0, 600)) };
				}
			} catch (e) {
				result.errors[`md>${id}`] = String(e);
			}
		}
		result.progress = { first: fractions[0], last: fractions.at(-1), monotonic: fractions.every((f, i) => i === 0 || f >= fractions[i - 1] || f === 0.8 || fractions[i - 1] === 1) };
		const gfm = await run(DOCUMENT_CONVERSIONS, 'markdown', files['page.html'], (await named(files['page.html'])).identity, { flavour: 1, standalone: false });
		result.outputs['html>gfm'] = { head: await base64(gfm) };
		const toc = await run(DOCUMENT_CONVERSIONS, 'html', md, mdIdentity, { toc: true });
		result.outputs['md>html+toc'] = { head: await base64(toc) };
		const mdToc = await run(DOCUMENT_CONVERSIONS, 'markdown', md, mdIdentity, { toc: true, standalone: false });
		result.outputs['md>markdown+toc'] = { head: await base64(mdToc) };
		const numbered = await run(DOCUMENT_CONVERSIONS, 'latex', md, mdIdentity, { numbers: true, standalone: false });
		result.outputs['md>latex+numbers'] = { head: await base64(numbered) };
		try {
			await run(DOCUMENT_CONVERSIONS, 'html', new File(['{"broken": '], 'bad.ipynb'), { mime: 'application/x-ipynb+json' });
			result.errors['bad>html'] = 'no error';
		} catch (e) {
			result.outputs['bad>html'] = { error: e.message };
		}
		for (const name of ['paper.tex', 'guide.rst', 'todo.org', 'book.ipynb', 'notes.txt']) {
			try {
				const blob = await run(DOCUMENT_CONVERSIONS, 'html', files[name], (await named(files[name])).identity, { standalone: false });
				result.outputs[`${name}>html`] = { head: await base64(blob) };
			} catch (e) {
				result.errors[`${name}>html`] = String(e);
			}
		}

		const { conversionsForFile } = await import('/app/lib/schemata/convert.ts');
		const bare = new File([Uint8Array.from(atob(bareBase64), (c) => c.charCodeAt(0))], 'bare.pdf');
		const bareIdentity = (await named(bare)).identity;
		result.targets['bare.pdf'] = (await conversionsForFile(bare, bareIdentity)).filter((c) => PDF_CONVERSIONS.some((p) => p.id === c.id)).map((c) => c.id);
		const onePage = await run(PDF_CONVERSIONS, 'pages', bare, bareIdentity);
		result.outputs['bare>pages'] = { name: onePage.name, type: onePage.type, head: await base64(onePage.slice(0, 8)) };
		const bareText = await run(PDF_CONVERSIONS, 'text', bare, bareIdentity);
		result.outputs['bare>text'] = { head: await base64(bareText) };
		const pdf = new File([Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0))], 'two.pdf');
		result.targets['two.pdf checked'] = (await conversionsForFile(pdf, (await named(pdf)).identity)).filter((c) => PDF_CONVERSIONS.some((p) => p.id === c.id)).map((c) => c.id);
		const t0 = performance.now();
		await Promise.all(PDF_CONVERSIONS.map((c) => c.check?.(pdf)));
		result.checkMs = performance.now() - t0;
		const { identity: pdfIdentity, raw } = await named(pdf);
		result.identified['two.pdf'] = { raw, mime: pdfIdentity.mime, description: pdfIdentity.description };
		result.targets['two.pdf'] = PDF_CONVERSIONS.filter((c) => c.accepts(pdfIdentity)).map((c) => c.id);
		for (const [id, values] of [['pages', {}], ['pages', { dpi: 0, alpha: true }], ['text', {}], ['svg', {}], ['svg', { outlines: false }], ['attachments', {}], ['images', {}]]) {
			const key = `pdf>${id}${Object.keys(values).length ? '+' : ''}`;
			try {
				const blob = await run(PDF_CONVERSIONS, id, pdf, pdfIdentity, values);
				result.outputs[key] = { type: blob.type, size: blob.size, name: blob.name, all: await base64(blob) };
			} catch (e) {
				result.errors[key] = String(e);
			}
		}
		for (const id of ['text', 'pages']) {
			try {
				await run(PDF_CONVERSIONS, id, new File(['%PDF-1.4 broken'], 'broken.pdf'), pdfIdentity);
				result.errors[`broken>${id}`] = 'no error';
			} catch (e) {
				result.outputs[`broken>${id}`] = { error: e.message };
			}
		}
		return result;
	},
	TEXTS,
	pdfBase64,
	bareBase64,
	RTF,
	UTF16,
);
// before the page reloads
const typed = await page.evaluate(() => window.__types ?? { n: 0, wrong: [] });
check(`declared outputs: every blob has its declared type (${typed.n} runs)`, typed.n > 0 && typed.wrong.length === 0, typed.wrong.join('; '));

const text = (key) => Buffer.from(out.outputs[key]?.head ?? out.outputs[key]?.all ?? '', 'base64').toString('latin1');
const zip = (key) => (out.outputs[key]?.all ? unzipSync(Buffer.from(out.outputs[key].all, 'base64')) : {});

console.log(JSON.stringify(out.identified, null, 1));
console.log(JSON.stringify(out.targets));
console.log('conversions', out.count, 'errors', JSON.stringify(out.errors));
console.log(JSON.stringify(out.settings));
console.log('pdf checks', out.checkMs.toFixed(1), 'ms');

const mimeOf = (name) => out.identified[name]?.mime;
check('markdown detected', mimeOf('notes.md') === 'text/markdown', mimeOf('notes.md'));
check('plain text stays plain', mimeOf('notes.txt') === 'text/plain', mimeOf('notes.txt'));
check('extension breaks a tie', mimeOf('plain.rst') === 'text/x-rst', mimeOf('plain.rst'));
check('html detected', mimeOf('page.html') === 'text/html', mimeOf('page.html'));
check('latex detected', mimeOf('paper.tex') === 'text/x-tex', mimeOf('paper.tex'));
check('rst detected', mimeOf('guide.rst') === 'text/x-rst', mimeOf('guide.rst'));
check('org detected', mimeOf('todo.org') === 'text/x-org', mimeOf('todo.org'));
check('notebook detected', mimeOf('book.ipynb') === 'application/x-ipynb+json', mimeOf('book.ipynb'));
check('json left alone', out.targets['data.json'].length === 0, mimeOf('data.json'));
check('xml left alone', out.targets['feed.xml'].length === 0, mimeOf('feed.xml'));
check('docx detected', mimeOf('back.docx')?.includes('wordprocessingml'), mimeOf('back.docx'));
check('odt detected', mimeOf('back.odt') === 'application/vnd.oasis.opendocument.text', mimeOf('back.odt'));
check('epub detected', mimeOf('back.epub') === 'application/epub+zip', mimeOf('back.epub'));
check('markdown offers markdown', out.targets['notes.md'].includes('markdown'));
check('html does not offer html', !out.targets['page.html'].includes('html') && out.targets['page.html'].includes('docx'));

check('rtf offers documents', out.targets['letter.rtf'].includes('markdown') && !out.targets['letter.rtf'].includes('rtf'), out.targets['letter.rtf'].join());
check('rtf to markdown', text('rtf>markdown').includes('**Sample** rich text'), text('rtf>markdown'));
const wide = Buffer.from(out.outputs['utf16>markdown'].head, 'base64').toString('utf8');
check('utf-16 decoded', wide.includes('Grüße') && wide.includes('ünïcode'), wide);
check('no reveal.js', !out.ids.includes('revealjs'), out.ids.join());
check('contents where it works', !out.settings.org.includes('toc') && out.settings.markdown.includes('toc'), out.settings.org);
check('numbers where they work', !out.settings.markdown.includes('numbers') && out.settings.latex.includes('numbers'), out.settings.markdown);
check('standalone off under contents', out.settings.markdown.includes('standalone>toc') && !out.settings.ipynb.includes('>toc'));
check('contents alone in markdown', /\[Title\]\(#title\)/.test(text('md>markdown+toc')), text('md>markdown+toc').slice(0, 120));
check('numbers alone in latex', text('md>latex+numbers').includes('secnumdepth'), text('md>latex+numbers').slice(0, 60));
check('html titled by input', text('md>html').includes('<title>notes</title>'), text('md>html').match(/<title>.*<\/title>/)?.[0]);
check('no third-party loads', !['md>html', 'md>html+toc'].some((k) => /src="(https?:)?\/\/|<link[^>]+href="(https?:)?\/\//.test(text(k))));
check('pandoc error is short', /^[a-z ]{1,24}$/.test(out.outputs['bad>html']?.error ?? ''), JSON.stringify(out.outputs['bad>html']));
check('every writer ran', Object.keys(out.errors).length === 0, JSON.stringify(out.errors));
check('md to html', text('md>html').includes('<h1') && text('md>html').includes('<!DOCTYPE html>'));
check('md to docx', text('md>docx').startsWith('PK') && out.outputs['md>docx']?.type.includes('wordprocessingml'));
check('md to odt', text('md>odt').startsWith('PK'));
check('md to epub', text('md>epub').startsWith('PK'));
check('md to pptx', text('md>pptx').startsWith('PK'));
check('md to rtf', text('md>rtf').startsWith('{\\rtf'));
check('md to latex', text('md>latex').includes('\\documentclass'));
check('md to rst', text('md>rst').includes('====='));
check('md to plain', text('md>plain').includes('Some emphasis'), text('md>plain').slice(0, 60));
check('docx to markdown', text('docx>markdown').includes('# Title'), text('docx>markdown').slice(0, 60));
check('odt to markdown', text('odt>markdown').includes('Title'), text('odt>markdown').slice(0, 60));
check('epub to markdown', text('epub>markdown').includes('Title'), text('epub>markdown').slice(0, 60));
check('html to gfm', text('html>gfm').includes('# Title'), text('html>gfm').slice(0, 60));
check('contents switch', text('md>html+toc').includes('id="TOC"'));
check('latex to html', text('paper.tex>html').includes('Title'), text('paper.tex>html').slice(0, 80));
check('rst to html', text('guide.rst>html').includes('<code>code</code>'), text('guide.rst>html').slice(0, 80));
check('org to html', text('todo.org>html').includes('Heading'), text('todo.org>html').slice(0, 80));
check('notebook to html', text('book.ipynb>html').includes('Title'), text('book.ipynb>html').slice(0, 80));
check('plain text to html', text('notes.txt>html').includes('<p>Plain words'), text('notes.txt>html').slice(0, 80));
check('progress ends at 1', out.progress.last === 1, JSON.stringify(out.progress));

check('pdf identified', mimeOf('two.pdf') === 'application/pdf' && out.targets['two.pdf'].length === 6, out.targets['two.pdf'].join());
check('pdf with parts offers them', out.targets['two.pdf checked'].length === 5, out.targets['two.pdf checked'].join() + ' ' + out.targets['bare.pdf'].join());
check('bare pdf hides attachments and images', out.targets['bare.pdf'].join() === 'pages,text,svg', out.targets['bare.pdf'].join());
check('pdf checks under 400 ms', out.checkMs < 400, out.checkMs.toFixed(1));
check('one page gives one PNG', out.outputs['bare>pages'].name === 'bare.png' && Buffer.from(out.outputs['bare>pages'].head, 'base64')[1] === 0x50, out.outputs['bare>pages'].name);
check('pdf text has no trailing spaces', text('bare>text') === 'Only page\n' || !/[ \t]+$/m.test(text('bare>text')), JSON.stringify(text('bare>text')));
const pages = zip('pdf>pages');
const png = (bytes) => bytes?.[0] === 0x89 && bytes[1] === 0x50;
const width = (bytes) => Buffer.from(bytes).readUInt32BE(16);
check('two page images', Object.keys(pages).join() === 'page-1.png,page-2.png' && png(pages['page-1.png']), Object.keys(pages).join());
check('150 dpi is 625 px wide', width(pages['page-1.png'] ?? new Uint8Array(24)) === 625, String(width(pages['page-1.png'] ?? new Uint8Array(24))));
check('72 dpi is 300 px wide', width(zip('pdf>pages+')['page-1.png'] ?? new Uint8Array(24)) === 300);
check('pdf text', text('pdf>text').includes('Hello from page one') && text('pdf>text').includes('\fSecond page'), JSON.stringify(text('pdf>text')));
const svgs = zip('pdf>svg');
check('two page SVGs', Object.keys(svgs).length === 2 && strFromU8(svgs['page-1.svg'] ?? new Uint8Array()).includes('<svg'), Object.keys(svgs).join());
check('SVG text kept as text', strFromU8(zip('pdf>svg+')['page-2.svg'] ?? new Uint8Array()).includes('<text'));
check('one attachment comes as itself', out.outputs['pdf>attachments']?.name === 'note.txt' && text('pdf>attachments') === 'attached note', out.outputs['pdf>attachments']?.name);
const image = Buffer.from(out.outputs['pdf>images']?.all ?? '', 'base64');
check('embedded image extracted, mask skipped', out.outputs['pdf>images']?.name === 'two.png' && png(image), out.outputs['pdf>images']?.name);
check('broken PDF fails short', out.outputs['broken>text']?.error === 'unreadable PDF', JSON.stringify(out.outputs['broken>text']));

const cancelIn = async (body, ...args) => {
	await page.goto(`${BASE}/schemata`, { waitUntil: 'domcontentloaded' });
	return page.evaluate(body, ...args);
};
const helpers = `
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const begin = (list, id, file, mime, signal, values = {}, progress = () => {}) => {
		const c = list.find((c) => c.id === id);
		return c.run(file, { mime, kind: 'document' }, { ...initialValues(c.settings), ...values }, progress, signal);
	};
	const abortAfter = async (start, delay) => {
		const controller = new AbortController();
		let last = 0;
		const work = start(controller.signal, (f) => (last = f));
		if (delay === 'progress') while (!last) await sleep(1);
		else await sleep(delay);
		const at = performance.now();
		controller.abort();
		let name = 'resolved';
		try { await work; } catch (error) { name = error.name; }
		return { name, ms: Math.round(performance.now() - at) };
	};
	const timed = async (start) => {
		const at = performance.now();
		const blob = await start(new AbortController().signal);
		return { size: blob.size, ms: Math.round(performance.now() - at) };
	};
`;
const stops = await cancelIn(
	new Function('manyBase64', `return (async () => {
		const { DOCUMENT_CONVERSIONS } = await import('/app/lib/schemata/documents.ts');
		const { PDF_CONVERSIONS } = await import('/app/lib/schemata/pdf.ts');
		const { CONVERSIONS, initialValues } = await import('/app/lib/schemata/convert.ts');
		const PDF = CONVERSIONS.filter((c) => PDF_CONVERSIONS.some((p) => p.id === c.id && p.label === c.label && p.ext === c.ext));
		${helpers}
		const out = {};
		const md = (n) => new File([Array.from({ length: n }, (_, i) => \`## Part \${i}\\n\\nSome *text* with a [link](https://example.com/\${i}).\\n\\n| a | b |\\n|---|---|\\n| 1 | 2 |\\n\`).join('\\n')], 'doc.md');
		const small = (signal) => begin(DOCUMENT_CONVERSIONS, 'html', md(3), 'text/markdown', signal);
		out.duringLoad = await abortAfter(small, 20);
		out.afterLoadAbort = await timed(small);
		const big = md(6000);
		out.bigFull = await timed((signal) => begin(DOCUMENT_CONVERSIONS, 'docx', big, 'text/markdown', signal));
		out.pandoc = await abortAfter((signal) => begin(DOCUMENT_CONVERSIONS, 'docx', big, 'text/markdown', signal), 400);
		out.afterPandocAbort = await timed(small);
		out.warm = await timed(small);
		const pdf = new File([Uint8Array.from(atob(manyBase64), (c) => c.charCodeAt(0))], 'many.pdf');
		out.pages = await abortAfter((signal) => begin(PDF, 'pages', pdf, 'application/pdf', signal, { dpi: 2 }), 500);
		out.svg = await abortAfter((signal, progress) => begin(PDF, 'svg', pdf, 'application/pdf', signal, {}, progress), 'progress');
		out.text = await timed((signal) => begin(PDF, 'text', pdf, 'application/pdf', signal));
		return out;
	})()`),
	manyBase64,
);
console.log(JSON.stringify(stops));
for (const key of ['duringLoad', 'pandoc', 'pages', 'svg'])
	check(`cancel ${key}: AbortError within 300 ms`, stops[key].name === 'AbortError' && stops[key].ms < 300, JSON.stringify(stops[key]));
check('cancel pandoc: the conversion was still running', stops.bigFull.ms > 600, JSON.stringify(stops.bigFull));
check('cancel during engine load: the next conversion succeeds', stops.afterLoadAbort.size > 0, JSON.stringify(stops.afterLoadAbort));
check('cancel pandoc: the next conversion succeeds', stops.afterPandocAbort.size > 0, JSON.stringify(stops.afterPandocAbort));
check('cancel pages: a conversion right after succeeds', stops.text.size > 0, JSON.stringify(stops.text));

await page.goto(`${BASE}/schemata`, { waitUntil: 'domcontentloaded' });
const extra = await page.evaluate(
	async (bareBase64, pdfBase64) => {
		const { PDF_CONVERSIONS } = await import('/app/lib/schemata/pdf.ts');
		const { FONT_CONVERSIONS } = await import('/app/lib/schemata/fonts.ts');
		const { initialValues, conversionsForFile } = await import('/app/lib/schemata/convert.ts');
		const { getMupdf } = await import('/app/lib/mupdf.ts');
		const mupdf = await getMupdf();
		const identity = { mime: 'application/pdf', kind: 'document', description: '' };
		const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
		const go = async (list, id, file, values = {}, who = identity) => {
			const c = list.find((c) => c.id === id);
			const blob = await c.run(file, who, { ...initialValues(c.settings), ...values }, () => {}, new AbortController().signal);
			((t) => { t.n++; if (c.output && blob.type.split(';')[0] !== c.output.mime) t.wrong.push(`${c.id}: ${blob.type}`); })((window.__types ??= { n: 0, wrong: [] }));
			return blob;
		};
		const error = async (work) => { try { await work; return 'no error'; } catch (e) { return e.message; } };
		const magic = async (blob, n = 4) => String.fromCharCode(...new Uint8Array(await blob.slice(0, n).arrayBuffer()));
		const loads = async (blob) => { try { await new FontFace('probe', await blob.arrayBuffer()).load(); return true; } catch { return false; } };
		const fetched = async (name) => new File([await (await fetch(`/fonts/${name}`)).blob()], name);
		const out = {};

		out.passwordSettings = PDF_CONVERSIONS.every((c) => c.settings.some((s) => s.id === 'password' && s.type === 'text' && s.secret && s.max === 128));
		const plain = mupdf.Document.openDocument(bytes(bareBase64), 'application/pdf');
		const locked = new File([plain.asPDF().saveToBuffer('encrypt=aes-256,user-password=secret,owner-password=owner').asUint8Array().slice()], 'locked.pdf');
		plain.destroy();
		out.lockedOffers = (await conversionsForFile(locked, identity)).map((c) => c.id).join();
		out.noPassword = await error(go(PDF_CONVERSIONS, 'text', locked));
		out.wrongPassword = await error(go(PDF_CONVERSIONS, 'text', locked, { password: 'guess' }));
		out.unlocked = await (await go(PDF_CONVERSIONS, 'text', locked, { password: 'secret' })).text();
		out.unlockedPages = (await go(PDF_CONVERSIONS, 'pages', locked, { password: 'secret' })).type;

		// CFF and TrueType specimens
		const otf = await fetched('fluoWrite-Regular.otf');
		const ttf = await fetched('OpenSansCondensedV.woff2');
		const cffPdf = new File([await go(FONT_CONVERSIONS, 'specimen-pdf', otf, {}, { mime: 'font/otf', description: '' })], 'cff.pdf');
		const ttfPdf = new File([await go(FONT_CONVERSIONS, 'specimen-pdf', ttf, {}, { mime: 'font/woff2', description: '' })], 'ttf.pdf');
		const fonts = PDF_CONVERSIONS.find((c) => c.id === 'fonts');
		out.fontCheck = { cff: await fonts.check(cffPdf), ttf: await fonts.check(ttfPdf), bare: await fonts.check(new File([bytes(bareBase64)], 'bare.pdf')) };
		const fromCff = await go(PDF_CONVERSIONS, 'fonts', cffPdf);
		const fromTtf = await go(PDF_CONVERSIONS, 'fonts', ttfPdf);
		out.fromCff = { name: fromCff.name, magic: await magic(fromCff), size: fromCff.size };
		out.fromTtf = { name: fromTtf.name, magic: await magic(fromTtf), loads: await loads(fromTtf) };

		const buffer = new mupdf.Buffer();
		const writer = new mupdf.DocumentWriter(buffer, 'pdf', '');
		const device = writer.beginPage([0, 0, 300, 200]);
		const text = new mupdf.Text();
		for (const [i, file] of [otf, ttf].entries()) {
			const sfnt = i === 0 ? await file.arrayBuffer() : await (await go(FONT_CONVERSIONS, 'ttf', file, {}, { mime: 'font/woff2', description: '' })).arrayBuffer();
			text.showString(new mupdf.Font(`f${i}`, new Uint8Array(sfnt)), [20, 0, 0, -20, 20, 50 + i * 60], 'Hello');
		}
		device.fillText(text, mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, [0], 1);
		writer.endPage();
		writer.close();
		const twoFonts = await go(PDF_CONVERSIONS, 'fonts', new File([buffer.asUint8Array().slice()], 'two-fonts.pdf'));
		out.twoFonts = { type: twoFonts.type, magic: await magic(twoFonts, 2) };
		out.twoFontsZip = await new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(",")[1]); reader.readAsDataURL(twoFonts); });

		const doc = mupdf.Document.openDocument(bytes(pdfBase64), 'application/pdf').asPDF();
		const dict = doc.newDictionary();
		for (const [key, value] of [['Type', doc.newName('XObject')], ['Subtype', doc.newName('Image')], ['Width', 0], ['Height', 8], ['BitsPerComponent', 8], ['ColorSpace', doc.newName('DeviceRGB')], ['Filter', doc.newName('DCTDecode')]]) dict.put(key, value);
		doc.addStream(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), dict);
		const damaged = new File([doc.saveToBuffer('').asUint8Array().slice()], 'damaged.pdf');
		doc.destroy();
		const images = await go(PDF_CONVERSIONS, 'images', damaged);
		out.damaged = { name: images.name, magic: await magic(images, 4) };
		return out;
	},
	bareBase64,
	pdfBase64,
);
console.log(JSON.stringify({ ...extra, twoFontsZip: undefined }));
check('password: every PDF conversion has the secret setting', extra.passwordSettings);
check('password: missing fails short', extra.noPassword === 'password required', extra.noPassword);
check('password: wrong fails short', extra.wrongPassword === 'wrong password', extra.wrongPassword);
check('password: right one opens it', extra.unlocked.includes('Only page') && extra.unlockedPages === 'image/png', extra.unlocked);
check('fonts: offered only with an embedded font', extra.fontCheck.cff && extra.fontCheck.ttf && !extra.fontCheck.bare, JSON.stringify(extra.fontCheck));
check('fonts: one CFF font comes as itself', /\.(otf|cff)$/.test(extra.fromCff.name) && !extra.fromCff.name.includes('/') && extra.fromCff.size > 100, JSON.stringify(extra.fromCff));
check('fonts: one TrueType font comes as a loadable TTF', extra.fromTtf.name.endsWith('.ttf') && extra.fromTtf.magic === '\0\x01\0\0' && extra.fromTtf.loads, JSON.stringify(extra.fromTtf));
const fontZip = unzipSync(Buffer.from(extra.twoFontsZip, 'base64'));
check('fonts: two fonts come as a ZIP', extra.twoFonts.magic === 'PK' && Object.keys(fontZip).length === 2, Object.keys(fontZip).join());
check('images: a corrupt image is skipped, the good one kept', extra.damaged.name === 'damaged.png' && extra.damaged.magic === '\x89PNG', JSON.stringify(extra.damaged));
const typedAgain = await page.evaluate(() => window.__types ?? { n: 0, wrong: [] });

// ENTRIES main, CONVERSIONS worker
const gaps = await page.evaluate(async (manyBase64) => {
	const { ENTRIES, CONVERSIONS, initialValues } = await import('/app/lib/schemata/convert.ts');
	const longest = async (work) => {
		let last = performance.now();
		let most = 0;
		let on = true;
		const tick = () => {
			const now = performance.now();
			most = Math.max(most, now - last);
			last = now;
			if (on) requestAnimationFrame(tick);
		};
		await new Promise((r) => requestAnimationFrame(r));
		last = performance.now();
		requestAnimationFrame(tick);
		const started = performance.now();
		const blob = await Promise.race([work(), new Promise((_, reject) => setTimeout(() => reject(new Error('timed out after 120 s')), 120000))]).finally(() => (on = false));
		return { gap: Math.round(most), ms: Math.round(performance.now() - started), size: blob.size };
	};
	const file = new File([Uint8Array.from(atob(manyBase64), (c) => c.charCodeAt(0))], 'many.pdf');
	const identity = { mime: 'application/pdf', kind: 'document', description: '' };
	const i = CONVERSIONS.findIndex((c) => c.id === 'pages' && c.accepts(identity));
	const run = (c) => () => c.run(file, identity, initialValues(c.settings), () => {}, new AbortController().signal);
	return { main: await longest(run(ENTRIES[i])), worker: await longest(run(CONVERSIONS[i])) };
}, manyBase64);
console.log(JSON.stringify(gaps));
check('responsive: 400 PDF pages to images in the worker keep frames under 50 ms', gaps.worker.gap < 50 && gaps.worker.size === gaps.main.size, `main ${gaps.main.gap} ms, worker ${gaps.worker.gap} ms`);
check(`declared outputs after reload (${typedAgain.n} runs)`, typedAgain.wrong.length === 0, typedAgain.wrong.join('; '));

const SAMPLES = join(process.env.HOME, 'Downloads/schemata-samples');
const offers = await page.evaluate(
	async (files) => {
		const { identify } = await import('/app/lib/schemata/identify.ts');
		const { conversionsForFile } = await import('/app/lib/schemata/convert.ts');
		const { routesFor, viaOf } = await import('/app/lib/schemata/routes.ts');
		const out = {};
		for (const [name, b64] of Object.entries(files)) {
			const file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name);
			const identity = await identify(file);
			const direct = await conversionsForFile(file, identity);
			const routes = routesFor(identity, direct);
			out[name] = {
				mime: identity.mime,
				first: direct[0] && { id: direct[0].id, mime: direct[0].output?.mime },
				routes: routes.map((r) => `${r.label} via ${viaOf(r).join(', ')}`),
				ends: routes.map((r) => r.output.mime),
				direct: direct.filter((c) => !c.inspection && !c.waterfall?.(identity)).map((c) => c.output?.mime),
			};
		}
		return out;
	},
	Object.fromEntries(['document.rtf', 'document.txt', 'document.md', 'document.docx', 'document.pdf'].map((n) => [n, readFileSync(join(SAMPLES, n)).toString('base64')])),
);
for (const [name, o] of Object.entries(offers)) console.log(`       ${name} (${o.mime}) routes: ${o.routes.join('; ') || 'none'}`);
for (const [name, o] of Object.entries(offers)) check(`${name}: no route ends in its own format`, !o.ends.includes(o.mime), o.routes.join('; '));
check('RTF: identified as application/rtf, no Rich Text via MD', offers['document.rtf'].mime === 'application/rtf' && !offers['document.rtf'].routes.some((r) => r.startsWith('Rich Text ')), offers['document.rtf'].routes.join('; '));
check('plain text is not offered plain text', !offers['document.txt'].direct.includes('text/plain'), offers['document.txt'].direct.join());
for (const name of ['document.rtf', 'document.txt', 'document.md', 'document.docx', 'document.pdf'])
	check(`${name}: the first target is a document`, !!offers[name].first, JSON.stringify(offers[name].first));
const inline = await page.evaluate(async () => {
	const { identify } = await import('/app/lib/schemata/identify.ts');
	const mime = async (text, name) => (await identify(new File([text], name))).mime;
	return {
		md: await mime('# Title\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1))\n', 'hostile.md'),
		html: await mime('<html><body><script>alert(1)</script><h1>hi</h1></body></html>', 'hostile.html'),
		doctype: await mime('<!doctype html>\n<title>x</title><p>x</p>', 'page.html'),
	};
});
check('Markdown with a script tag stays Markdown', inline.md === 'text/markdown', inline.md);
check('HTML with a document element stays HTML', inline.html === 'text/html' && inline.doctype === 'text/html', JSON.stringify(inline));

await browser.close();
finish();
