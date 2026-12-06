import { duration } from 'delphitools-v2/components/tools/jwt-decoder/anatomy';
import type { Block, X509 } from './x509';

export type Validity = 'valid' | 'expired' | 'early';

export interface Timing {
	state: Validity;
	/** Seconds to notBefore when early, else from or to notAfter. */
	seconds: number;
	/** Share of the validity period gone, 0 to 1. */
	used: number;
}

/** Where now sits in a certificate's validity; undefined for a request. */
export function validity(cert: X509, now: Date): Timing | undefined {
	if (!cert.notBefore || !cert.notAfter) return undefined;
	const at = now.getTime();
	const from = cert.notBefore.getTime();
	const to = cert.notAfter.getTime();
	const state: Validity =
		at >= to ? 'expired' : at < from ? 'early' : 'valid';
	const edge = state === 'early' ? from : to;
	return {
		state,
		seconds: Math.abs(edge - at) / 1000,
		used: Math.min(1, Math.max(0, (at - from) / (to - from || 1))),
	};
}

/** Whole days, or the largest unit under a day. */
export const remaining = (seconds: number): [string, string] =>
	seconds >= 86_400
		? [String(Math.floor(seconds / 86_400)), 'd']
		: duration(seconds);

export type Tone = 'frame' | 'body' | 'alt' | 'failed';

export interface Mark {
	text: string;
	tone?: Tone;
}

const FRAMED = /^(-----BEGIN [^-]+-----)([\s\S]*?)(-----END [^-]+-----)$/;

/** The typed text cut into runs: PEM frames, block bodies alternating, failed blocks, and the rest. */
export function marks(text: string, blocks: Block[]): Mark[] {
	const runs: Mark[] = [];
	const push = (piece: string, tone?: Tone) => {
		if (piece) runs.push({ text: piece, tone });
	};
	let at = 0;
	blocks.forEach((block, index) => {
		push(text.slice(at, block.start));
		const piece = text.slice(block.start, block.end);
		const body: Tone = block.error
			? 'failed'
			: index % 2
				? 'alt'
				: 'body';
		const framed = FRAMED.exec(piece);
		if (framed) {
			push(framed[1]!, 'frame');
			push(framed[2]!, body);
			push(framed[3]!, 'frame');
		} else push(piece, body);
		at = block.end;
	});
	push(text.slice(at));
	return runs;
}
