import { zipSync } from 'fflate';
import { DITHER_ALGORITHMS } from 'delphitools-v2/lib/dither';
import {
	composite,
	greyPng,
	screen,
	separateRange,
	separationTable,
	shrinkSquare,
	type Layer,
	type Rgb,
} from './separate';

export interface RenderJob {
	inks: Rgb[];
	paper: Rgb;
	layers: Layer[];
	dpi: number;
}

export type RisoRequest =
	| { type: 'source'; bitmap: ImageBitmap }
	| ({ type: 'render'; id: number } & RenderJob)
	| { type: 'export'; id: number; names: string[]; dpi: number }
	| { type: 'cancel'; id: number };

export type RisoReply =
	| { type: 'progress'; id: number; share: number }
	| {
			type: 'rendered';
			id: number;
			plates: Uint8Array[];
			composite: Uint8ClampedArray<ArrayBuffer>;
	  }
	| { type: 'exported'; id: number; zip: Uint8Array<ArrayBuffer> }
	| { type: 'previews'; id: number; previews: Previews[] }
	| { type: 'failed'; id: number };

/** Per plate: the plate under every dither algorithm, as data URLs; empty unless it dithers. */
export type Previews = Record<string, string>;

const TILE = 96;

// worker-only, absent from the DOM lib
declare const FileReaderSync: new () => {
	readAsDataURL(blob: Blob): string;
};

// tsconfig lacks worker lib
const scope = self as unknown as {
	onmessage: ((event: MessageEvent<RisoRequest>) => void) | null;
	postMessage(reply: RisoReply, transfer?: Transferable[]): void;
};

const SLICE_MS = 30;

let source:
	{ data: Uint8ClampedArray; width: number; height: number } | undefined;
let coverage: { key: string; planes: Uint8Array[] } | undefined;
let screened: { key: string; plate: Uint8Array }[] = [];
let tiles: { key: string; previews: Previews }[] = [];
let shown:
	| { plates: Uint8Array[]; composite: Uint8ClampedArray<ArrayBuffer> }
	| undefined;
let latestRender = 0;
let latestExport = 0;

const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

class Superseded extends Error {}

async function render(id: number, job: RenderJob) {
	if (!source) return;
	const from = source;
	const { data, width, height } = from;
	const n = width * height;
	const report = (share: number) =>
		scope.postMessage({ type: 'progress', id, share });
	const live = async () => {
		await pause();
		if (id !== latestRender || source !== from)
			throw new Superseded();
	};
	const key = JSON.stringify([job.inks, job.paper]);
	const fresh = coverage?.key !== key;
	const stages = (fresh ? 2 : 0) + job.layers.length + 1;
	let stage = 0;
	if (fresh) {
		coverage = undefined;
		screened = [];
		tiles = [];
		const table = separationTable(job.paper, job.inks);
		report(++stage / stages);
		await live();
		const planes = job.inks.map(() => new Uint8Array(n));
		let started = performance.now();
		const rows = Math.max(1, Math.floor(65536 / width));
		for (let y = 0; y < height; y += rows) {
			separateRange(
				data,
				table,
				job.paper,
				planes,
				y * width,
				Math.min(height, y + rows) * width,
			);
			if (performance.now() - started > SLICE_MS) {
				report((stage + y / height) / stages);
				await live();
				started = performance.now();
			}
		}
		coverage = { key, planes };
		report(++stage / stages);
	}
	const planes = coverage!.planes;
	const plates: Uint8Array[] = [];
	for (const [k, layer] of job.layers.entries()) {
		const plateKey = JSON.stringify([key, k, layer, job.dpi]);
		let plate =
			screened[k]?.key === plateKey
				? screened[k].plate
				: undefined;
		if (!plate) {
			await live();
			plate = screen(
				planes[k]!,
				width,
				height,
				layer,
				job.dpi,
				k,
			);
			screened[k] = { key: plateKey, plate };
		}
		plates.push(plate);
		report(++stage / stages);
	}
	await live();
	const pixels = composite(plates, width, height, job.paper, job.inks);
	shown = { plates, composite: pixels };
	scope.postMessage({
		type: 'rendered',
		id,
		plates: plates.map((plate) => plate.slice()),
		composite: pixels.slice(),
	});
	scope.postMessage({
		type: 'previews',
		id,
		previews: await previews(job),
	});
}

/** Each dithering plate's centre square, small, under every algorithm, in its ink on the paper. */
async function previews(job: RenderJob): Promise<Previews[]> {
	const { width, height } = source!;
	const base = coverage!;
	const reader = new FileReaderSync();
	const out: Previews[] = [];
	for (const [k, layer] of job.layers.entries()) {
		if (layer.screen !== 'dither') {
			out.push({});
			continue;
		}
		const { gamma, grain } = layer;
		const key = JSON.stringify([base.key, k, gamma, grain]);
		const known =
			tiles[k]?.key === key ? tiles[k].previews : undefined;
		if (known) {
			out.push(known);
			continue;
		}
		const small = shrinkSquare(
			base.planes[k]!,
			width,
			height,
			TILE,
		);
		const made: Previews = {};
		for (const { id: algorithm } of DITHER_ALGORITHMS) {
			const plate = screen(
				small,
				TILE,
				TILE,
				{ ...layer, algorithm },
				job.dpi,
				k,
			);
			const pixels = composite(
				[plate],
				TILE,
				TILE,
				job.paper,
				[job.inks[k]!],
			);
			const canvas = new OffscreenCanvas(TILE, TILE);
			canvas.getContext('2d')!.putImageData(
				new ImageData(pixels, TILE, TILE),
				0,
				0,
			);
			made[algorithm] = reader.readAsDataURL(
				await canvas.convertToBlob({
					type: 'image/png',
				}),
			);
		}
		if (coverage !== base) throw new Superseded();
		tiles[k] = { key, previews: made };
		out.push(made);
	}
	return out;
}

async function exportZip(id: number, names: string[], dpi: number) {
	const { width, height } = source!;
	const { plates, composite: pixels } = shown!;
	const files: Record<string, Uint8Array> = {};
	for (const [k, plate] of plates.entries()) {
		files[names[k]!] = greyPng(plate, width, height, dpi);
		scope.postMessage({
			type: 'progress',
			id,
			share: (k + 1) / (plates.length + 2),
		});
		await pause();
		if (id !== latestExport) return;
	}
	const canvas = new OffscreenCanvas(width, height);
	canvas.getContext('2d')!.putImageData(
		new ImageData(pixels, width, height),
		0,
		0,
	);
	const blob = await canvas.convertToBlob({ type: 'image/png' });
	files['composite.png'] = new Uint8Array(await blob.arrayBuffer());
	if (id !== latestExport) return;
	const zip = zipSync(
		Object.fromEntries(
			Object.entries(files).map(([name, bytes]) => [
				name,
				[bytes, { level: 0 }],
			]),
		),
	);
	scope.postMessage({ type: 'exported', id, zip }, [zip.buffer]);
}

scope.onmessage = ({ data: request }) => {
	if (request.type === 'source') {
		const { bitmap } = request;
		const { width, height } = bitmap;
		const context = new OffscreenCanvas(width, height).getContext(
			'2d',
			{
				willReadFrequently: true,
			},
		)!;
		context.drawImage(bitmap, 0, 0);
		bitmap.close();
		source = {
			data: context.getImageData(0, 0, width, height).data,
			width,
			height,
		};
		coverage = undefined;
		screened = [];
		tiles = [];
		shown = undefined;
		return;
	}
	if (request.type === 'export') latestExport = request.id;
	else latestRender = request.id;
	if (request.type === 'cancel') {
		latestExport = request.id;
		return;
	}
	const run =
		request.type === 'render'
			? render(request.id, request)
			: exportZip(request.id, request.names, request.dpi);
	run.catch((error: unknown) => {
		if (error instanceof Superseded) return;
		console.error('Riso separation failed:', error);
		scope.postMessage({ type: 'failed', id: request.id });
	});
};
