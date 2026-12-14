import { getSetting } from 'delphitools-v2/lib/settings/store';

export type Sound = 'copy' | 'export' | 'done';

// hz per note
const NOTES: Record<Sound, number[]> = {
	copy: [1046],
	export: [784, 1046],
	done: [523, 659, 784],
};
const NOTE = 0.07;
const GAP = 0.085;
const PEAK = 0.06;

let context: AudioContext | null = null;

export function playSound(sound: Sound): void {
	if (!getSetting('a11y.sounds') || typeof AudioContext === 'undefined')
		return;
	context ??= new AudioContext();
	const ctx = context;
	if (ctx.state === 'suspended') void ctx.resume();
	const start = ctx.currentTime + 0.01;
	NOTES[sound].forEach((hz, i) => {
		const at = start + i * GAP;
		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		osc.frequency.value = hz;
		gain.gain.setValueAtTime(0, at);
		gain.gain.linearRampToValueAtTime(PEAK, at + 0.005);
		gain.gain.exponentialRampToValueAtTime(0.0001, at + NOTE);
		osc.connect(gain).connect(ctx.destination);
		osc.start(at);
		osc.stop(at + NOTE);
	});
}
