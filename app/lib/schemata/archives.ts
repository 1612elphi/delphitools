import { zipFiles, type NamedBlob } from 'delphitools-v2/lib/zip-files';
import type { Conversion } from './convert';

// libarchive.js 2.0.2 formats
const ARCHIVES = [
	'application/x-tar',
	'application/gzip',
	'application/x-bzip2',
	'application/x-xz',
	'application/x-7z-compressed',
	'application/x-rar',
	'application/vnd.rar',
];

const ZIP_BASED = [
	'application/vnd.openxmlformats-officedocument.',
	'application/vnd.oasis.opendocument.',
	'application/epub+zip',
	'application/java-archive',
];

const isZipBased = (mime: string) =>
	ZIP_BASED.some((prefix) => mime.startsWith(prefix));

interface Tree {
	[name: string]: File | Tree | null;
}

function flatten(tree: Tree, prefix: string, out: NamedBlob[]): NamedBlob[] {
	for (const [name, entry] of Object.entries(tree)) {
		if (entry instanceof File)
			out.push({ name: prefix + name, blob: entry });
		else if (entry) flatten(entry, `${prefix}${name}/`, out);
	}
	return out;
}

const zip: Conversion = {
	id: 'zip',
	label: 'ZIP',
	ext: 'zip',
	accepts: (identity) =>
		ARCHIVES.includes(identity.mime) || isZipBased(identity.mime),
	settings: [],
	async run(file, identity, _values, progress) {
		if (isZipBased(identity.mime))
			return new Blob([file], { type: 'application/zip' });
		const { Archive } = await import('libarchive.js');
		// worker loads sibling wasm
		Archive.init({ workerUrl: '/libarchive/worker-bundle.js' });
		const archive = await Archive.open(file);
		try {
			if (await archive.hasEncryptedData())
				throw new Error('archive is encrypted');
			// libarchive.js 2.0.2 prototype pollution
			const before = Object.getOwnPropertyNames(
				Object.prototype,
			);
			const tree = (await archive.extractFiles()) as Tree;
			const added = Object.getOwnPropertyNames(
				Object.prototype,
			).filter((name) => !before.includes(name));
			for (const name of added)
				delete (
					Object.prototype as Record<
						string,
						unknown
					>
				)[name];
			if (added.length) throw new Error('unsafe archive');
			progress(0.5);
			const files = flatten(tree, '', []);
			// bare gzip lists nothing
			if (
				!files.length &&
				identity.mime === 'application/gzip'
			)
				files.push({
					name: file.name.replace(/\.[^.]+$/, ''),
					blob: await new Response(
						file
							.stream()
							.pipeThrough(
								new DecompressionStream(
									'gzip',
								),
							),
					).blob(),
				});
			if (!files.length) throw new Error('no files found');
			return await zipFiles(files);
		} finally {
			await archive.close();
		}
	},
};

export const ARCHIVE_CONVERSIONS: Conversion[] = [zip];
