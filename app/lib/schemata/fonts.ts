import {
	readFont,
	unwrap,
	type FontFacts,
} from 'delphitools-v2/components/tools/font-explorer/sfnt';
import { getMupdf } from 'delphitools-v2/lib/mupdf';
import type { Conversion } from './convert';
import { FONT_MIMES } from './detect';
import type { Identity } from './identify';
import { latin1, oneOrZip, outputName } from './shared';

const tag = (bytes: Uint8Array) => latin1(bytes.subarray(0, 4));

const isFont = (identity: Identity) => FONT_MIMES.includes(identity.mime);
// description names outline flavour
const hasCff = (identity: Identity) =>
	identity.mime === 'font/otf' || /\bCFF\b/.test(identity.description);

async function woff2() {
	const { woff2 } = await import('fonteditor-core');
	// missing window means node
	const scope = globalThis as { window?: unknown };
	const worker = scope.window === undefined;
	if (worker) scope.window = globalThis;
	try {
		// exports field hides wasm
		await woff2.init('/woff2/woff2.wasm');
	} finally {
		if (worker) delete scope.window;
	}
	return woff2;
}

/* unwraps, keeps tables */
export async function toSfnt(file: Blob): Promise<ArrayBuffer> {
	const buffer = await file.arrayBuffer();
	let bytes: Uint8Array;
	try {
		if (tag(new Uint8Array(buffer)) !== 'wOF2')
			return await unwrap(buffer);
		bytes = (await woff2()).decode(buffer);
	} catch (cause) {
		throw new Error('unreadable font', { cause });
	}
	if (!bytes.length) throw new Error('unreadable font');
	return bytes.buffer as ArrayBuffer;
}

const isCff = (sfnt: ArrayBuffer) => tag(new Uint8Array(sfnt)) === 'OTTO';

async function deflate(bytes: Uint8Array<ArrayBuffer>) {
	const stream = new Blob([bytes])
		.stream()
		.pipeThrough(new CompressionStream('deflate'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

const padded = (n: number) => (n + 3) & ~3;

/** WOFF 1.0 around an sfnt file: each table zlib-compressed where that is smaller, no metadata block. */
export async function wrapWoff(sfnt: ArrayBuffer): Promise<Uint8Array> {
	const view = new DataView(sfnt);
	const count = view.getUint16(4);
	const tables = await Promise.all(
		Array.from({ length: count }, async (_, i) => {
			const record = 12 + i * 16;
			const length = view.getUint32(record + 12);
			const raw = new Uint8Array(
				sfnt,
				view.getUint32(record + 8),
				length,
			);
			const packed = await deflate(raw);
			return {
				record,
				length,
				data: packed.length < length ? packed : raw,
			};
		}),
	);
	const head = 44 + count * 20;
	const size = tables.reduce((n, t) => n + padded(t.data.length), head);
	const out = new Uint8Array(size);
	const header = new DataView(out.buffer);
	header.setUint32(0, 0x774f4646);
	header.setUint32(4, view.getUint32(0));
	header.setUint32(8, size);
	header.setUint16(12, count);
	header.setUint32(
		16,
		tables.reduce((n, t) => n + padded(t.length), 12 + count * 16),
	);
	let at = head;
	tables.forEach((table, i) => {
		const entry = 44 + i * 20;
		out.set(new Uint8Array(sfnt, table.record, 4), entry);
		header.setUint32(entry + 4, at);
		header.setUint32(entry + 8, table.data.length);
		header.setUint32(entry + 12, table.length);
		header.setUint32(entry + 16, view.getUint32(table.record + 4));
		out.set(table.data, at);
		at += padded(table.data.length);
	});
	return out;
}

async function parse(sfnt: ArrayBuffer) {
	const { Font } = await import('fonteditor-core');
	try {
		return Font.create(sfnt, {
			type: isCff(sfnt) ? 'otf' : 'ttf',
			hinting: true,
			kerning: true,
		});
	} catch (cause) {
		throw new Error('unreadable font', { cause });
	}
}

function container(
	id: string,
	label: string,
	accepts: (identity: Identity) => boolean,
	write: (
		sfnt: ArrayBuffer,
	) => Promise<ArrayBuffer | Uint8Array<ArrayBuffer>>,
): Conversion {
	const mime = `font/${id}`;
	return {
		id,
		label,
		ext: id,
		output: { mime },
		accepts: (identity) =>
			isFont(identity) &&
			identity.mime !== mime &&
			accepts(identity),
		settings: [],
		async run(file, _identity, _values, progress) {
			const sfnt = await toSfnt(file);
			progress(0.5);
			return new Blob([await write(sfnt)], { type: mime });
		},
	};
}

const characters: Conversion = {
	id: 'characters',
	label: 'Character list',
	ext: 'characters.txt',
	output: { mime: 'text/plain' },
	inspection: true,
	accepts: isFont,
	settings: [],
	async run(file) {
		const font = readFont(await toSfnt(file));
		if (!font) throw new Error('unreadable font');
		const lines: string[] = [];
		for (const [first, last] of merged(font.ranges))
			for (let code = first; code <= last; code++)
				lines.push(
					`U+${code.toString(16).toUpperCase().padStart(4, '0')}\t${String.fromCodePoint(code)}\n`,
				);
		return new Blob(lines, { type: 'text/plain' });
	},
};

const glyphs: Conversion = {
	id: 'glyphs',
	label: 'Glyph SVGs',
	ext: 'glyphs.zip',
	accepts: isFont,
	settings: [],
	async run(file, _identity, _values, progress) {
		const [font, { default: contours2svg }] = await Promise.all([
			toSfnt(file).then(parse),
			// @ts-expect-error untyped subpath
			import('fonteditor-core/lib/ttf/util/contours2svg') as Promise<{
				default: (contours: unknown[]) => string;
			}>,
		]);
		progress(0.5);
		const { glyf, hhea } = font.get();
		const height = hhea.ascent - hhea.descent;
		const files = glyf
			.filter((glyph) => glyph.contours?.length)
			.map((glyph, i) => {
				const code = glyph.unicode?.[0];
				const name =
					code === undefined
						? glyph.name || `glyph-${i}`
						: `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
				// font y-up, svg y-down
				const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${-hhea.ascent} ${glyph.advanceWidth} ${height}"><path transform="scale(1 -1)" d="${contours2svg(glyph.contours)}"/></svg>`;
				return {
					name: `${name.replace(/[^\w.+-]/g, '_')}.svg`,
					blob: new Blob([svg], {
						type: 'image/svg+xml',
					}),
				};
			});
		if (!files.length) throw new Error('no outlines');
		return oneOrZip(files, files[0]!.name);
	},
};

const LAST_CODE = 0x10ffff;

function merged(ranges: [number, number][]): [number, number][] {
	const out: [number, number][] = [];
	for (const [first, last] of [...ranges].sort((a, b) => a[0] - b[0])) {
		const end = Math.min(last, LAST_CODE);
		const prev = out.at(-1);
		if (first > end) continue;
		if (prev && first <= prev[1] + 1)
			prev[1] = Math.max(prev[1], end);
		else out.push([first, end]);
	}
	return out;
}

const SAMPLE =
	'ABCDEFGHIJKLM\nNOPQRSTUVWXYZ\nabcdefghijklm\nnopqrstuvwxyz\n0123456789';
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;
// invisible code points cost
const MOST_SCANNED = 1 << 16;

/** The specimen's lines: the name, then the Latin sample, else the first characters; only characters the cmap maps, so no fallback face draws any. */
export function specimenLines(facts: FontFacts): string[] {
	const has = (ch: string) => facts.covers(ch.codePointAt(0)!);
	const shown = (ch: string) => VISIBLE.test(ch) && has(ch);
	let lines = SAMPLE.split('\n')
		.map((line) => [...line].filter(shown).join(''))
		.filter(Boolean);
	if (lines.join('').length < 13) {
		const found: string[] = [];
		let budget = MOST_SCANNED;
		for (const [first, last] of merged(facts.ranges))
			for (
				let code = first;
				code <= last &&
				found.length < 65 &&
				budget-- > 0;
				code++
			) {
				const ch = String.fromCodePoint(code);
				if (VISIBLE.test(ch)) found.push(ch);
			}
		lines = [];
		for (let at = 0; at < found.length; at += 13)
			lines.push(found.slice(at, at + 13).join(''));
	}
	const name = facts.fullName || facts.family;
	if (lines.length && [...name].every(has)) lines.unshift(name);
	return lines;
}

const specimen: Conversion = {
	id: 'specimen',
	label: 'Specimen',
	ext: 'specimen.png',
	via: 'specimen',
	output: { mime: 'image/png' },
	accepts: isFont,
	settings: [
		{
			id: 'width',
			nerd: true,
			label: 'Width',
			type: 'number',
			min: 512,
			max: 4096,
			step: 256,
			initial: 1536,
			unit: 'px',
		},
	],
	async run(file, _identity, values) {
		const buffer = await file.arrayBuffer();
		const facts = readFont(await toSfnt(file));
		if (!facts) throw new Error('unreadable font');
		const face = new FontFace('sch-specimen', buffer);
		try {
			await face.load();
		} catch (cause) {
			throw new Error('unreadable font', { cause });
		}
		// a worker has self.fonts
		const faces =
			(globalThis as { fonts?: FontFaceSet }).fonts ??
			document.fonts;
		faces.add(face);
		try {
			const lines = specimenLines(facts);
			if (!lines.length) throw new Error('no characters');

			const measure = new OffscreenCanvas(1, 1).getContext(
				'2d',
			)!;
			measure.font = '100px sch-specimen';
			// x per character
			const placed = lines.map((line) => {
				let pen = 0;
				const at: [string, number][] = [];
				for (const ch of line) {
					const m = measure.measureText(ch);
					// zero advance: space by ink
					if (m.width > 0) {
						at.push([ch, pen]);
						pen += m.width;
					} else {
						at.push([
							ch,
							pen +
								m.actualBoundingBoxLeft,
						]);
						pen +=
							m.actualBoundingBoxLeft +
							m.actualBoundingBoxRight +
							10;
					}
				}
				const ink = measure.measureText(line);
				return {
					at,
					width: pen,
					ascent: ink.actualBoundingBoxAscent,
					descent: ink.actualBoundingBoxDescent,
				};
			});
			const width = values['width'] as number;
			const margin = width / 16;
			const widest = Math.max(
				...placed.map((line) => line.width),
			);
			const scale = Math.min(
				width / 8 / 100,
				(width - margin * 2) / widest,
			);
			const gap = 30;
			const height = placed.reduce(
				(sum, line) =>
					sum + line.ascent + line.descent + gap,
				-gap,
			);
			const canvas = new OffscreenCanvas(
				width,
				Math.ceil(margin * 2 + height * scale),
			);
			const ctx = canvas.getContext('2d')!;
			ctx.fillStyle = '#fff';
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			ctx.fillStyle = '#000';
			ctx.font = `${100 * scale}px sch-specimen`;
			let y = margin;
			for (const line of placed) {
				y += line.ascent * scale;
				for (const [ch, x] of line.at)
					ctx.fillText(ch, margin + x * scale, y);
				y += (line.descent + gap) * scale;
			}
			return await canvas.convertToBlob({
				type: 'image/png',
			});
		} finally {
			faces.delete(face);
		}
	},
};

export async function encodeWoff2(sfnt: ArrayBuffer) {
	let bytes: Uint8Array;
	try {
		bytes = (await woff2()).encode(sfnt);
	} catch (cause) {
		throw new Error('encoding failed', { cause });
	}
	if (!bytes.length) throw new Error('encoding failed');
	return bytes as Uint8Array<ArrayBuffer>;
}

// zero advance: a fixed gap
const MARK_EM = 0.6;
// a4 width, points
const PAGE = 595;

const specimenPdf: Conversion = {
	id: 'specimen-pdf',
	label: 'Specimen PDF',
	ext: 'specimen.pdf',
	output: { mime: 'application/pdf' },
	// avoids text routes
	inspection: true,
	accepts: isFont,
	settings: [],
	async run(file, _identity, _values, progress) {
		const sfnt = await toSfnt(file);
		const facts = readFont(sfnt);
		if (!facts) throw new Error('unreadable font');
		const lines = specimenLines(facts);
		if (!lines.length) throw new Error('no characters');
		const mupdf = await getMupdf();
		progress(0.3);
		let font: InstanceType<typeof mupdf.Font>;
		try {
			font = new mupdf.Font(
				facts.postScriptName || 'specimen',
				new Uint8Array(sfnt),
			);
		} catch (cause) {
			throw new Error('unreadable font', { cause });
		}
		const buffer = new mupdf.Buffer();
		const writer = new mupdf.DocumentWriter(buffer, 'pdf', '');
		const text = new mupdf.Text();
		try {
			const placed = lines.map((line) => {
				let pen = 0;
				const glyphs = [...line].map((ch) => {
					const gid = font.encodeCharacter(ch);
					const at = pen;
					pen +=
						font.advanceGlyph(gid) ||
						MARK_EM;
					return {
						gid,
						code: ch.codePointAt(0)!,
						at,
					};
				});
				return { glyphs, width: pen };
			});
			const margin = PAGE / 16;
			const size = Math.min(
				PAGE / 8,
				(PAGE - margin * 2) /
					Math.max(
						...placed.map(
							(line) => line.width,
						),
					),
			);
			const ascent = (facts.ascent / facts.unitsPerEm) * size;
			const descent =
				(facts.descent / facts.unitsPerEm) * size;
			const gap = size * 0.3;
			const height =
				margin * 2 +
				placed.length * (ascent + descent + gap) -
				gap;
			const device = writer.beginPage([0, 0, PAGE, height]);
			let y = margin;
			for (const line of placed) {
				y += ascent;
				for (const { gid, code, at } of line.glyphs)
					// glyph space y-up
					text.showGlyph(
						font,
						[
							size,
							0,
							0,
							-size,
							margin + at * size,
							y,
						],
						gid,
						code,
					);
				y += descent + gap;
			}
			device.fillText(
				text,
				mupdf.Matrix.identity,
				mupdf.ColorSpace.DeviceGray,
				[0],
				1,
			);
			writer.endPage();
			writer.close();
			return new Blob([buffer.asUint8Array().slice()], {
				type: 'application/pdf',
			});
		} finally {
			text.destroy();
			writer.destroy();
			buffer.destroy();
			font.destroy();
		}
	},
};

const CONTAINERS: Record<string, string> = {
	'font/woff': 'woff',
	'font/woff2': 'woff2',
};

const subset: Conversion = {
	id: 'subset',
	label: 'Subset',
	ext: 'subset.ttf',
	accepts: isFont,
	settings: [
		{
			id: 'characters',
			label: 'Characters',
			type: 'text',
			// printable ascii
			initial: String.fromCharCode(
				...Array.from({ length: 95 }, (_, i) => 32 + i),
			),
			max: 2000,
			required: true,
		},
	],
	async run(file, identity, values, progress) {
		const sfnt = await toSfnt(file);
		const facts = readFont(sfnt);
		if (!facts) throw new Error('unreadable font');
		const codes = new Set(
			Array.from(values['characters'] as string, (ch) =>
				ch.codePointAt(0)!,
			),
		);
		const kept = [...codes].filter((code) => facts.covers(code));
		if (!kept.length) throw new Error('no characters');
		const { Font } = await import('fonteditor-core');
		progress(0.3);
		let ttf: ArrayBuffer;
		// cff out as truetype
		try {
			// renumbered glyphs: drops layout
			ttf = Font.create(sfnt, {
				type: isCff(sfnt) ? 'otf' : 'ttf',
				subset: kept,
			}).write({ type: 'ttf' }) as ArrayBuffer;
		} catch (cause) {
			throw new Error('subset failed', { cause });
		}
		progress(0.7);
		const ext = CONTAINERS[identity.mime] ?? 'ttf';
		const bytes =
			ext === 'woff'
				? await wrapWoff(ttf)
				: ext === 'woff2'
					? await encodeWoff2(ttf)
					: ttf;
		return new File(
			[bytes as BlobPart],
			outputName(file.name, `subset.${ext}`),
			{ type: `font/${ext}` },
		);
	},
};

export const FONT_CONVERSIONS: Conversion[] = [
	// cff route drops gsub
	container(
		'ttf',
		'TTF',
		() => true,
		async (sfnt) =>
			isCff(sfnt)
				? ((await parse(sfnt)).write({
						type: 'ttf',
						hinting: true,
						kerning: true,
					}) as ArrayBuffer)
				: sfnt,
	),
	// fonteditor-core cannot write cff
	container('otf', 'OTF', hasCff, (sfnt) => {
		if (!isCff(sfnt)) throw new Error('no CFF outlines');
		return Promise.resolve(sfnt);
	}),
	container(
		'woff',
		'WOFF',
		() => true,
		async (sfnt) =>
			(await wrapWoff(sfnt)) as Uint8Array<ArrayBuffer>,
	),
	container('woff2', 'WOFF2', () => true, encodeWoff2),
	characters,
	glyphs,
	specimen,
	specimenPdf,
	subset,
];
