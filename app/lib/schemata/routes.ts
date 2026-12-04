import {
	CONVERSIONS,
	type Conversion,
	type Setting,
	type Values,
} from './convert';
import { ARCHIVES } from './format-names';
import { identityOf, kindOf, shortOf, type Identity } from './identify';
import { outputName, stopping } from './shared';

export const MAX_STEPS = 3;
const STEP = 1;
const LOSSY = 1.5;
// unlisted family changes
const JUMP = 2;
const JUMPS: Record<string, number> = {
	'video>image': 0.5,
	'video>audio': 0.5,
	'audio>image': 0.5,
	'font>image': 0.5,
	'model>image': 0.5,
	'image>document': 0.5,
	'document>text': 0.5,
	'text>document': 0.5,
	'data>document': 0.5,
};

const DATA = [
	'application/json',
	'application/yaml',
	'application/toml',
	'text/csv',
	'application/xml',
	'application/vnd.apache.parquet',
	'application/vnd.sqlite3',
	'application/sql',
];
const MEDIA = ['image', 'audio', 'video', 'font', 'model'];

function familyOf(mime: string): string {
	const top = mime.split('/')[0]!;
	if (MEDIA.includes(top)) return top;
	if (ARCHIVES.includes(mime)) return 'bundle';
	if (DATA.includes(mime)) return 'data';
	return mime === 'text/plain' ? 'text' : 'document';
}

const outOf = (step: Conversion) => step.output!.mime;

export function stepCost(from: string, step: Conversion): number {
	const a = familyOf(from);
	const b = familyOf(outOf(step));
	const jump = a === b ? 0 : (JUMPS[`${a}>${b}`] ?? JUMP);
	return (STEP + jump) * (step.output!.lossy ? LOSSY : 1);
}

/** A failure inside a route, with the step it happened in. */
export class StepError extends Error {
	constructor(
		readonly step: number,
		readonly stepLabel: string,
		cause: unknown,
	) {
		super(cause instanceof Error ? cause.message : String(cause), {
			cause,
		});
	}
}

interface Path {
	steps: Conversion[];
	/** input, then step outputs */
	mimes: string[];
	cost: number;
}

const chainable = (step: Conversion, identity: Identity) =>
	!!step.output && !step.inspection && !step.waterfall?.(identity);

const shorter = (a: Path, b: Path) =>
	a.steps.length - b.steps.length || a.cost - b.cost;

const prefix = (index: number) => `${index + 1}.`;

// earlier steps: nerd only
function routeSettings(steps: Conversion[]): Setting[] {
	const last = steps.length - 1;
	return steps.flatMap((step, i) =>
		step.settings.map((s) =>
			i === last
				? { ...s, group: step.label }
				: {
						...s,
						id: prefix(i) + s.id,
						offWhen:
							s.offWhen &&
							prefix(i) + s.offWhen,
						onWhen:
							s.onWhen &&
							prefix(i) + s.onWhen,
						nerd: true,
						group: step.label,
					},
		),
	);
}

function stepValues(
	step: Conversion,
	index: number,
	last: boolean,
	values: Values,
): Values {
	if (last) return values;
	return Object.fromEntries(
		step.settings.map((s) => [
			s.id,
			values[prefix(index) + s.id] ?? s.initial,
		]),
	);
}

function composite({ steps, mimes }: Path): Conversion {
	const [first] = steps as [Conversion];
	const last = steps.at(-1)!;
	return {
		id: `route:${steps.map((s) => s.id).join('+')}`,
		label: last.label,
		ext: last.ext,
		output: last.output,
		steps,
		accepts: first.accepts,
		check: first.check,
		bounds:
			first.bounds &&
			(async (file, identity) =>
				Object.fromEntries(
					Object.entries(
						await first.bounds!(
							file,
							identity,
						),
					).map(([id, bound]) => [
						prefix(0) + id,
						bound,
					]),
				)),
		settings: routeSettings(steps),
		presets: last.presets,
		async run(file, identity, values, progress, signal) {
			let input = file;
			let current = identity;
			for (const [i, step] of steps.entries()) {
				signal.throwIfAborted();
				let out: Blob;
				try {
					// later inputs exist only now
					if (
						i > 0 &&
						step.check &&
						!(await stopping(
							signal,
							() => undefined,
							step.check(
								input,
								current,
							),
						))
					)
						throw new Error(
							`step ${i + 1} unsupported`,
						);
					out = await step.run(
						input,
						current,
						stepValues(
							step,
							i,
							i === steps.length - 1,
							values,
						),
						(f) =>
							progress(
								(i + f) /
									steps.length,
							),
						signal,
					);
				} catch (cause) {
					signal.throwIfAborted();
					throw new StepError(
						i + 1,
						step.label,
						cause,
					);
				}
				input = new File(
					[out],
					outputName(file.name, step.ext),
					{
						type: out.type,
					},
				);
				current = identityOf(mimes[i + 1]!);
			}
			return input;
		},
	};
}

const outputKey = (c: Conversion) => (c.output ? outOf(c) : c.id);

/**
 * Routes of two or three conversions to the output types no direct conversion gives, the best one per type, cheapest first.
 * `direct` is what this file is offered; it starts every route.
 */
export function routesFor(
	identity: Identity,
	direct: Conversion[],
	registry: Conversion[] = CONVERSIONS,
): Conversion[] {
	const accepting = new Map<string, Conversion[]>();
	const from = (mime: string) => {
		let list = accepting.get(mime);
		if (!list) {
			const id = identityOf(mime);
			list = registry.filter((c) => c.accepts(id));
			accepting.set(mime, list);
		}
		return list;
	};
	const ids = new Set(registry.map((c) => c.id));
	const input = identity.mime;
	const given = new Set([input, ...direct.map(outputKey)]);
	const best = new Map<string, Path>();
	let paths: Path[] = direct
		.filter(
			(c) =>
				chainable(c, identity) &&
				familyOf(outOf(c)) !== 'bundle' &&
				outOf(c) !== input,
		)
		.map((c) => ({
			steps: [c],
			mimes: [input, outOf(c)],
			cost: stepCost(input, c),
		}));
	for (let length = 2; length <= MAX_STEPS; length++) {
		const next: Path[] = [];
		for (const path of paths) {
			const at = path.mimes.at(-1)!;
			const here = identityOf(at);
			const earlier = path.mimes.slice(0, -1).map(identityOf);
			const kinds = path.mimes.map(kindOf);
			const pixels = kinds.includes('image');
			const mute = kinds.some(
				(k) => k !== 'audio' && k !== 'video',
			);
			const moving = !!path.steps.at(-1)!.output!.animated;
			for (const step of from(at)) {
				if (!chainable(step, here) || step.firstOnly)
					continue;
				// variants checked by animation
				if (
					step.id.endsWith('-animated')
						? !moving
						: moving &&
							ids.has(
								`${step.id}-animated`,
							)
				)
					continue;
				const to = outOf(step);
				if (path.mimes.includes(to)) continue;
				// shortcut exists or refused
				if (earlier.some((id) => step.accepts(id)))
					continue;
				// pixels hold no text
				if (pixels && kindOf(to) === 'text') continue;
				// sound only from sound
				if (mute && kindOf(to) === 'audio') continue;
				const longer: Path = {
					steps: [...path.steps, step],
					mimes: [...path.mimes, to],
					cost: path.cost + stepCost(at, step),
				};
				// one file per step
				if (familyOf(to) === 'bundle') continue;
				const known = best.get(to);
				if (
					!given.has(to) &&
					(!known || shorter(longer, known) < 0)
				)
					best.set(to, longer);
				next.push(longer);
			}
		}
		paths = next;
	}
	return [...best.values()].sort(shorter).map(composite);
}

/** What a route goes through: each step's `via`, else its format, for example ["spectrogram"] or ["PNG"]. */
export const viaOf = (route: Conversion) =>
	(route.steps ?? []).slice(0, -1).map((s) => s.via ?? shortOf(outOf(s)));
