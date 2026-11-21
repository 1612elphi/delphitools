import {
	readFont,
	unwrap,
} from 'delphitools-v2/components/tools/font-explorer/sfnt';
import type { Conversion } from './convert';
import type { Identity } from './identify';

const MAGIC: Record<string, string> = {
	'\0\x01\0\0': 'font/ttf',
	true: 'font/ttf',
	OTTO: 'font/otf',
	wOFF: 'font/woff',
	wOF2: 'font/woff2',
};
const MIMES = Object.values(MAGIC);

const tag = (bytes: Uint8Array) => String.fromCharCode(...bytes.subarray(0, 4));

/** One MIME per font container, by magic number; wasmagic's names for them vary. */
export function detect(head: Uint8Array): string | null {
	return MAGIC[tag(head)] ?? null;
}

const isFont = (identity: Identity) => MIMES.includes(identity.mime);
// description names outline flavour
const hasCff = (identity: Identity) =>
	identity.mime === 'font/otf' || /\bCFF\b/.test(identity.description);

async function woff2() {
	const { woff2 } = await import('fonteditor-core');
	// exports field hides wasm
	await woff2.init('/woff2/woff2.wasm');
	return woff2;
}

/* unwraps, keeps tables */
async function toSfnt(file: Blob): Promise<ArrayBuffer> {
	const buffer = await file.arrayBuffer();
	if (tag(new Uint8Array(buffer)) !== 'wOF2') return unwrap(buffer);
	const bytes = (await woff2()).decode(buffer);
	if (!bytes.length) throw new Error('unreadable WOFF2');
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
	accepts: isFont,
	settings: [],
	async run(file) {
		const font = readFont(await toSfnt(file));
		if (!font) throw new Error('unreadable font');
		const lines: string[] = [];
		for (const [first, last] of font.ranges)
			for (let code = first; code <= last; code++)
				if (font.covers(code))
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
		const [font, { default: contours2svg }, { zipFiles }] =
			await Promise.all([
				toSfnt(file).then(parse),
				// @ts-expect-error untyped subpath
				import('fonteditor-core/lib/ttf/util/contours2svg') as Promise<{
					default: (
						contours: unknown[],
					) => string;
				}>,
				import('delphitools-v2/lib/zip-files'),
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
					blob: new Blob([svg]),
				};
			});
		if (!files.length) throw new Error('no outlines');
		return zipFiles(files);
	},
};

const SAMPLE =
	'ABCDEFGHIJKLM\nNOPQRSTUVWXYZ\nabcdefghijklm\nnopqrstuvwxyz\n0123456789';

const specimen: Conversion = {
	id: 'specimen',
	label: 'Specimen',
	ext: 'specimen.png',
	accepts: isFont,
	settings: [
		{
			id: 'width',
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
		document.fonts.add(face);
		try {
			// latin, else first characters
			let lines = SAMPLE.split('\n');
			if (!facts.covers(0x41)) {
				const found: string[] = [];
				for (const [first, last] of facts.ranges)
					for (
						let code = Math.max(
							first,
							0x21,
						);
						code <= last &&
						found.length < 65;
						code++
					)
						found.push(
							String.fromCodePoint(
								code,
							),
						);
				lines = [];
				for (let at = 0; at < found.length; at += 13)
					lines.push(
						found
							.slice(at, at + 13)
							.join(''),
					);
			}
			lines.unshift(facts.fullName || facts.family);
			const width = values['width'] as number;
			const margin = width / 16;
			const measure = new OffscreenCanvas(1, 1).getContext(
				'2d',
			)!;
			measure.font = '100px sch-specimen';
			const widest = Math.max(
				...lines.map(
					(line) =>
						measure.measureText(line).width,
				),
			);
			const size = Math.min(
				width / 8,
				((width - margin * 2) / widest) * 100,
			);
			const leading = size * 1.3;
			const canvas = new OffscreenCanvas(
				width,
				Math.ceil(margin * 2 + leading * lines.length),
			);
			const ctx = canvas.getContext('2d')!;
			ctx.fillStyle = '#fff';
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			ctx.fillStyle = '#000';
			ctx.font = `${size}px sch-specimen`;
			ctx.textBaseline = 'middle';
			lines.forEach((line, i) =>
				ctx.fillText(
					line,
					margin,
					margin + leading * (i + 0.5),
				),
			);
			return await canvas.convertToBlob({
				type: 'image/png',
			});
		} finally {
			document.fonts.delete(face);
		}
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
	container(
		'woff2',
		'WOFF2',
		() => true,
		async (sfnt) => {
			const bytes = (await woff2()).encode(sfnt);
			if (!bytes.length)
				throw new Error('WOFF2 encoding failed');
			return bytes as Uint8Array<ArrayBuffer>;
		},
	),
	characters,
	glyphs,
	specimen,
];
