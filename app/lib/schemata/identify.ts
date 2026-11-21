import { WASMagic, WASMagicFlags } from 'wasmagic';
import { detect as detectData } from './data-text';
import { detect as detectDocument } from './documents';
import { detect as detectFont } from './fonts';
import { detect as detectModel } from './models';
import wasmUrl from 'wasmagic/dist/libmagic-wrapper.wasm?url';

export type Kind = 'image' | 'audio' | 'video' | 'text' | 'binary';

export interface Identity {
	mime: string;
	/** libmagic's full description */
	description: string;
	/** the description up to its first comma */
	label: string;
	kind: Kind;
	extension: string;
	mismatch: boolean;
}

// libmagic reads head only
const HEAD_BYTES = 1 << 20;

// unlisted types never mismatch
const EXTENSIONS: Record<string, string[]> = {
	'image/png': ['png'],
	'image/apng': ['png', 'apng'],
	'image/jpeg': ['jpg', 'jpeg', 'jfif'],
	'image/webp': ['webp'],
	'image/gif': ['gif'],
	'image/bmp': ['bmp'],
	'image/avif': ['avif'],
	'image/jxl': ['jxl'],
	'image/tiff': ['tif', 'tiff'],
	'image/heic': ['heic', 'heif'],
	'image/vnd.adobe.photoshop': ['psd'],
	'image/x-tga': ['tga'],
	'audio/flac': ['flac'],
	'audio/mpeg': ['mp3'],
	'audio/x-wav': ['wav', 'wave'],
	'audio/ogg': ['ogg', 'oga', 'opus'],
	'video/mp4': ['mp4', 'm4v', 'm4a'],
	'video/webm': ['webm'],
	'application/pdf': ['pdf'],
	'application/json': ['json'],
	'application/yaml': ['yaml', 'yml'],
	'application/toml': ['toml'],
	'text/csv': ['csv', 'tsv'],
	'application/x-subrip': ['srt'],
	'text/vtt': ['vtt'],
	'text/html': ['html', 'htm'],
	'application/epub+zip': ['epub'],
	'font/ttf': ['ttf'],
	'font/otf': ['otf'],
	'font/woff': ['woff'],
	'font/woff2': ['woff2'],
	'model/stl': ['stl'],
	'model/obj': ['obj'],
	'model/x-ply': ['ply'],
	'model/gltf-binary': ['glb'],
	'model/gltf+json': ['gltf'],
	'model/3mf': ['3mf'],
};

// later sees earlier correction
const DETECTORS = [detectFont, detectModel, detectData, detectDocument];

// ooxml types contain xml
const TEXT_TYPES = /[/+](json|xml|yaml|toml|sql|x-subrip)$/;

export function kindOf(mime: string): Kind {
	const [family] = mime.split('/');
	if (family === 'image' || family === 'audio' || family === 'video')
		return family;
	if (family === 'text' || TEXT_TYPES.test(mime)) return 'text';
	return 'binary';
}

export function extensionOf(name: string): string {
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function extensionMismatch(name: string, mime: string): boolean {
	const known = EXTENSIONS[mime];
	const extension = extensionOf(name);
	return !!known && !!extension && !known.includes(extension);
}

const isZip = (head: Uint8Array) =>
	head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4;

interface Engines {
	mime: WASMagic;
	text: WASMagic;
}

let engines: Promise<Engines> | null = null;

// instance bound to flags
function load(): Promise<Engines> {
	const locateFile = () => wasmUrl;
	engines ??= Promise.all([
		WASMagic.create({ flags: WASMagicFlags.MIME_TYPE, locateFile }),
		WASMagic.create({ flags: WASMagicFlags.NONE, locateFile }),
	]).then(([mime, text]) => ({ mime, text }));
	return engines;
}

export async function identify(file: File): Promise<Identity> {
	const [{ mime, text }, head] = await Promise.all([
		load(),
		file.slice(0, HEAD_BYTES).arrayBuffer(),
	]);
	const bytes = new Uint8Array(head);
	let type = mime.detect(bytes);
	// wasmagic 1.0.12 misses zips
	if (type === 'application/octet-stream' && isZip(bytes))
		type = 'application/zip';
	for (const detect of DETECTORS)
		type = detect(bytes, file, type) ?? type;
	const description = text.detect(bytes);
	return {
		mime: type,
		description,
		label: description.split(',')[0]!.trim(),
		kind: kindOf(type),
		extension: extensionOf(file.name),
		mismatch: extensionMismatch(file.name, type),
	};
}
