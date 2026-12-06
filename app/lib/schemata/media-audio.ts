import { fft, type WaveformPeaks } from 'delphitools-v2/lib/audio-dsp';
import type { Progress } from './convert';

const fixed = (value: number) => Number(value.toFixed(2));

/** One filled outline, the maxima left to right then the minima back, on a white ground. */
export function waveformSvg(
	peaks: WaveformPeaks,
	width: number,
	height: number,
): string {
	const mid = height / 2;
	const columns = peaks.max.length;
	const step = width / columns;
	const top: string[] = [];
	const bottom: string[] = [];
	for (let x = 0; x < columns; x++) {
		const hi = fixed(mid - peaks.max[x]! * mid);
		// silent column: one pixel
		const lo = fixed(Math.max(hi + 1, mid - peaks.min[x]! * mid));
		const from = fixed(x * step);
		const to = fixed((x + 1) * step);
		top.push(`${from},${hi} ${to},${hi}`);
		bottom.unshift(`${to},${lo} ${from},${lo}`);
	}
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#fff"/><polygon fill="#000" points="${[...top, ...bottom].join(' ')}"/></svg>`;
}

export interface Scale {
	/** seconds of output */
	seconds: number;
	rate: number;
	log: boolean;
	/** lowest frequency of a log scale, Hz */
	lowest: number;
	/** dB from black to white */
	range: number;
}

const SIZE = 4096;
const HOP = SIZE / 4;

/**
 * Reads `picture` as a spectrogram (columns are time, the top row is the Nyquist frequency) and returns mono samples.
 * Each bin keeps one random phase that advances by its own frequency, so a steady tone stays one tone; no Griffin-Lim.
 */
export function sonify(
	picture: ImageData,
	scale: Scale,
	progress: Progress,
): Float32Array {
	const { width, height, data } = picture;
	const { seconds, rate, log, lowest, range } = scale;
	const nyquist = rate / 2;
	const length = Math.round(seconds * rate);
	const out = new Float32Array(length + SIZE);
	const half = SIZE / 2;
	const rowOf = Float64Array.from({ length: half }, (_, k) => {
		const hz = (k * rate) / SIZE;
		if (log && hz < lowest) return -1;
		const up = log
			? Math.log(hz / lowest) / Math.log(nyquist / lowest)
			: hz / nyquist;
		return (1 - up) * (height - 1);
	});
	const level = new Float32Array(width * height);
	for (let i = 0; i < level.length; i++) {
		const t =
			(0.2126 * data[i * 4]! +
				0.7152 * data[i * 4 + 1]! +
				0.0722 * data[i * 4 + 2]!) /
			255;
		level[i] = t > 0 ? 10 ** (((t - 1) * range) / 20) : 0;
	}
	const phase = Float64Array.from(
		{ length: half },
		() => Math.random() * 2 * Math.PI,
	);
	const hann = Float64Array.from(
		{ length: SIZE },
		(_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE),
	);
	const re = new Float64Array(SIZE);
	const im = new Float64Array(SIZE);
	const frames = Math.ceil(length / HOP) + 1;
	for (let f = 0; f < frames; f++) {
		const x = Math.min(
			width - 1,
			Math.round((f / Math.max(1, frames - 1)) * (width - 1)),
		);
		re.fill(0);
		im.fill(0);
		for (let k = 1; k < half; k++) {
			const row = rowOf[k]!;
			if (row < 0) continue;
			const y = Math.floor(row);
			const below = Math.min(height - 1, y + 1);
			const a = level[y * width + x]!;
			const b = level[below * width + x]!;
			const magnitude = a + (b - a) * (row - y);
			const angle =
				phase[k]! + (2 * Math.PI * k * f * HOP) / SIZE;
			re[k] = magnitude * Math.cos(angle);
			im[k] = magnitude * Math.sin(angle);
			re[SIZE - k] = re[k]!;
			im[SIZE - k] = -im[k]!;
		}
		fft(re, im, 1);
		const at = f * HOP - half;
		for (let i = 0; i < SIZE; i++)
			if (at + i >= 0) out[at + i]! += re[i]! * hann[i]!;
		if (f % 64 === 63) progress(f / frames);
	}
	const samples = out.subarray(0, length);
	let peak = 0;
	for (const v of samples) peak = Math.max(peak, Math.abs(v));
	if (peak > 0)
		for (let i = 0; i < length; i++) samples[i]! *= 0.9 / peak;
	return samples;
}
