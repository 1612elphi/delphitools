// band art in public/backdrops; pride- ids are flags that tile vertically
export const TAPES = [
	'benedict',
	'tilcayo',
	'digital',
	'flush',
	'scribble',
	'lakewood',
	'barman',
	'good-sandwich',
	'bad-sandwich',
	'newman',
	'dansom',
	'seafoam',
	'gripp',
	'silkmoth',
	'zephyr',
	'wirman',
	'tapdole',
	'mariana',
	'yu',
	'madeline',
	'faden',
	'murtaugh',
	'lorelei',
	'yefreitor',
	'barry',
	'birch',
	'cameron',
	'esquire',
	'believe',
	'dahlia',
	'pfleumer',
	'pride-rainbow',
	'pride-transgender',
	'pride-bisexual',
	'pride-non-binary',
	'pride-lesbian',
	'pride-pansexual',
	'pride-asexual',
	'pride-intersex',
	'pride-genderfluid',
	'pride-aromantic',
	'pride-agender',
	'pride-demisexual',
	'pride-queer',
	'pride-polyamory',
	'pride-demigirl',
	'pride-demiboy',
	'pride-transfem',
	'pride-transmasc',
] as const;

export type TapeId = (typeof TAPES)[number];

export const isTapeId = (id: unknown): id is TapeId =>
	(TAPES as readonly unknown[]).includes(id);

export const isFlag = (id: string): boolean => id.startsWith('pride-');

export const tapeSrc = (id: string): string => `/backdrops/${id}.webp`;
