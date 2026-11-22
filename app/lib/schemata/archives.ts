import {
	safePath,
	zipFiles,
	type NamedBlob,
} from 'delphitools-v2/lib/zip-files';
import type { Conversion } from './convert';
import { ARCHIVES, FORMATS, isZipBased } from './format-names';
import { perFile, stopping } from './shared';
import type { Identity } from './identify';
import { zipBase } from './polyglot';

const isArchive = (identity: Identity) => ARCHIVES.includes(identity.mime);
const isGzip = (identity: Identity) => identity.mime === 'application/gzip';

export const stemOf = (name: string) =>
	name.replace(/\.tar\.[^.]+$|\.[^.]+$/i, '');

async function open(file: File) {
	const { Archive } = await import('libarchive.js');
	// worker loads sibling wasm
	Archive.init({ workerUrl: '/libarchive/worker-bundle.js' });
	const archive = await Archive.open(file);
	if (await archive.hasEncryptedData()) {
		await archive.close();
		throw new Error('archive is encrypted');
	}
	return archive;
}

interface Entry {
	type?: string;
	path: string;
	size: number;
	fileData?: Uint8Array<ArrayBuffer>;
}

type Opened = Awaited<ReturnType<typeof open>>;

// getFilesObject pollutes prototypes
async function entriesOf(archive: Opened, data: boolean) {
	const { client } = archive as unknown as {
		client: Record<
			'listFiles' | 'extractFiles',
			() => Promise<Entry[]>
		>;
	};
	const all = await (data ? client.extractFiles() : client.listFiles());
	const files = new Map<string, Entry>();
	for (const entry of all)
		if (entry.type === 'FILE') files.set(entry.path, entry);
	return [...files.values()];
}

const LIST_LIMIT = 64 << 20;
// bare streams list nothing
const listing = perFile(async (file: File): Promise<NamedBlob[]> => {
	const archive = await open(file);
	try {
		return (await entriesOf(archive, false))
			.map(({ path, size }) => ({
				name: path,
				blob: { size } as Blob,
			}))
			.sort((a, b) => a.name.localeCompare(b.name));
	} finally {
		await archive.close();
	}
});

const entries = async (file: File) =>
	file.size > LIST_LIMIT ? 1 : (await listing(file)).length;

async function extract(file: File, signal: AbortSignal): Promise<NamedBlob[]> {
	const archive = await open(file);
	try {
		signal.throwIfAborted();
		// close ends the worker
		const files = (
			await stopping(
				signal,
				() => void archive.close(),
				entriesOf(archive, true),
			)
		).map(({ path, fileData }) => ({
			name: path,
			blob: new Blob([fileData!]),
		}));
		if (!files.length) throw new Error('no files found');
		return files;
	} finally {
		await archive.close();
	}
}

const repackaged = (identity: Identity) => isZipBased(identity.mime);

const zip: Conversion = {
	id: 'zip',
	label: 'ZIP',
	ext: 'zip',
	output: { mime: 'application/zip' },
	waterfall: repackaged,
	accepts: (identity) =>
		(isArchive(identity) && identity.mime !== 'application/zip') ||
		isZipBased(identity.mime),
	check: async (file, identity) =>
		isZipBased(identity.mime) || (await entries(file)) > 0,
	settings: [],
	async run(file, identity, _values, progress, signal) {
		if (isZipBased(identity.mime))
			return new Blob([file], { type: 'application/zip' });
		const files = await extract(file, signal);
		progress(0.5);
		return new File(
			[await zipFiles(files)],
			`${stemOf(file.name)}.zip`,
			{
				type: 'application/zip',
			},
		);
	},
};

const octal = (value: number, width: number) =>
	`${value.toString(8).padStart(width - 1, '0')}\0`;

// long paths use prefix
function tarHeader(path: string, size: number): Uint8Array<ArrayBuffer> {
	const encoder = new TextEncoder();
	let name = path;
	let prefix = '';
	if (encoder.encode(path).length > 100) {
		const cut = path.lastIndexOf('/', 155);
		prefix = path.slice(0, cut);
		name = path.slice(cut + 1);
		if (
			cut < 0 ||
			encoder.encode(name).length > 100 ||
			encoder.encode(prefix).length > 155
		)
			throw new Error('path too long');
	}
	const header = new Uint8Array(512);
	const put = (at: number, text: string) =>
		header.set(encoder.encode(text), at);
	put(0, name);
	put(100, octal(0o644, 8));
	put(108, octal(0, 8));
	put(116, octal(0, 8));
	put(124, octal(size, 12));
	put(136, octal(Math.floor(Date.now() / 1000), 12));
	put(148, ' '.repeat(8));
	put(156, '0');
	put(257, 'ustar\x0000');
	put(345, prefix);
	put(
		148,
		octal(
			header.reduce((sum, byte) => sum + byte, 0),
			7,
		),
	);
	return header;
}

export function tarFiles(files: NamedBlob[]): Blob {
	const parts: BlobPart[] = [];
	for (const { name, blob } of files) {
		parts.push(
			tarHeader(safePath(name), blob.size),
			blob,
			new Uint8Array(-blob.size & 511),
		);
	}
	parts.push(new Uint8Array(1024));
	return new Blob(parts);
}

const tarGz: Conversion = {
	id: 'tar-gz',
	label: 'TAR.GZ',
	ext: 'tar.gz',
	output: { mime: 'application/gzip' },
	waterfall: repackaged,
	accepts: (identity) => isArchive(identity) && !isGzip(identity),
	check: async (file) => (await entries(file)) > 0,
	settings: [],
	async run(file, _identity, _values, progress, signal) {
		const files = await extract(file, signal);
		progress(0.5);
		const gz = await new Response(
			tarFiles(files)
				.stream()
				.pipeThrough(new CompressionStream('gzip'), {
					signal,
				}),
		)
			.blob()
			// aborted body: typeerror
			.catch((cause: unknown) => {
				signal.throwIfAborted();
				throw cause;
			});
		return new File([gz], `${stemOf(file.name)}.tar.gz`, {
			type: 'application/gzip',
		});
	},
};

const fileList: Conversion = {
	id: 'files',
	label: 'File list',
	ext: 'files.txt',
	output: { mime: 'text/plain' },
	inspection: true,
	waterfall: repackaged,
	accepts: (identity) => isArchive(identity) || isZipBased(identity.mime),
	check: async (file) => (await entries(file)) > 0,
	settings: [],
	async run(file) {
		const files = await listing(file);
		const width = Math.max(
			...files.map((f) => `${f.blob.size}`.length),
		);
		return new File(
			files.map(
				(f) =>
					`${`${f.blob.size}`.padStart(width)}  ${f.name}\n`,
			),
			`${stemOf(file.name)}.files.txt`,
			{ type: 'text/plain' },
		);
	},
};

const inner: Conversion = {
	id: 'inner',
	label: 'Inner file',
	ext: 'bin',
	accepts: isArchive,
	check: async (file, identity) => {
		if (file.size > LIST_LIMIT) return false;
		const count = (await listing(file)).length;
		return count === 1 || (count === 0 && isGzip(identity));
	},
	settings: [],
	async run(file, identity, _values, _progress, signal) {
		if (isGzip(identity) && !(await listing(file)).length) {
			const blob = await new Response(
				file
					.stream()
					.pipeThrough(
						new DecompressionStream('gzip'),
						{ signal },
					),
			).blob();
			return new File(
				[blob],
				file.name.replace(/\.[^.]+$/, ''),
			);
		}
		const [only] = await extract(file, signal);
		return new File([only!.blob], only!.name.split('/').pop()!);
	},
};

async function attachment(
	file: File,
	name: string,
): Promise<Uint8Array<ArrayBuffer>> {
	const { getMupdf } = await import('delphitools-v2/lib/mupdf');
	const mupdf = await getMupdf();
	const doc = mupdf.Document.openDocument(
		new Uint8Array(await file.arrayBuffer()),
		'application/pdf',
	);
	try {
		const pdf = doc.asPDF();
		const spec = pdf?.getEmbeddedFiles()[name];
		const contents = spec && pdf.getEmbeddedFileContents(spec);
		if (!contents) throw new Error('no attachment');
		return contents.asUint8Array().slice();
	} finally {
		doc.destroy();
	}
}

const hidden: Conversion = {
	id: 'hidden',
	label: 'Hidden file',
	ext: 'bin',
	accepts: (identity) => !!identity.also?.length,
	settings: [],
	async run(file, identity) {
		const [part] = identity.also;
		if (!part) throw new Error('nothing hidden');
		if (part.embedded) {
			// page checksum unchecked
			const bytes = await attachment(file, part.embedded);
			return new File([bytes], `${stemOf(file.name)}.ata`, {
				type: part.mime,
			});
		}
		// zip offsets need base
		const start =
			part.mime === 'application/zip'
				? await zipBase(file)
				: part.offset;
		return new File(
			[file.slice(start, part.offset + part.length)],
			`${stemOf(file.name)}.${FORMATS[part.mime]?.[2] ?? 'bin'}`,
			{ type: part.mime },
		);
	},
};

export const ARCHIVE_CONVERSIONS: Conversion[] = [
	zip,
	tarGz,
	fileList,
	inner,
	hidden,
];
