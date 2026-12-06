/** Unicode names and blocks from `/data/unicode-names.txt` (scripts/gen-unicode-names.mjs). */
export interface UnicodeNames {
	name(code: number): string | undefined;
	block(code: number): string | undefined;
}

const L = 'G GG N D DD R M B BB S SS  J JJ C K T P H'.split(' ');
const V = 'A AE YA YAE EO E YEO YE O WA WAE OE YO U WEO WE WI YU EU YI I'.split(
	' ',
);
const T =
	' G GG GS N NJ NH D L LG LM LB LS LT LP LH M B BS S SS NG J C K T P H'.split(
		' ',
	);

function hangul(code: number): string | undefined {
	const s = code - 0xac00;
	if (s < 0 || s >= 11172) return undefined;
	return `HANGUL SYLLABLE ${L[Math.floor(s / 588)]}${V[Math.floor((s % 588) / 28)]}${T[s % 28]}`;
}

type Range = [start: number, end: number, label: string];

function within(ranges: Range[], code: number): Range | undefined {
	let lo = 0;
	let hi = ranges.length - 1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		const range = ranges[mid]!;
		if (code < range[0]) hi = mid - 1;
		else if (code > range[1]) lo = mid + 1;
		else return range;
	}
	return undefined;
}

export function parseNames(text: string): UnicodeNames {
	const names = new Map<number, string>();
	const blocks: Range[] = [];
	const runs: Range[] = [];
	let code = -1;
	for (const line of text.split('\n')) {
		const head = line[0];
		if (!line || head === '#') continue;
		const semi = line.indexOf(';');
		if (head === 'B' || head === 'R') {
			const [start, end, label] = line.slice(1).split(';');
			(head === 'B' ? blocks : runs).push([
				parseInt(start!, 16),
				parseInt(end!, 16),
				label!,
			]);
			continue;
		}
		code += semi ? parseInt(line.slice(0, semi), 16) : 1;
		names.set(code, line.slice(semi + 1));
	}
	return {
		name: (code) => {
			const run = within(runs, code);
			return run
				? run[2] + code.toString(16).toUpperCase()
				: (names.get(code) ?? hangul(code));
		},
		block: (code) => within(blocks, code)?.[2],
	};
}

let loading: Promise<UnicodeNames | undefined> | undefined;

/** Fetched once; undefined when the fetch fails. */
export function loadNames(): Promise<UnicodeNames | undefined> {
	return (loading ??= fetch('/data/unicode-names.txt')
		.then((response) =>
			response.ok
				? response.text()
				: Promise.reject(
						new Error(response.statusText),
					),
		)
		.then(parseNames)
		.catch(() => undefined));
}
