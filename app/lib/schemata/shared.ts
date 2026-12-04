// leaf: avoids import cycle
import { zipFiles, type NamedBlob } from 'delphitools-v2/lib/zip-files';
import type { Values } from './convert';

export function outputName(input: string, ext: string): string {
	const dot = input.lastIndexOf('.');
	return `${dot > 0 ? input.slice(0, dot) : input}.${ext}`;
}

/** Awaits `work`; if `signal` aborts first, calls `stop` and rejects with the reason. */
export async function stopping<T>(
	signal: AbortSignal,
	stop: () => void,
	work: Promise<T>,
): Promise<T> {
	const { promise, reject } = Promise.withResolvers<never>();
	const abort = () => {
		stop();
		reject(signal.reason);
	};
	signal.addEventListener('abort', abort);
	try {
		return await Promise.race([work, promise]);
	} finally {
		signal.removeEventListener('abort', abort);
	}
}

export const breathe = () =>
	new Promise<void>((resolve) => setTimeout(resolve));

/** `probe` runs once per file; later calls share its promise, whatever their extra arguments. */
export function perFile<F extends Blob, A extends unknown[], T>(
	probe: (file: F, ...args: A) => Promise<T>,
): (file: F, ...args: A) => Promise<T> {
	const cache = new WeakMap<F, Promise<T>>();
	return (file, ...args) => {
		const found = cache.get(file);
		if (found) return found;
		const made = probe(file, ...args);
		cache.set(file, made);
		made.catch(() => {
			if (cache.get(file) === made) cache.delete(file);
		});
		return made;
	};
}

const LATIN1 = new TextDecoder('latin1');
/** One character per byte (WHATWG latin1, which is windows-1252). */
export const latin1 = (bytes: Uint8Array) => LATIN1.decode(bytes);

/** `prefix` and the 1-based index, zero-padded to the width of `count`. */
export const numbered = (
	prefix: string,
	index: number,
	count: number,
	ext: string,
) => `${prefix}${String(index + 1).padStart(String(count).length, '0')}.${ext}`;

/** An ImageDecoder over every frame of `file`, decoded as `mime`; the caller closes it. */
export async function openFrames(file: Blob, mime: string) {
	const decoder = new ImageDecoder({
		data: file.stream(),
		// imagedecoder lacks apng
		type: mime === 'image/apng' ? 'image/png' : mime,
	});
	try {
		await Promise.all([decoder.tracks.ready, decoder.completed]);
	} catch (error) {
		decoder.close();
		throw error;
	}
	return {
		decoder,
		count: decoder.tracks.selectedTrack?.frameCount ?? 1,
	};
}

/** Each canvas as a numbered PNG, zipped; the canvas may be reused between yields. */
export async function pngFrames(
	canvases: AsyncIterable<OffscreenCanvas>,
	count: number,
	progress: (done: number) => void,
): Promise<Blob> {
	const files: NamedBlob[] = [];
	for await (const canvas of canvases) {
		files.push({
			name: numbered('frame-', files.length, count, 'png'),
			blob: await canvas.convertToBlob({ type: 'image/png' }),
		});
		progress(files.length / count);
	}
	return zipFiles(files);
}

/** The only file as a File named `name`, else a ZIP of all of them. */
export function oneOrZip(files: NamedBlob[], name: string): Promise<Blob> {
	const [only, ...rest] = files;
	if (only && !rest.length)
		return Promise.resolve(
			new File([only.blob], name, { type: only.blob.type }),
		);
	return zipFiles(files);
}

/** Normal mode shows a conversion's presets in place of its settings; the first is the default. */
export interface Preset {
	label: string;
	/** laid over the settings' values */
	values: Values;
}

/** Three presets from least to most compressed. */
export const compression = (
	keep: Values,
	little: Values,
	lot: Values,
): Preset[] => [
	{ label: 'Convert', values: keep },
	{ label: 'Compress a little', values: little },
	{ label: 'Compress a lot', values: lot },
];
