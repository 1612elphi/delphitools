// chrome limits audio contexts
let sharedContext: AudioContext | null = null;

export function audioContext(): AudioContext {
	sharedContext ??= new AudioContext();
	return sharedContext;
}

export function channelsOf(buffer: AudioBuffer): Float32Array[] {
	return Array.from({ length: buffer.numberOfChannels }, (_, i) =>
		buffer.getChannelData(i),
	);
}

export interface WaveformPeaks {
	min: Float32Array;
	max: Float32Array;
}

export function extractPeaks(
	channels: Float32Array[],
	buckets: number,
): WaveformPeaks {
	const length = channels[0]?.length ?? 0;
	const min = new Float32Array(buckets);
	const max = new Float32Array(buckets);
	if (!length || buckets < 1) return { min, max };

	for (let b = 0; b < buckets; b++) {
		const from = Math.floor((b * length) / buckets);
		const to = Math.max(
			from + 1,
			Math.floor(((b + 1) * length) / buckets),
		);
		let lo = Infinity;
		let hi = -Infinity;
		for (const channel of channels) {
			for (let i = from; i < to; i++) {
				const v = channel[i]!;
				if (v < lo) lo = v;
				if (v > hi) hi = v;
			}
		}
		min[b] = lo;
		max[b] = hi;
	}
	return { min, max };
}

export function drawWaveform(
	ctx: CanvasRenderingContext2D,
	peaks: WaveformPeaks,
	width: number,
	height: number,
): void {
	const mid = height / 2;
	const columns = peaks.min.length;
	for (let x = 0; x < columns; x++) {
		const px = (x * width) / columns;
		const w = Math.max(1, width / columns);
		const top = mid - peaks.max[x]! * mid;
		const bottom = mid - peaks.min[x]! * mid;
		ctx.fillRect(px, top, w, Math.max(1, bottom - top));
	}
}

/** A 44-byte RIFF WAVE header for `bytes` of PCM; 8-bit is unsigned, 16-bit signed little-endian. */
export function wavHeader(
	bytes: number,
	rate: number,
	channels: number,
	bits: 8 | 16,
): DataView<ArrayBuffer> {
	const align = (channels * bits) / 8;
	const view = new DataView(new ArrayBuffer(44));
	const tag = (at: number, s: string) => {
		for (let i = 0; i < 4; i++)
			view.setUint8(at + i, s.charCodeAt(i));
	};
	tag(0, 'RIFF');
	view.setUint32(4, 36 + bytes, true);
	tag(8, 'WAVE');
	tag(12, 'fmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, channels, true);
	view.setUint32(24, rate, true);
	view.setUint32(28, rate * align, true);
	view.setUint16(32, align, true);
	view.setUint16(34, bits, true);
	tag(36, 'data');
	view.setUint32(40, bytes, true);
	return view;
}

export function encodeWav(
	channels: Float32Array[],
	sampleRate: number,
	gain = 1,
): Uint8Array<ArrayBuffer> {
	const channelCount = channels.length;
	const frames = channels[0]?.length ?? 0;
	const dataBytes = frames * channelCount * 2;
	const out = new Uint8Array(44 + dataBytes);
	out.set(
		new Uint8Array(
			wavHeader(dataBytes, sampleRate, channelCount, 16)
				.buffer,
		),
	);
	const view = new DataView(out.buffer);

	let offset = 44;
	for (let i = 0; i < frames; i++) {
		for (const channel of channels) {
			const s = Math.max(-1, Math.min(1, channel[i]! * gain));
			// fractional setInt16 is slow
			view.setInt16(
				offset,
				(s < 0 ? s * 0x8000 : s * 0x7fff) | 0,
				true,
			);
			offset += 2;
		}
	}
	return out;
}

/** In-place radix-2 FFT: `sign` -1 is forward, 1 is inverse without the 1/n scale. */
export function fft(re: Float64Array, im: Float64Array, sign: 1 | -1): void {
	const n = re.length;
	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) {
			[re[i], re[j]] = [re[j]!, re[i]!];
			[im[i], im[j]] = [im[j]!, im[i]!];
		}
	}
	for (let len = 2; len <= n; len <<= 1) {
		const angle = (sign * 2 * Math.PI) / len;
		const wRe = Math.cos(angle);
		const wIm = Math.sin(angle);
		for (let i = 0; i < n; i += len) {
			let cRe = 1;
			let cIm = 0;
			for (let j = 0; j < len / 2; j++) {
				const a = i + j;
				const b = a + len / 2;
				const tRe = re[b]! * cRe - im[b]! * cIm;
				const tIm = re[b]! * cIm + im[b]! * cRe;
				re[b] = re[a]! - tRe;
				im[b] = im[a]! - tIm;
				re[a] = re[a]! + tRe;
				im[a] = im[a]! + tIm;
				const next = cRe * wRe - cIm * wIm;
				cIm = cRe * wIm + cIm * wRe;
				cRe = next;
			}
		}
	}
}

export function fftMagnitudes(samples: Float32Array): Float32Array {
	const n = samples.length;
	if (n === 0 || (n & (n - 1)) !== 0)
		throw new Error('fft length must be a power of two');

	const re = Float64Array.from(samples);
	const im = new Float64Array(n);
	fft(re, im, -1);

	const magnitudes = new Float32Array(n / 2);
	for (let i = 0; i < n / 2; i++)
		magnitudes[i] = Math.hypot(re[i]!, im[i]!) / n;
	return magnitudes;
}
