import {
	audioContext,
	channelsOf,
	drawWaveform,
	encodeWav,
	extractPeaks,
	fftMagnitudes,
	wavHeader,
} from 'delphitools-v2/lib/audio-dsp';
import {
	compression,
	outputName,
	pngFrames,
	stopping,
	type Preset,
} from './shared';

export type { Preset };
import type { VideoCodec } from 'mediabunny';
import { ARCHIVE_CONVERSIONS } from './archives';
import { blockEntropies, blockSize } from './bytes-views';
import { DATA_CONVERSIONS } from './data';
import { printableRuns } from './data-text';
import { DOCUMENT_CONVERSIONS } from './documents';
import { FONT_CONVERSIONS } from './fonts';
import type { Identity } from './identify';
import { IMAGE_CONVERSIONS, animatable, isAnimated } from './images';
import { MODEL_CONVERSIONS } from './models';
import { PDF_CONVERSIONS } from './pdf';
import type { AudioTarget, Container } from './video';

interface SettingBase {
	id: string;
	label: string;
	/** turbo nerd mode only */
	nerd?: boolean;
	/** switch id disabling this */
	offWhen?: string;
	/** switch id enabling this */
	onWhen?: string;
	/** owning route step */
	group?: string;
}

export type Setting =
	| (SettingBase & {
			type: 'slider' | 'number';
			min: number;
			max: number;
			step: number;
			initial: number;
			unit?: string;
	  })
	| (SettingBase & { type: 'choice'; items: string[]; initial: number })
	| (SettingBase & { type: 'switch'; initial: boolean })
	/** free text of at most `max` characters; `secret` hides it on screen */
	| (SettingBase & {
			type: 'text';
			initial: string;
			max: number;
			secret?: boolean;
			/** the conversion cannot run while this is empty */
			required?: boolean;
	  });

/** A choice is stored as its index. */
export type Values = Record<string, number | boolean | string>;

// small, balanced, high indices
const QUALITY_PRESETS = compression(
	{ quality: 2 },
	{ quality: 1 },
	{ quality: 0 },
);
export type Progress = (fraction: number) => void;

export { outputName };

/** What `run` returns, known without running it. */
export interface Output {
	mime: string;
	/** loses detail the input had */
	lossy?: boolean;
	/** an animated image */
	animated?: boolean;
}

export interface Conversion {
	id: string;
	label: string;
	/** output extension, no dot */
	ext: string;
	/** Absent when the type depends on the file; only declared outputs take part in routes. */
	output?: Output;
	/** Never a step of a route: a report on the input, or an output no route should reach. */
	inspection?: boolean;
	/** True when, for this input, the output only repackages or reinterprets the bytes. */
	waterfall?: (identity: Identity) => boolean;
	/** The conversions a route chains, in order. */
	steps?: Conversion[];
	/** Names this step in a route's via text when the output is a picture of the input, for example "spectrogram"; at most three words. */
	via?: string;
	/** In a route, the first step only: its `check` needs the original file. */
	firstOnly?: boolean;
	accepts: (identity: Identity) => boolean;
	/** True when `run` must stay on the main thread for this input; else it goes to the conversion worker, where abort ends the worker. */
	main?: (identity: Identity) => boolean;
	/** Runs on the main thread before a worker `run`; its result reaches `run` through `prepared`. */
	prepare?: (file: File) => Promise<unknown>;
	/** Runs after `accepts` and may read the file: false when this file cannot give this output. */
	check?: (file: File, identity: Identity) => Promise<boolean>;
	/** Per-file upper limits of slider and number settings, by setting id; they narrow the static `max`. */
	bounds?: (
		file: File,
		identity: Identity,
	) => Promise<Record<string, { max: number }>>;
	settings: Setting[];
	presets?: Preset[];
	run: (
		file: File,
		identity: Identity,
		values: Values,
		progress: Progress,
		/** Stops the work: the run then rejects with `signal.reason`. */
		signal: AbortSignal,
		/** A returned File keeps its own name; a plain Blob is named from the input and `ext`. */
	) => Promise<Blob>;
}

/** True when the setting's switches disable it. */
export const isOff = (s: Setting, values: Values) =>
	(s.offWhen !== undefined && values[s.offWhen] === true) ||
	(s.onWhen !== undefined && values[s.onWhen] !== true);

export function initialValues(settings: Setting[]): Values {
	return Object.fromEntries(settings.map((s) => [s.id, s.initial]));
}

const hex = (value: number, width: number) =>
	value.toString(16).padStart(width, '0');

export function hexLines(
	bytes: Uint8Array,
	offset: number,
	perRow: number,
): string {
	let out = '';
	for (let at = 0; at < bytes.length; at += perRow) {
		const row = bytes.subarray(at, at + perRow);
		let cells = '';
		let text = '';
		for (const byte of row) {
			cells += `${hex(byte, 2)} `;
			text +=
				byte >= 0x20 && byte < 0x7f
					? String.fromCharCode(byte)
					: '.';
		}
		out += `${hex(offset + at, 8)}  ${cells.padEnd(perRow * 3)} |${text}|\n`;
	}
	return out;
}

/** `bytes.length` must be a multiple of 3 for every chunk but the last. */
export function base64Chunk(bytes: Uint8Array): string {
	let binary = '';
	// fromCharCode argument limit
	for (let at = 0; at < bytes.length; at += 0x8000)
		binary += String.fromCharCode(
			...bytes.subarray(at, at + 0x8000),
		);
	return btoa(binary);
}

export async function digestHex(
	algorithm: string,
	data: BufferSource,
): Promise<string> {
	const digest = await crypto.subtle.digest(algorithm, data);
	return Array.from(new Uint8Array(digest), (b) => hex(b, 2)).join('');
}

async function chunked<T>(
	file: Blob,
	size: number,
	progress: Progress,
	each: (bytes: Uint8Array, offset: number) => T,
): Promise<T[]> {
	const parts: T[] = [];
	for (let at = 0; at < file.size; at += size) {
		const bytes = new Uint8Array(
			await file.slice(at, at + size).arrayBuffer(),
		);
		parts.push(each(bytes, at));
		progress(Math.min(1, (at + size) / file.size));
	}
	return parts;
}

const text = (parts: string[]) => new Blob(parts, { type: 'text/plain' });

const ROW_BYTES = [8, 16, 32];
const HASHES = ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'];

const always = () => true;
const isAudio = (identity: Identity) => identity.kind === 'audio';
const isVideo = (identity: Identity) => identity.kind === 'video';

const hasVideo = async (file: File) =>
	(await (await import('./video')).tracksOf(file)).video;
const hasAudio = async (file: File) =>
	(await (await import('./video')).tracksOf(file)).audio;

// shown to users verbatim
const PLAIN = /^[a-z0-9./-]+( [a-z0-9./-]+){0,2}$/;

/** Worker request: `index` into `ENTRIES`. */
export interface Job {
	index: number;
	id: string;
	file: File;
	identity: Identity;
	values: Values;
	ready: unknown;
}

/** Worker reply. */
export type Reply =
	{ progress: number } | { out: Blob } | { error: string; name: string };

// one kept between runs
let idle: Worker | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
const IDLE_FOR = 30_000;

/** Ends the kept worker and frees its wasm heaps. */
export function stopIdleWorker() {
	clearTimeout(idleTimer);
	idle?.terminate();
	idle = null;
}
// wasm heaps never shrink
const FRESH_AFTER = 64 << 20;

const buffersOf = (value: unknown): ArrayBuffer[] =>
	Object.values(value ?? {})
		.flat()
		.filter((part) => ArrayBuffer.isView(part))
		.map((view) => view.buffer as ArrayBuffer);

// abort terminates the worker
async function inWorker(
	index: number,
	file: File,
	identity: Identity,
	values: Values,
	progress: Progress,
	signal: AbortSignal,
): Promise<Blob> {
	const conversion = ENTRIES[index]!;
	const ready = await conversion.prepare?.(file);
	signal.throwIfAborted();
	const worker =
		idle ??
		new Worker(new URL('./convert.worker.ts', import.meta.url), {
			type: 'module',
		});
	clearTimeout(idleTimer);
	idle = null;
	const { promise, resolve, reject } = Promise.withResolvers<Blob>();
	const settle = (keep: boolean) => {
		signal.removeEventListener('abort', abort);
		worker.onmessage = worker.onerror = null;
		if (keep && !idle && file.size <= FRESH_AFTER) {
			idle = worker;
			idleTimer = setTimeout(stopIdleWorker, IDLE_FOR);
		} else worker.terminate();
	};
	const abort = () => {
		settle(false);
		reject(signal.reason);
	};
	signal.addEventListener('abort', abort);
	worker.onmessage = ({ data }: MessageEvent<Reply>) => {
		if ('progress' in data) return progress(data.progress);
		settle('out' in data);
		if ('out' in data) return resolve(data.out);
		reject(
			Object.assign(new Error(data.error), {
				name: data.name,
			}),
		);
	};
	// fires on load failure
	worker.onerror = (event) => {
		event.preventDefault();
		settle(false);
		reject(new Error('conversion failed'));
	};
	const job: Job = {
		index,
		id: conversion.id,
		file,
		identity: { ...identity },
		values,
		ready,
	};
	try {
		worker.postMessage(job, buffersOf(ready));
	} catch {
		// audio buffers may refuse transfer
		worker.postMessage(job);
	}
	return promise;
}

// settles despite unstoppable engine
function stoppable(conversion: Conversion, index: number): Conversion {
	return {
		...conversion,
		async run(file, identity, values, progress, signal) {
			signal.throwIfAborted();
			const relay = (f: number) => {
				if (!signal.aborted) progress(f);
			};
			const work = !conversion.main?.(identity)
				? inWorker(
						index,
						file,
						identity,
						values,
						relay,
						signal,
					)
				: conversion.run(
						file,
						identity,
						values,
						relay,
						signal,
					);
			try {
				return await stopping(
					signal,
					() => undefined,
					work,
				);
			} catch (cause) {
				// wrapped errors hide aborts
				signal.throwIfAborted();
				throw cause;
			}
		},
	};
}

function plainErrors(conversion: Conversion): Conversion {
	return {
		...conversion,
		async run(file, identity, values, progress, signal) {
			try {
				return await conversion.run(
					file,
					identity,
					values,
					progress,
					signal,
				);
			} catch (cause) {
				if (
					cause instanceof Error &&
					PLAIN.test(cause.message)
				)
					throw cause;
				throw new Error('conversion failed', { cause });
			}
		},
	};
}

/** `prepare` results by the file the worker received. */
export const prepared = new WeakMap<Blob, unknown>();

interface Pcm {
	channels: Float32Array[];
	sampleRate: number;
	duration: number;
}

// web audio is main-thread only
async function decodeAudio(file: File): Promise<Pcm> {
	const ready = prepared.get(file) as Pcm | undefined;
	if (ready) return ready;
	const audio = await audioContext().decodeAudioData(
		await file.arrayBuffer(),
	);
	return {
		channels: channelsOf(audio),
		sampleRate: audio.sampleRate,
		duration: audio.duration,
	};
}

function mixDown(channels: Float32Array[]): Float32Array {
	if (channels.length === 1) return channels[0]!;
	const mono = new Float32Array(channels[0]!.length);
	for (const channel of channels)
		for (let i = 0; i < mono.length; i++)
			mono[i]! += channel[i]! / channels.length;
	return mono;
}

type Stop = [number, number, number];
// matplotlib magma samples
const MAGMA: Stop[] = [
	[0, 0, 4],
	[81, 18, 124],
	[183, 55, 121],
	[252, 137, 97],
	[252, 253, 191],
];
const GREY: Stop[] = [
	[0, 0, 0],
	[255, 255, 255],
];
const MAPS = [MAGMA, GREY];
const WINDOWS = [512, 1024, 2048, 4096];
const LOWEST_HZ = 20;
const LOG_TICKS = [20, 50, 100, 200, 500, 1e3, 2e3, 5e3, 1e4, 2e4];

function tickStep(span: number, count: number): number {
	const rough = span / count;
	const power = 10 ** Math.floor(Math.log10(rough));
	return [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
}

const round = (value: number) => Number(value.toPrecision(6));

function drawAxes(
	ctx: OffscreenCanvasRenderingContext2D,
	width: number,
	height: number,
	seconds: number,
	nyquist: number,
	yOf: (hz: number) => number,
	log: boolean,
) {
	const linear = tickStep(nyquist, 8);
	const hzTicks = log
		? LOG_TICKS.filter((hz) => hz < nyquist)
		: Array.from(
				{ length: Math.floor(nyquist / linear) },
				(_, i) => (i + 1) * linear,
			);
	ctx.font = '11px sans-serif';
	ctx.fillStyle = '#fff';
	ctx.shadowColor = '#000';
	ctx.shadowBlur = 3;
	ctx.textBaseline = 'middle';
	for (const hz of hzTicks) {
		const y = yOf(hz);
		// above the time labels
		if (y > height - 24) continue;
		ctx.fillRect(0, Math.round(y), 6, 1);
		ctx.fillText(
			hz >= 1e3 ? `${round(hz / 1e3)} kHz` : `${hz} Hz`,
			9,
			Math.max(8, y),
		);
	}
	const step = tickStep(seconds, 8);
	ctx.textBaseline = 'bottom';
	ctx.textAlign = 'center';
	for (let t = step; t < seconds; t += step) {
		const x = Math.round((t / seconds) * width);
		ctx.fillRect(x, height - 6, 1, 6);
		ctx.fillText(`${round(t)} s`, x, height - 8);
	}
}

function shade(stops: Stop[], t: number): Stop {
	const at = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
	const a = stops[Math.floor(at)]!;
	const b = stops[Math.floor(at) + 1]!;
	const f = at - Math.floor(at);
	return [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * f) as Stop;
}

const spectrogram: Conversion = {
	id: 'spectrogram',
	label: 'Spectrogram',
	ext: 'spectrogram.png',
	via: 'spectrogram',
	output: { mime: 'image/png' },
	accepts: isAudio,
	check: hasAudio,
	prepare: decodeAudio,
	settings: [
		{
			id: 'width',
			nerd: true,
			label: 'Width',
			type: 'number',
			min: 64,
			max: 4096,
			step: 64,
			initial: 1024,
			unit: 'px',
		},
		{
			id: 'height',
			nerd: true,
			label: 'Height',
			type: 'number',
			min: 64,
			max: 2048,
			step: 64,
			initial: 512,
			unit: 'px',
		},
		{
			id: 'scale',
			nerd: true,
			label: 'Scale',
			type: 'choice',
			items: ['Linear', 'Log'],
			initial: 1,
		},
		{
			id: 'axes',
			label: 'Axes',
			type: 'switch',
			initial: true,
			nerd: true,
		},
		{
			id: 'window',
			label: 'Window',
			type: 'choice',
			items: WINDOWS.map(String),
			initial: 2,
			nerd: true,
		},
		{
			id: 'range',
			label: 'Range',
			type: 'slider',
			min: 40,
			max: 140,
			step: 5,
			initial: 90,
			unit: 'dB',
			nerd: true,
		},
		{
			id: 'colours',
			label: 'Colours',
			type: 'choice',
			items: ['Magma', 'Grey'],
			initial: 0,
			nerd: true,
		},
	],
	async run(file, _identity, values, progress) {
		const audio = await decodeAudio(file);
		progress(0);
		const mono = mixDown(audio.channels);
		const size = WINDOWS[values['window'] as number]!;
		const half = size / 2;
		const width = values['width'] as number;
		const height = values['height'] as number;
		const range = values['range'] as number;
		const log = values['scale'] === 1;
		const stops = MAPS[values['colours'] as number]!;
		const nyquist = audio.sampleRate / 2;
		const hann = Float32Array.from(
			{ length: size },
			(_, i) =>
				0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
		);
		const yOf = (hz: number) =>
			(1 -
				(log
					? Math.log(hz / LOWEST_HZ) /
						Math.log(nyquist / LOWEST_HZ)
					: hz / nyquist)) *
			(height - 1);
		const bins = Int32Array.from({ length: height }, (_, y) => {
			const up = 1 - y / (height - 1);
			const hz = log
				? LOWEST_HZ * (nyquist / LOWEST_HZ) ** up
				: nyquist * up;
			return Math.min(
				half - 1,
				Math.round((hz / nyquist) * half),
			);
		});
		const picture = new ImageData(width, height);
		const frame = new Float32Array(size);
		const span = Math.max(0, mono.length - size);
		for (let x = 0; x < width; x++) {
			const start = Math.floor(
				(x / Math.max(1, width - 1)) * span,
			);
			frame.fill(0);
			for (
				let i = 0;
				i < size && start + i < mono.length;
				i++
			)
				frame[i] = mono[start + i]! * hann[i]!;
			const magnitudes = fftMagnitudes(frame);
			for (let y = 0; y < height; y++) {
				// hann gain 1/2, one-sided
				const level = magnitudes[bins[y]!]! * 4;
				const db = 20 * Math.log10(level + 1e-12);
				const [r, g, b] = shade(
					stops,
					(db + range) / range,
				);
				const at = (y * width + x) * 4;
				picture.data[at] = r;
				picture.data[at + 1] = g;
				picture.data[at + 2] = b;
				picture.data[at + 3] = 255;
			}
			if (x % 16 === 15) progress(x / width);
		}
		const canvas = new OffscreenCanvas(width, height);
		const ctx = canvas.getContext('2d')!;
		ctx.putImageData(picture, 0, 0);
		if (values['axes'])
			drawAxes(
				ctx,
				width,
				height,
				audio.duration,
				nyquist,
				yOf,
				log,
			);
		return png(canvas);
	},
};

const QUALITY: Setting = {
	id: 'quality',
	label: 'Quality',
	type: 'choice',
	items: ['Small', 'Balanced', 'High'],
	initial: 1,
};
// mediabunny named levels
const AUDIO_LEVELS = [0.25, 0.5, 0.75];

function audio(
	id: AudioTarget,
	label: string,
	mime: string,
	lossy: boolean,
): Conversion {
	return {
		id,
		label,
		ext: id,
		output: { mime, lossy },
		accepts: (identity) =>
			(isAudio(identity) || isVideo(identity)) &&
			identity.mime !== mime,
		check: hasAudio,
		settings: [
			...(lossy ? [QUALITY] : []),
			{
				id: 'channels',
				label: 'Channels',
				type: 'choice',
				items: ['Keep', 'Mono'],
				initial: 0,
				nerd: true,
			},
		],
		presets: lossy ? QUALITY_PRESETS : undefined,
		async run(file, _identity, values, progress, signal) {
			const { convertAudio } = await import('./video');
			return convertAudio(
				file,
				id,
				AUDIO_LEVELS[
					(values['quality'] as number) ?? 1
				]!,
				values['channels'] === 1,
				progress,
				signal,
			);
		},
	};
}

const waveform: Conversion = {
	id: 'waveform',
	label: 'Waveform',
	ext: 'waveform.png',
	via: 'waveform',
	output: { mime: 'image/png' },
	accepts: isAudio,
	check: hasAudio,
	prepare: decodeAudio,
	settings: [
		{
			id: 'width',
			nerd: true,
			label: 'Width',
			type: 'number',
			min: 64,
			max: 4096,
			step: 64,
			initial: 1024,
			unit: 'px',
		},
		{
			id: 'height',
			nerd: true,
			label: 'Height',
			type: 'number',
			min: 32,
			max: 2048,
			step: 32,
			initial: 256,
			unit: 'px',
		},
	],
	async run(file, _identity, values, progress) {
		const audio = await decodeAudio(file);
		progress(0.5);
		const width = values['width'] as number;
		const height = values['height'] as number;
		const canvas = new OffscreenCanvas(width, height);
		const ctx = canvas.getContext('2d')!;
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, width, height);
		ctx.fillStyle = '#000';
		drawWaveform(
			// context types share fillRect
			ctx as unknown as CanvasRenderingContext2D,
			extractPeaks(audio.channels, width),
			width,
			height,
		);
		return png(canvas);
	},
};

const waveformSvg: Conversion = {
	...waveform,
	id: 'waveform-svg',
	label: 'Waveform SVG',
	ext: 'svg',
	output: { mime: 'image/svg+xml' },
	async run(file, _identity, values, progress) {
		const [audio, { waveformSvg }] = await Promise.all([
			decodeAudio(file),
			import('./media-audio'),
		]);
		progress(0.5);
		const width = values['width'] as number;
		return new Blob(
			[
				waveformSvg(
					extractPeaks(audio.channels, width),
					width,
					values['height'] as number,
				),
			],
			{ type: 'image/svg+xml' },
		);
	},
};

const cover: Conversion = {
	id: 'cover',
	label: 'Cover art',
	ext: 'jpg',
	accepts: isAudio,
	check: async (file) =>
		!!(await (await import('./video')).coverOf(file)),
	settings: [],
	async run(file) {
		const found = await (await import('./video')).coverOf(file);
		if (!found) throw new Error('no cover art');
		return found;
	},
};

// browser-decodable stills
const PICTURES = [
	'image/png',
	'image/jpeg',
	'image/webp',
	'image/gif',
	'image/bmp',
	'image/avif',
];

const sound: Conversion = {
	id: 'sound',
	label: 'Sound',
	ext: 'wav',
	output: { mime: 'audio/wav' },
	waterfall: always,
	accepts: (identity) => PICTURES.includes(identity.mime),
	settings: [
		{
			id: 'seconds',
			nerd: true,
			label: 'Duration',
			type: 'number',
			min: 1,
			max: 120,
			step: 1,
			initial: 5,
			unit: 's',
		},
		{
			id: 'scale',
			nerd: true,
			label: 'Scale',
			type: 'choice',
			items: ['Linear', 'Log'],
			initial: 1,
		},
	],
	async run(file, _identity, values, progress) {
		const [bitmap, { sonify }] = await Promise.all([
			createImageBitmap(file),
			import('./media-audio'),
		]);
		// one column per hop at most
		const width = Math.min(bitmap.width, 4096);
		const height = Math.min(bitmap.height, 2048);
		const ctx = new OffscreenCanvas(width, height).getContext(
			'2d',
		)!;
		ctx.drawImage(bitmap, 0, 0, width, height);
		bitmap.close();
		const rate = 48000;
		const samples = sonify(
			ctx.getImageData(0, 0, width, height),
			{
				seconds: values['seconds'] as number,
				rate,
				log: values['scale'] === 1,
				lowest: LOWEST_HZ,
				range: 90,
			},
			progress,
		);
		return new Blob([encodeWav([samples], rate)], {
			type: 'audio/wav',
		});
	},
};

const FRAME_WIDTH: Setting = {
	id: 'width',
	nerd: true,
	label: 'Width',
	type: 'number',
	min: 64,
	max: 3840,
	step: 16,
	initial: 480,
	unit: 'px',
};
const FRAME_COUNT: Setting = {
	id: 'count',
	label: 'Frames',
	type: 'number',
	min: 1,
	max: 240,
	step: 1,
	initial: 12,
};
const GIF_RATES = [5, 10, 15, 25];

const gif: Conversion = {
	id: 'gif',
	label: 'GIF',
	ext: 'gif',
	output: { mime: 'image/gif', lossy: true, animated: true },
	accepts: isVideo,
	check: hasVideo,
	settings: [
		FRAME_WIDTH,
		{
			id: 'fps',
			label: 'Frame rate',
			type: 'choice',
			items: GIF_RATES.map(String),
			initial: 1,
		},
		{
			id: 'colours',
			label: 'Colours',
			type: 'slider',
			min: 2,
			max: 256,
			step: 2,
			initial: 256,
			nerd: true,
		},
	],
	// fps is GIF_RATES index
	presets: compression(
		{ width: 480, fps: 1 },
		{ width: 360, fps: 1 },
		{ width: 240, fps: 0 },
	),
	async run(file, _identity, values, progress) {
		const [{ videoFrames }, { AnimatedGifEncoder }] =
			await Promise.all([
				import('./video'),
				import('delphitools-v2/lib/gif'),
			]);
		const { width, height, count, interval, frames } =
			await videoFrames(file, values['width'] as number, {
				fps: GIF_RATES[values['fps'] as number]!,
			});
		const ctx = new OffscreenCanvas(width, height).getContext(
			'2d',
			{ willReadFrequently: true },
		)!;
		const encoder = new AnimatedGifEncoder(
			width,
			height,
			values['colours'] as number,
		);
		let done = 0;
		for await (const frame of frames) {
			ctx.drawImage(frame, 0, 0);
			encoder.addFrame(
				ctx.getImageData(0, 0, width, height).data,
				interval * 1000,
			);
			progress(++done / count);
		}
		return new Blob([encoder.finish()], { type: 'image/gif' });
	},
};

const frames: Conversion = {
	id: 'frames',
	label: 'Frames',
	ext: 'frames.zip',
	output: { mime: 'application/zip' },
	accepts: isVideo,
	check: hasVideo,
	settings: [FRAME_COUNT, FRAME_WIDTH],
	async run(file, _identity, values, progress) {
		const { videoFrames } = await import('./video');
		const { width, height, count, frames } = await videoFrames(
			file,
			values['width'] as number,
			{ count: values['count'] as number },
		);
		const canvas = new OffscreenCanvas(width, height);
		const ctx = canvas.getContext('2d')!;
		async function* drawn() {
			for await (const frame of frames) {
				ctx.drawImage(frame, 0, 0);
				yield canvas;
			}
		}
		return pngFrames(drawn(), count, progress);
	},
};

const sheet: Conversion = {
	id: 'sheet',
	label: 'Contact sheet',
	ext: 'sheet.png',
	via: 'contact sheet',
	output: { mime: 'image/png' },
	accepts: isVideo,
	check: hasVideo,
	settings: [
		FRAME_COUNT,
		{
			id: 'columns',
			nerd: true,
			label: 'Columns',
			type: 'number',
			min: 1,
			max: 12,
			step: 1,
			initial: 4,
		},
		{ ...FRAME_WIDTH, initial: 320, max: 960, nerd: true },
	],
	async run(file, _identity, values, progress) {
		const { videoFrames } = await import('./video');
		const count = values['count'] as number;
		const columns = Math.min(count, values['columns'] as number);
		const { width, height, frames } = await videoFrames(
			file,
			values['width'] as number,
			{ count },
		);
		const canvas = new OffscreenCanvas(
			width * columns,
			height * Math.ceil(count / columns),
		);
		const ctx = canvas.getContext('2d')!;
		let at = 0;
		for await (const frame of frames) {
			ctx.drawImage(
				frame,
				(at % columns) * width,
				Math.floor(at / columns) * height,
			);
			progress(++at / count);
		}
		return png(canvas);
	},
};

const CODECS: Record<string, string> = {
	avc: 'H.264',
	hevc: 'HEVC',
	vp8: 'VP8',
	vp9: 'VP9',
	av1: 'AV1',
	prores: 'ProRes',
	aac: 'AAC',
	opus: 'Opus',
	mp3: 'MP3',
	vorbis: 'Vorbis',
	flac: 'FLAC',
	ac3: 'AC-3',
	eac3: 'E-AC-3',
};
const codecName = (codec: string) =>
	CODECS[codec] ??
	(codec.startsWith('pcm') ? 'PCM' : codec.toUpperCase());
// film vmaf 87–91/92–96/95–98
const VIDEO_LEVELS: Partial<Record<VideoCodec, number[]>> = {
	avc: [0.44, 0.6, 0.76],
	hevc: [0.44, 0.6, 0.76],
	vp9: [0.6, 0.8, 1],
	av1: [0.6, 0.8, 1],
};

// short side in pixels
const RESOLUTIONS = [0, 480, 720, 1080, 1440, 2160];
const MIB = 1 << 20;

function video(
	container: Container,
	label: string,
	mime: string,
	codecs: VideoCodec[],
): Conversion {
	return {
		id: container,
		label,
		ext: container,
		output: { mime, lossy: true },
		// re-encode changes codec
		accepts: isVideo,
		// webcodecs encodes off-thread already
		main: always,
		check: hasVideo,
		bounds: async (file) => {
			const { width = 0, height = 0 } = await (
				await import('./video')
			).tracksOf(file);
			const short = Math.min(width, height);
			return {
				limit: {
					max: Math.max(
						1,
						Math.ceil(file.size / MIB),
					),
				},
				// indices below source size
				resolution: {
					max: Math.max(
						0,
						RESOLUTIONS.filter(
							(r) => r < short,
						).length - 1,
					),
				},
			};
		},
		settings: [
			{
				id: 'codec',
				label: 'Codec',
				type: 'choice',
				items: [...codecs.map(codecName), 'Copy'],
				initial: 0,
				nerd: true,
			},
			{ ...QUALITY, offWhen: 'fit' },
			{
				id: 'resolution',
				label: 'Resolution',
				type: 'choice',
				items: RESOLUTIONS.map((r) =>
					r ? `${r}p` : 'Keep',
				),
				initial: 0,
			},
			{
				id: 'fit',
				label: 'Fit size',
				type: 'switch',
				initial: false,
			},
			{
				id: 'limit',
				label: 'Size limit',
				nerd: true,
				type: 'number',
				min: 1,
				max: 4096,
				step: 1,
				initial: 25,
				unit: 'MB',
				onWhen: 'fit',
			},
		],
		// 720p grew screen recordings
		presets: compression(
			{ quality: 2, resolution: 0, fit: false },
			{ quality: 1, resolution: 0, fit: false },
			{ quality: 0, resolution: 0, fit: false },
		),
		async run(file, _identity, values, progress, signal) {
			const { convertVideo } = await import('./video');
			const codec = codecs[values['codec'] as number];
			return convertVideo(
				file,
				container,
				// chosen first, then fallbacks
				codec
					? [
							codec,
							...codecs.filter(
								(c) =>
									c !==
									codec,
							),
						]
					: 'copy',
				{
					quality: VIDEO_LEVELS[
						codec ?? codecs[0]!
					]![values['quality'] as number]!,
					shortSide:
						RESOLUTIONS[
							values[
								'resolution'
							] as number
						] || undefined,
					bytes: values['fit']
						? (values['limit'] as number) *
							MIB
						: undefined,
				},
				progress,
				signal,
			);
		},
	};
}

function animation(
	container: 'mp4' | 'webm',
	label: string,
	mime: string,
	codecs: VideoCodec[],
): Conversion {
	return {
		id: container,
		label,
		ext: container,
		output: { mime, lossy: true },
		firstOnly: true,
		accepts: (identity) =>
			animatable(identity) && 'ImageDecoder' in globalThis,
		check: isAnimated,
		settings: [QUALITY],
		presets: QUALITY_PRESETS,
		async run(file, identity, values, progress) {
			const { animationToVideo } = await import('./video');
			return animationToVideo(
				file,
				identity.mime,
				container,
				codecs,
				VIDEO_LEVELS[codecs[0]!]![
					values['quality'] as number
				]!,
				progress,
			);
		},
	};
}

const hexDump: Conversion = {
	id: 'hex',
	label: 'Hex dump',
	ext: 'hex.txt',
	output: { mime: 'text/plain' },
	waterfall: always,
	accepts: always,
	settings: [
		{
			id: 'row',
			label: 'Bytes per row',
			type: 'choice',
			items: ROW_BYTES.map(String),
			initial: 1,
			nerd: true,
		},
	],
	async run(file, _identity, values, progress) {
		const perRow = ROW_BYTES[values['row'] as number]!;
		// multiple of row lengths
		return text(
			await chunked(
				file,
				1 << 16,
				progress,
				(bytes, offset) =>
					hexLines(bytes, offset, perRow),
			),
		);
	},
};

const base64: Conversion = {
	id: 'base64',
	label: 'Base64',
	ext: 'base64.txt',
	output: { mime: 'text/plain' },
	waterfall: always,
	accepts: always,
	settings: [
		{
			id: 'uri',
			nerd: true,
			label: 'Data URI',
			type: 'switch',
			initial: false,
		},
	],
	async run(file, identity, values, progress) {
		const parts = await chunked(
			file,
			3 << 16,
			progress,
			base64Chunk,
		);
		if (values['uri'])
			parts.unshift(`data:${identity.mime};base64,`);
		return text(parts);
	},
};

const checksums: Conversion = {
	id: 'checksums',
	label: 'Checksums',
	ext: 'checksums.txt',
	output: { mime: 'text/plain' },
	inspection: true,
	accepts: always,
	settings: [],
	async run(file, _identity, _values, progress) {
		const data = await file.arrayBuffer();
		// digests run off-thread, uninterruptible
		let done = 0;
		return text(
			await Promise.all(
				HASHES.map(async (algorithm) => {
					const line = `${algorithm}  ${await digestHex(algorithm, data)}\n`;
					progress(++done / HASHES.length);
					return line;
				}),
			),
		);
	},
};

const strings: Conversion = {
	id: 'strings',
	label: 'Strings',
	ext: 'strings.txt',
	output: { mime: 'text/plain' },
	waterfall: always,
	accepts: always,
	settings: [
		{
			id: 'min',
			nerd: true,
			label: 'Minimum length',
			type: 'number',
			min: 2,
			max: 64,
			step: 1,
			initial: 4,
		},
	],
	async run(file, _identity, values, progress) {
		const min = values['min'] as number;
		const state = { run: '' };
		const parts = await chunked(file, 1 << 20, progress, (bytes) =>
			printableRuns(bytes, min, state),
		);
		if (state.run.length >= min) parts.push(`${state.run}\n`);
		return text(parts);
	},
};

const nonEmpty = (file: File) => Promise.resolve(file.size > 0);

const png = (canvas: OffscreenCanvas) =>
	canvas.convertToBlob({ type: 'image/png' });

function enlarged(picture: ImageData, cell: number): OffscreenCanvas {
	const small = new OffscreenCanvas(picture.width, picture.height);
	small.getContext('2d')!.putImageData(picture, 0, 0);
	const canvas = new OffscreenCanvas(
		picture.width * cell,
		picture.height * cell,
	);
	const ctx = canvas.getContext('2d')!;
	ctx.imageSmoothingEnabled = false;
	ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
	return canvas;
}

const BLOCKS = [256, 1024, 4096, 16384];
const MOST_BLOCKS = 256 * 256;

const entropyMap: Conversion = {
	id: 'entropy',
	label: 'Entropy map',
	ext: 'entropy.png',
	output: { mime: 'image/png' },
	waterfall: always,
	accepts: always,
	check: nonEmpty,
	settings: [
		{
			id: 'block',
			nerd: true,
			label: 'Block size',
			type: 'choice',
			items: ['256 B', '1 KB', '4 KB', '16 KB'],
			initial: 1,
		},
	],
	// larger blocks, no sampling
	async run(file, _identity, values, progress) {
		const block = blockSize(
			file.size,
			BLOCKS[values['block'] as number]!,
			MOST_BLOCKS,
		);
		const parts = await chunked(
			file,
			Math.max(block, 1 << 20),
			progress,
			(bytes) => blockEntropies(bytes, block),
		);
		const blocks = parts.flatMap((part) => [...part]);
		// near square map
		const columns = Math.min(
			256,
			Math.ceil(Math.sqrt(blocks.length)),
		);
		const picture = new ImageData(
			columns,
			Math.ceil(blocks.length / columns),
		);
		blocks.forEach((bits, i) => {
			picture.data.set(
				[...shade(MAGMA, bits / 8), 255],
				i * 4,
			);
		});
		return png(
			enlarged(
				picture,
				Math.min(
					64,
					Math.max(1, Math.floor(1024 / columns)),
				),
			),
		);
	},
};

const histogram: Conversion = {
	id: 'histogram',
	label: 'Byte histogram',
	ext: 'histogram.png',
	output: { mime: 'image/png' },
	waterfall: always,
	accepts: always,
	check: nonEmpty,
	settings: [
		{
			id: 'scale',
			nerd: true,
			label: 'Scale',
			type: 'choice',
			items: ['Linear', 'Log'],
			initial: 0,
		},
	],
	async run(file, _identity, values, progress) {
		const counts = new Float64Array(256);
		await chunked(file, 1 << 20, progress, (bytes) => {
			for (const byte of bytes) counts[byte]!++;
		});
		const log = values['scale'] === 1;
		const most = Math.max(...counts);
		const width = 512;
		const height = 256;
		const canvas = new OffscreenCanvas(width, height);
		const ctx = canvas.getContext('2d')!;
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, width, height);
		ctx.fillStyle = '#000';
		counts.forEach((count, byte) => {
			const bar = Math.round(
				(log
					? Math.log1p(count) / Math.log1p(most)
					: count / most) * height,
			);
			ctx.fillRect(byte * 2, height - bar, 2, bar);
		});
		return png(canvas);
	},
};

const MOST_ROWS = 4096;

const greyscale: Conversion = {
	id: 'greyscale',
	label: 'Greyscale image',
	ext: 'grey.png',
	output: { mime: 'image/png' },
	waterfall: always,
	accepts: always,
	check: nonEmpty,
	settings: [
		{
			id: 'width',
			nerd: true,
			label: 'Width',
			type: 'number',
			min: 16,
			max: 4096,
			step: 16,
			initial: 256,
			unit: 'px',
		},
	],
	// row cap samples evenly
	async run(file, _identity, values, progress) {
		const width = values['width'] as number;
		const rows = Math.min(MOST_ROWS, Math.ceil(file.size / width));
		const step = Math.max(1, file.size / (width * rows));
		const picture = new ImageData(width, rows);
		let pixel = 0;
		await chunked(file, 1 << 20, progress, (bytes, at) => {
			for (
				let offset = Math.floor(pixel * step) - at;
				offset < bytes.length && pixel < width * rows;
				offset = Math.floor(++pixel * step) - at
			) {
				const p = pixel * 4;
				picture.data.fill(bytes[offset]!, p, p + 3);
				picture.data[p + 3] = 255;
			}
		});
		return png(enlarged(picture, 1));
	},
};

const PCM_RATES = [8000, 22050, 44100, 48000];

const pcm: Conversion = {
	id: 'pcm',
	label: 'Raw audio',
	ext: 'raw.wav',
	output: { mime: 'audio/wav' },
	waterfall: always,
	accepts: always,
	// a slice, no work
	main: always,
	check: nonEmpty,
	settings: [
		{
			id: 'rate',
			nerd: true,
			label: 'Sample rate',
			type: 'choice',
			items: PCM_RATES.map(String),
			initial: 2,
		},
		{
			id: 'bits',
			nerd: true,
			label: 'Bit depth',
			type: 'choice',
			items: ['8-bit', '16-bit'],
			initial: 0,
		},
	],
	// the bytes are the samples
	run(file, _identity, values) {
		const bits = values['bits'] === 1 ? 16 : 8;
		const align = bits / 8;
		// riff sizes are 32-bit
		const bytes = Math.min(file.size, 2 ** 32 - 64);
		const data = bytes - (bytes % align);
		return Promise.resolve(
			new Blob(
				[
					wavHeader(
						data,
						PCM_RATES[
							values['rate'] as number
						]!,
						1,
						bits,
					),
					file.slice(0, data),
				],
				{ type: 'audio/wav' },
			),
		);
	},
};

// svg rasterises through <img>
const isSvg = (identity: Identity) => identity.mime === 'image/svg+xml';
// xml needs DOMParser
const isXml = (identity: Identity) => identity.mime.endsWith('/xml');

/** The registry as it runs inside the worker. */
export const ENTRIES: Conversion[] = [
	...[
		...IMAGE_CONVERSIONS.map((c) => ({ ...c, main: isSvg })),
		video('mp4', 'MP4', 'video/mp4', ['avc', 'hevc']),
		video('mov', 'MOV', 'video/quicktime', ['avc', 'hevc']),
		video('webm', 'WebM', 'video/webm', ['vp9', 'av1']),
		video('mkv', 'MKV', 'video/x-matroska', [
			'avc',
			'hevc',
			'vp9',
			'av1',
		]),
		gif,
		frames,
		sheet,
		audio('mp3', 'MP3', 'audio/mpeg', true),
		audio('m4a', 'M4A', 'audio/mp4', true),
		audio('ogg', 'Ogg Opus', 'audio/ogg', true),
		audio('flac', 'FLAC', 'audio/flac', false),
		audio('wav', 'WAV', 'audio/wav', false),
		spectrogram,
		waveform,
		waveformSvg,
		cover,
		sound,
		animation('mp4', 'MP4', 'video/mp4', ['avc', 'hevc']),
		animation('webm', 'WebM', 'video/webm', ['vp9', 'av1']),
	].map(plainErrors),
	...DOCUMENT_CONVERSIONS,
	...PDF_CONVERSIONS,
	...ARCHIVE_CONVERSIONS,
	...FONT_CONVERSIONS,
	hexDump,
	base64,
	checksums,
	strings,
	entropyMap,
	histogram,
	greyscale,
	...DATA_CONVERSIONS.map((c) => ({ ...c, main: isXml })),
	...MODEL_CONVERSIONS,
	pcm,
];

export const CONVERSIONS: Conversion[] = ENTRIES.map(stoppable);

const rank = (c: Conversion, identity: Identity) =>
	c.waterfall?.(identity)
		? 3
		: c.inspection
			? 2
			: c.output?.mime === identity.mime
				? 1
				: 0;

/** In offer order: conversions to another format in registry order (each area lists its own kind's targets first), then those that keep the format (a re-encode), then inspections, then waterfalls. */
export function conversionsFor(identity: Identity): Conversion[] {
	return CONVERSIONS.filter((c) => c.accepts(identity)).sort(
		(a, b) => rank(a, identity) - rank(b, identity),
	);
}

/** The conversions this file can go through: `accepts` on the identity, then each `check` on the bytes. A check that throws counts as false. */
export async function conversionsForFile(
	file: File,
	identity: Identity,
): Promise<Conversion[]> {
	const offered = conversionsFor(identity);
	const fits = await Promise.all(
		offered.map(async (c) => {
			try {
				return (
					(await c.check?.(file, identity)) ??
					true
				);
			} catch {
				return false;
			}
		}),
	);
	return offered.filter((_, i) => fits[i]);
}

const CHANNELS: Record<number, string> = { 1: 'mono', 2: 'stereo' };

function clock(seconds: number): string {
	const s = Math.round(seconds);
	const m = Math.floor(s / 60);
	const two = (n: number) => String(n).padStart(2, '0');
	return m < 60
		? `${m}:${two(s % 60)}`
		: `${Math.floor(m / 60)}:${two(m % 60)}:${two(s % 60)}`;
}

const SVG_SIZE =
	/<svg\b[^>]*?\bviewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i;

/**
 * Facts for the input card that libmagic's description lacks, for example ["1280 x 720", "0:08", "H.264", "AAC"].
 * Call after `identify`; for video and audio it reuses the track probe the checks run.
 */
export async function detailsFor(
	file: File,
	identity: Identity,
): Promise<string[]> {
	if (isSvg(identity)) {
		const size = SVG_SIZE.exec(await file.slice(0, 4096).text());
		return size
			? [`${round(+size[1]!)} x ${round(+size[2]!)}`]
			: [];
	}
	if (!isVideo(identity) && !isAudio(identity)) return [];
	const t = await (await import('./video')).tracksOf(file);
	return [
		t.video && t.width && t.height
			? `${t.width} x ${t.height}`
			: '',
		t.seconds ? clock(t.seconds) : '',
		t.video && t.videoCodec ? codecName(t.videoCodec) : '',
		t.audio && t.audioCodec ? codecName(t.audioCodec) : '',
		t.audio && t.sampleRate
			? `${round(t.sampleRate / 1000)} kHz`
			: '',
		t.audio && t.channels
			? (CHANNELS[t.channels] ?? `${t.channels} channels`)
			: '',
	].filter(Boolean);
}
