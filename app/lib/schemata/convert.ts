import {
	audioContext,
	channelsOf,
	drawWaveform,
	extractPeaks,
	fftMagnitudes,
} from 'delphitools-v2/lib/audio';
import type { VideoCodec } from 'mediabunny';
import { ARCHIVE_CONVERSIONS } from './archives';
import { DATA_CONVERSIONS } from './data';
import { printableRuns } from './data-text';
import { DOCUMENT_CONVERSIONS } from './documents';
import { FONT_CONVERSIONS } from './fonts';
import type { Identity } from './identify';
import { IMAGE_CONVERSIONS } from './images';
import { MODEL_CONVERSIONS } from './models';
import { PDF_CONVERSIONS } from './pdf';
import type { AudioTarget, Container } from './video';

interface SettingBase {
	id: string;
	label: string;
	/** shown in turbo nerd mode only */
	nerd?: boolean;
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
	| (SettingBase & { type: 'switch'; initial: boolean });

/** A choice is stored as its index. */
export type Values = Record<string, number | boolean>;
export type Progress = (fraction: number) => void;

export interface Conversion {
	id: string;
	label: string;
	/** output extension, no dot */
	ext: string;
	accepts: (identity: Identity) => boolean;
	settings: Setting[];
	run: (
		file: File,
		identity: Identity,
		values: Values,
		progress: Progress,
	) => Promise<Blob>;
}

export function initialValues(settings: Setting[]): Values {
	return Object.fromEntries(settings.map((s) => [s.id, s.initial]));
}

export function outputName(input: string, ext: string): string {
	const dot = input.lastIndexOf('.');
	return `${dot > 0 ? input.slice(0, dot) : input}.${ext}`;
}

export const breathe = () =>
	new Promise<void>((resolve) => setTimeout(resolve));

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

async function chunked(
	file: File,
	size: number,
	progress: Progress,
	each: (bytes: Uint8Array, offset: number) => string,
): Promise<string[]> {
	const parts: string[] = [];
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

async function decodeAudio(file: File): Promise<AudioBuffer> {
	return audioContext().decodeAudioData(await file.arrayBuffer());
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
	ext: 'png',
	accepts: isAudio,
	settings: [
		{
			id: 'width',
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
			label: 'Scale',
			type: 'choice',
			items: ['Linear', 'Log'],
			initial: 1,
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
	// ponytail: runs on the main thread; move to a worker when long files stall the page
	async run(file, _identity, values, progress) {
		const audio = await decodeAudio(file);
		progress(0);
		const mono = mixDown(channelsOf(audio));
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
				// hann peak: size/4
				const level =
					magnitudes[bins[y]!]! / (size / 4);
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
			if (x % 16 === 15) {
				progress(x / width);
				await breathe();
			}
		}
		const canvas = new OffscreenCanvas(width, height);
		canvas.getContext('2d')!.putImageData(picture, 0, 0);
		return canvas.convertToBlob({ type: 'image/png' });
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
		accepts: (identity) =>
			(isAudio(identity) || isVideo(identity)) &&
			identity.mime !== mime,
		settings: [
			...(lossy ? [QUALITY] : []),
			{
				id: 'channels',
				label: 'Channels',
				type: 'choice',
				items: ['Keep', 'Mono'],
				initial: 0,
			},
		],
		async run(file, _identity, values, progress) {
			const { convertAudio } = await import('./video');
			return convertAudio(
				file,
				id,
				AUDIO_LEVELS[
					(values['quality'] as number) ?? 1
				]!,
				values['channels'] === 1,
				progress,
			);
		},
	};
}

const waveform: Conversion = {
	id: 'waveform',
	label: 'Waveform',
	ext: 'png',
	accepts: isAudio,
	settings: [
		{
			id: 'width',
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
			extractPeaks(channelsOf(audio), width),
			width,
			height,
		);
		return canvas.convertToBlob({ type: 'image/png' });
	},
};

const FRAME_WIDTH: Setting = {
	id: 'width',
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
	accepts: isVideo,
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
	// ponytail: every frame is quantised on the main thread; a worker when long clips stall the page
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
			await breathe();
		}
		return new Blob([encoder.finish()], { type: 'image/gif' });
	},
};

const frames: Conversion = {
	id: 'frames',
	label: 'Frames',
	ext: 'frames.zip',
	accepts: isVideo,
	settings: [FRAME_COUNT, FRAME_WIDTH],
	async run(file, _identity, values, progress) {
		const [{ videoFrames }, { zipFiles }] = await Promise.all([
			import('./video'),
			import('delphitools-v2/lib/zip-files'),
		]);
		const count = values['count'] as number;
		const { width, height, frames } = await videoFrames(
			file,
			values['width'] as number,
			{ count },
		);
		const canvas = new OffscreenCanvas(width, height);
		const ctx = canvas.getContext('2d')!;
		const files = [];
		for await (const frame of frames) {
			ctx.drawImage(frame, 0, 0);
			files.push({
				name: `${String(files.length + 1).padStart(4, '0')}.png`,
				blob: await canvas.convertToBlob({
					type: 'image/png',
				}),
			});
			progress(files.length / count);
		}
		return zipFiles(files);
	},
};

const sheet: Conversion = {
	id: 'sheet',
	label: 'Contact sheet',
	ext: 'sheet.png',
	accepts: isVideo,
	settings: [
		FRAME_COUNT,
		{
			id: 'columns',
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
		return canvas.convertToBlob({ type: 'image/png' });
	},
};

const CODEC_NAMES: Partial<Record<VideoCodec, string>> = {
	avc: 'H.264',
	hevc: 'HEVC',
	vp9: 'VP9',
	av1: 'AV1',
};
// vmaf 91, 96, 98
const VIDEO_LEVELS: Partial<Record<VideoCodec, number[]>> = {
	avc: [0.44, 0.6, 0.76],
	hevc: [0.44, 0.6, 0.76],
	vp9: [0.6, 0.8, 1],
	av1: [0.6, 0.8, 1],
};

function video(
	container: Container,
	label: string,
	codecs: VideoCodec[],
): Conversion {
	return {
		id: container,
		label,
		ext: container,
		// re-encode changes codec
		accepts: isVideo,
		settings: [
			{
				id: 'codec',
				label: 'Codec',
				type: 'choice',
				items: [
					...codecs.map((c) => CODEC_NAMES[c]!),
					'Copy',
				],
				initial: 0,
			},
			QUALITY,
		],
		async run(file, _identity, values, progress) {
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
				VIDEO_LEVELS[codec ?? codecs[0]!]![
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
	accepts: always,
	settings: [
		{
			id: 'uri',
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
	accepts: always,
	settings: [],
	async run(file, _identity, _values, progress) {
		const data = await file.arrayBuffer();
		// digests run off-thread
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
	accepts: always,
	settings: [
		{
			id: 'min',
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

export const CONVERSIONS: Conversion[] = [
	...IMAGE_CONVERSIONS,
	video('mp4', 'MP4', ['avc', 'hevc']),
	video('mov', 'MOV', ['avc', 'hevc']),
	video('webm', 'WebM', ['vp9', 'av1']),
	video('mkv', 'MKV', ['avc', 'hevc', 'vp9', 'av1']),
	gif,
	frames,
	sheet,
	audio('mp3', 'MP3', 'audio/mpeg', true),
	audio('m4a', 'M4A', 'audio/x-m4a', true),
	audio('ogg', 'Ogg Opus', 'audio/ogg', true),
	audio('flac', 'FLAC', 'audio/flac', false),
	audio('wav', 'WAV', 'audio/x-wav', false),
	spectrogram,
	waveform,
	...DOCUMENT_CONVERSIONS,
	...PDF_CONVERSIONS,
	...DATA_CONVERSIONS,
	...ARCHIVE_CONVERSIONS,
	...FONT_CONVERSIONS,
	...MODEL_CONVERSIONS,
	hexDump,
	base64,
	checksums,
	strings,
];

export function conversionsFor(identity: Identity): Conversion[] {
	return CONVERSIONS.filter((c) => c.accepts(identity));
}
