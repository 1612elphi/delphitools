import wasmUrl from 'harfbuzzjs/dist/harfbuzz-subset.wasm?url';
import { readFont } from 'delphitools-v2/components/tools/font-explorer/sfnt';
import {
	encodeWoff2,
	toSfnt,
	wrapWoff,
} from 'delphitools-v2/lib/schemata/fonts';
import { subsetFont } from './hb-subset';
import type { Format } from './selection';

export type Request =
	| { open: File }
	| { load: ArrayBuffer }
	| { count: number[] }
	| { subset: number[]; ext: Format['ext'] };

type Job = Request & { id: number };

export type Reply = { id: number } & (
	| { progress: number }
	| { sfnt: ArrayBuffer }
	| { glyphs: number }
	| { bytes: Uint8Array<ArrayBuffer>; tables: string[]; glyphs: number }
	| { error: string }
);

let module: Promise<WebAssembly.Module> | undefined;
let font: Uint8Array | undefined;

const reply = (message: Reply, transfer: Transferable[] = []) =>
	postMessage(message, { transfer });

async function subset(codes: number[]) {
	if (!font) throw new Error('no font');
	module ??= WebAssembly.compileStreaming(fetch(wasmUrl));
	return subsetFont(await module, font, codes);
}

async function handle(job: Job) {
	const { id } = job;
	if ('open' in job) {
		const sfnt = await toSfnt(job.open);
		font = new Uint8Array(sfnt);
		const copy = sfnt.slice(0);
		reply({ id, sfnt: copy }, [copy]);
	} else if ('load' in job) font = new Uint8Array(job.load);
	else if ('count' in job) {
		const out = await subset(job.count);
		reply({ id, glyphs: readFont(out.buffer)?.glyphCount ?? 0 });
	} else {
		const out = await subset(job.subset);
		reply({ id, progress: 0.5 });
		const facts = readFont(out.buffer);
		const bytes =
			job.ext === 'woff2'
				? await encodeWoff2(out.buffer)
				: job.ext === 'woff'
					? ((await wrapWoff(
							out.buffer,
						)) as Uint8Array<ArrayBuffer>)
					: out;
		reply(
			{
				id,
				bytes,
				tables: facts?.tables ?? [],
				glyphs: facts?.glyphCount ?? 0,
			},
			[bytes.buffer],
		);
	}
}

let queue = Promise.resolve();

self.onmessage = ({ data }: MessageEvent<Job>) => {
	queue = queue.then(() =>
		handle(data).catch((cause: unknown) =>
			reply({
				id: data.id,
				error:
					cause instanceof Error
						? cause.message
						: String(cause),
			}),
		),
	);
};
