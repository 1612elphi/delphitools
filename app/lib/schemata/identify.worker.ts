import { WASMagic, WASMagicFlags } from 'wasmagic';
import { detect as detectData } from './data-text';
import {
	detectAudioMp4,
	detectDocument,
	detectFont,
	detectModel,
} from './detect';
import { FORMATS, canonical } from './format-names';
import {
	cleanDescription,
	extensionMismatch,
	extensionOf,
	kindOf,
	labelOf,
	shortOf,
	type Identity,
} from './identify-core';
import { ERRATA_MIME, SNIFF_BYTES, hiddenParts } from './polyglot';
import { latin1 } from './shared';
import wasmUrl from 'wasmagic/dist/libmagic-wrapper.wasm?url';

// later sees earlier correction
const DETECTORS = [
	detectFont,
	detectModel,
	detectData,
	detectDocument,
	detectAudioMp4,
];

const isZip = (head: Uint8Array) =>
	head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4;

// first entry names the type
function isErrata(head: Uint8Array): boolean {
	if (!isZip(head) || head[26] !== 8 || head[27] !== 0) return false;
	const data = 38 + (head[28]! | (head[29]! << 8));
	return (
		latin1(head.subarray(30, 38)) === 'mimetype' &&
		latin1(head.subarray(data, data + ERRATA_MIME.length)) ===
			ERRATA_MIME
	);
}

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

function sniff(engine: WASMagic, bytes: Uint8Array): string {
	const type = engine.detect(bytes.subarray(0, SNIFF_BYTES));
	// wasmagic 1.0.12 misses zips
	return type === 'application/octet-stream' && isZip(bytes)
		? 'application/zip'
		: type;
}

const SIGNATURELESS = ['application/octet-stream', 'application/x-empty'];

async function identify(file: File): Promise<Identity> {
	const [{ mime, text }, head] = await Promise.all([
		load(),
		file.slice(0, SNIFF_BYTES).arrayBuffer(),
	]);
	const bytes = new Uint8Array(head);
	let type = sniff(mime, bytes);
	for (const detect of DETECTORS)
		type = detect(bytes, file, type) ?? type;
	if (isErrata(bytes)) type = ERRATA_MIME;
	type = canonical(type);
	const raw = text.detect(bytes);
	const extension = extensionOf(file.name);
	const identity: Identity = {
		mime: type,
		description: '',
		label: '',
		short: shortOf(type, extension),
		kind: kindOf(type),
		extension,
		mismatch: extensionMismatch(file.name, type),
		also: await hiddenParts(
			file,
			bytes,
			type,
			kindOf(type) === 'text',
			(part) => {
				const found = canonical(sniff(mime, part));
				return SIGNATURELESS.includes(found) ||
					kindOf(found) === 'text'
					? null
					: found;
			},
			(found) => FORMATS[found]?.[0] ?? shortOf(found),
		),
	};
	identity.label =
		type === 'application/pdf' &&
		identity.also.some((part) => part.mime === ERRATA_MIME)
			? 'Errata PDF'
			: labelOf(type, raw);
	identity.description = cleanDescription(raw, identity.label);
	return identity;
}

self.addEventListener('message', (event: MessageEvent) => {
	const { id, file } = event.data as { id: number; file: File };
	identify(file).then(
		(identity) => self.postMessage({ id, identity }),
		(error: unknown) =>
			self.postMessage({
				id,
				error:
					error instanceof Error
						? error.message
						: String(error),
			}),
	);
});
