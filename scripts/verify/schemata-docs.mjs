// BASE_URL=http://localhost:<port> node scripts/verify/schemata-docs.mjs

import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';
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
	async (TEXTS, pdfBase64) => {
		const { DOCUMENT_CONVERSIONS, detect } = await import('/app/lib/schemata/documents.ts');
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
			return run(file, identity, { ...initialValues(conversion.settings), ...values }, (f) => fractions.push(f));
		};

		const files = {};
		for (const [name, text] of Object.entries(TEXTS)) {
			files[name] = new File([text], name);
			const { identity, raw } = await named(files[name]);
			result.identified[name] = { raw, mime: identity.mime, description: identity.description };
			result.targets[name] = DOCUMENT_CONVERSIONS.filter((c) => c.accepts(identity)).map((c) => c.id);
		}
		result.count = DOCUMENT_CONVERSIONS.length;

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
		for (const name of ['paper.tex', 'guide.rst', 'todo.org', 'book.ipynb', 'notes.txt']) {
			try {
				const blob = await run(DOCUMENT_CONVERSIONS, 'html', files[name], (await named(files[name])).identity, { standalone: false });
				result.outputs[`${name}>html`] = { head: await base64(blob) };
			} catch (e) {
				result.errors[`${name}>html`] = String(e);
			}
		}

		const pdf = new File([Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0))], 'two.pdf');
		const { identity: pdfIdentity, raw } = await named(pdf);
		result.identified['two.pdf'] = { raw, mime: pdfIdentity.mime, description: pdfIdentity.description };
		result.targets['two.pdf'] = PDF_CONVERSIONS.filter((c) => c.accepts(pdfIdentity)).map((c) => c.id);
		for (const [id, values] of [['pages', {}], ['pages', { dpi: 0, alpha: true }], ['text', {}], ['svg', {}], ['svg', { outlines: false }], ['attachments', {}], ['images', {}]]) {
			const key = `pdf>${id}${Object.keys(values).length ? '+' : ''}`;
			try {
				const blob = await run(PDF_CONVERSIONS, id, pdf, pdfIdentity, values);
				result.outputs[key] = { type: blob.type, size: blob.size, all: await base64(blob) };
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
);

const text = (key) => Buffer.from(out.outputs[key]?.head ?? out.outputs[key]?.all ?? '', 'base64').toString('latin1');
const zip = (key) => (out.outputs[key]?.all ? unzipSync(Buffer.from(out.outputs[key].all, 'base64')) : {});

console.log(JSON.stringify(out.identified, null, 1));
console.log(JSON.stringify(out.targets));
console.log('conversions', out.count, 'errors', JSON.stringify(out.errors));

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

check('pdf identified', mimeOf('two.pdf') === 'application/pdf' && out.targets['two.pdf'].length === 5, out.targets['two.pdf'].join());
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
check('attachment extracted', strFromU8(zip('pdf>attachments')['note.txt'] ?? new Uint8Array()) === 'attached note', Object.keys(zip('pdf>attachments')).join());
const images = zip('pdf>images');
check('embedded image extracted, mask skipped', Object.keys(images).length === 1 && png(Object.values(images)[0]), Object.keys(images).join());
check('broken PDF fails', !!out.outputs['broken>text']?.error, JSON.stringify(out.outputs['broken>text']));

await browser.close();
finish();
