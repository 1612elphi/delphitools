import { NOX_REGULAR, NOX_THIN, NOX_WIDTH } from './nox';

export const NOCT = 0.95;
export const STOPS = [NOCT, 1.2, 1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22];
export const TELECONVERTERS = [1, 1.4, 2];
export const ZOOM_MIN = 18;
export const ZOOM_MAX = 400;
const ZOOM_MARKS = [18, 24, 35, 50, 70, 100, 135, 200, 300, 400];

interface Prime {
	id: string;
	name: string;
	focal: number;
	// mm: length, body radius, front ring radius
	length: number;
	radius: number;
	front: number;
	hood?: boolean;
}

const primes: Prime[] = [
	{
		id: 'gon',
		name: 'DELPHIGON',
		focal: 16,
		length: 88,
		radius: 37,
		front: 37,
		hood: true,
	},
	{
		id: 'flex',
		name: 'DELPHIFLEX',
		focal: 24,
		length: 96,
		radius: 39,
		front: 41,
	},
	{
		id: 'street',
		name: 'DELPHISTREET',
		focal: 35,
		length: 62,
		radius: 33,
		front: 33,
	},
	{
		id: 'nifty',
		name: 'DELPHINIFTY',
		focal: 50,
		length: 56,
		radius: 34,
		front: 34,
	},
	{
		id: 'bokeh',
		name: 'DELPHIBOKEH',
		focal: 85,
		length: 110,
		radius: 46,
		front: 48,
	},
];

export const ZOOM_ID = 'zoom';
const ZOOM_RADIUS = 38;
const ZOOM_LENGTH = 112;
const ZOOM_TRAVEL = 70;

export const lenses = [
	...primes.map(({ id, focal }) => ({
		id,
		focal: focal,
		title: String(focal),
	})),
	{ id: ZOOM_ID, focal: undefined, title: 'Zoom' },
];

// focal lengths are spaced by ratio along the zoom ring and the slider
export const zoomPosition = (focal: number) =>
	Math.log(focal / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN);

export const zoomFocal = (position: number) =>
	Math.round(ZOOM_MIN * (ZOOM_MAX / ZOOM_MIN) ** position);

type SectionKind =
	| 'front'
	| 'inner'
	| 'zoom'
	| 'distance'
	| 'focus'
	| 'name'
	| 'aperture'
	| 'tc'
	| 'mount';

// a..b along the axis from the front, r the radius
interface Section {
	kind: SectionKind;
	a: number;
	b: number;
	r: number;
}

const section = (
	kind: SectionKind,
	a: number,
	b: number,
	r: number,
): Section => ({ kind, a, b, r });

function zoomSections(e: number): Section[] {
	const r = ZOOM_RADIUS;
	return [
		section('front', 0, 10, r),
		...(e > 0.5 ? [section('inner', 10, 10 + e, r - 4)] : []),
		section('zoom', 10 + e, 34 + e, r),
		section('distance', 34 + e, 42 + e, r - 1),
		section('focus', 42 + e, 58 + e, r - 1),
		section('name', 58 + e, 76 + e, r),
		section('aperture', 76 + e, 90 + e, r - 2),
		section('tc', 90 + e, 104 + e, r),
		section('mount', 104 + e, ZOOM_LENGTH + e, 27),
	];
}

function primeSections({ length, radius: r, front, hood }: Prime): Section[] {
	const body = length - 8;
	const at = (share: number) => Math.round(body * share * 10) / 10;
	return [
		...(hood ? [] : [section('front', 0, at(0.12), front)]),
		section('distance', hood ? 10 : at(0.12), at(0.24), r),
		section('focus', at(0.24), at(0.5), r),
		section('name', at(0.5), at(0.76), r - 1),
		section('aperture', at(0.76), body, r - 2),
		section('mount', body, length, 27),
	];
}

export interface LensInput {
	lens: string;
	// of the lens itself, without the teleconverter
	focal: number;
	stop: number;
	tc: number;
	width: number;
	height: number;
	// between two stops while the ring is dragged
	ringPosition?: number;
}

export interface Engraving {
	id: string;
	text: string;
	transform: string;
	size: number;
	opacity: number;
	spacing: number;
	classes: string;
}

interface Box {
	left: number;
	top: number;
	width: number;
	height: number;
}

export interface Press extends Box {
	kind: 'focal' | 'tc';
	value: number;
}

export interface LensDrawing {
	name: string;
	ink: string;
	thin: string;
	accent: string;
	shade: string;
	engravings: Engraving[];
	presses: Press[];
	ring: Box & { stepPx: number; labels: { index: number; y: number }[] };
	nox?: { path: string; thin: string; box: Box };
}

// px; labels never get smaller than this
const MIN_TEXT = 10;

/** Side view, mount on the left. The scale fits the lens fully extended. */
export function drawLens(input: LensInput): LensDrawing {
	const { focal, stop, tc, width, height } = input;
	const prime = primes.find(({ id }) => id === input.lens);
	const zoom = !prime;
	const extension = zoom ? ZOOM_TRAVEL * zoomPosition(focal) : 0;
	const sections = prime ? primeSections(prime) : zoomSections(extension);
	const name = prime?.name ?? 'DELPHIZOOM';
	const spec = prime
		? `${prime.focal}mm 1:${NOCT}`
		: `${ZOOM_MIN}-${ZOOM_MAX}mm 1:${NOCT}`;
	const length = prime?.length ?? ZOOM_LENGTH + extension;
	const longest = prime?.length ?? ZOOM_LENGTH + ZOOM_TRAVEL;
	const hood = prime?.hood ?? false;
	const noct = stop === NOCT;

	const start = hood ? -8 : -2;
	const rMax = Math.max(hood ? 44 : 0, ...sections.map((s) => s.r));
	const k =
		Math.min(
			width / (longest + 3 - start),
			height / (2 * (rMax + 3)),
		) * 0.96;
	const centre = (start + length + 3) / 2;
	const X = (d: number) => +(width / 2 - (d - centre) * k).toFixed(2);
	const Y = (y: number) => +(height / 2 - y * k).toFixed(2);

	const ink: string[] = [];
	const thin: string[] = [];
	const accent: string[] = [];
	const shade: string[] = [];
	const engravings: Engraving[] = [];
	const presses: Press[] = [];
	let ring: LensDrawing['ring'] | undefined;
	let nox: LensDrawing['nox'];

	const line = (
		layer: string[],
		d1: number,
		y1: number,
		d2: number,
		y2: number,
	) => layer.push(`M${X(d1)} ${Y(y1)}L${X(d2)} ${Y(y2)}`);
	const rect = (d1: number, y1: number, d2: number, y2: number) =>
		ink.push(`M${X(d1)} ${Y(y1)}H${X(d2)}V${Y(y2)}H${X(d1)}Z`);
	const engrave = (
		id: string,
		text: string | number,
		d: number,
		y: number,
		options: {
			size: number;
			squash?: number;
			upright?: boolean;
			opacity?: number;
			spacing?: number;
			minimum?: number;
			classes?: string;
		},
	) =>
		engravings.push({
			id,
			text: String(text),
			transform: `translate(${X(d)} ${Y(y)}) scale(1 ${(options.squash ?? 1).toFixed(3)})${options.upright ? ' rotate(-90)' : ''}`,
			size: +Math.max(
				options.size * k,
				options.minimum ?? MIN_TEXT,
			).toFixed(2),
			opacity: +(options.opacity ?? 1).toFixed(3),
			spacing: +((options.spacing ?? 0) * k).toFixed(2),
			classes: options.classes ?? '',
		});
	const bandBox = (s: Section, top: number, tall: number): Box => ({
		left: X(s.b),
		top,
		width: X(s.a) - X(s.b),
		height: tall,
	});

	// marks on a cylinder: equal arcs, foreshortened towards the edges
	const around = (
		s: Section,
		values: number[],
		position: number,
		step: number,
	) =>
		values.flatMap((value, index) => {
			const angle = ((index - position) * step) / s.r;
			const squash = Math.cos(angle);
			return Math.abs(angle) < Math.PI / 2 && squash >= 0.22
				? [
						{
							value,
							index,
							squash,
							y:
								s.r *
								Math.sin(angle),
						},
					]
				: [];
		});
	const engraveMark = (
		id: string,
		mark: { value: number; squash: number; y: number },
		d: number,
		size: number,
		selected: boolean,
	) =>
		engrave(id, mark.value, d, mark.y, {
			size,
			squash: mark.squash,
			opacity: selected ? 1 : 0.55 + 0.45 * mark.squash,
			classes: selected ? 'is-selected' : '',
		});
	const ribs = (s: Section, from: number, to: number, pitch: number) => {
		const turn = pitch / s.r;
		for (
			let angle = -Math.PI / 2 + turn / 2;
			angle < Math.PI / 2;
			angle += turn
		) {
			const y = s.r * Math.sin(angle);
			line(thin, from, y, to, y);
		}
	};

	if (hood) {
		ink.push(
			`M${X(10)} ${Y(38)}L${X(-6)} ${Y(44)}L${X(-6)} ${Y(-44)}L${X(10)} ${Y(-38)}`,
		);
		thin.push(
			`M${X(-6)} ${Y(30)}Q${X(6)} ${Y(0)} ${X(-6)} ${Y(-30)}`,
		);
		line(thin, -6, 41, 8, 37.4);
		line(thin, -6, -41, 8, -37.4);
	}

	const draw: Record<SectionKind, (s: Section) => void> = {
		front(s) {
			for (const d of [
				s.a + 0.7,
				s.a + 1.4,
				s.a + 2.1,
				s.b - 1.2,
			])
				line(thin, d, s.r, d, -s.r);
		},
		inner(s) {
			line(thin, s.a + 1.5, s.r, s.a + 1.5, -s.r);
			line(thin, s.a, s.r - 1.2, s.b, s.r - 1.2);
			line(thin, s.a, -s.r + 1.2, s.b, -s.r + 1.2);
		},
		zoom(s) {
			const split = s.a + (s.b - s.a) * 0.55;
			ribs(s, s.a + 1, split - 0.8, 2.2);
			line(ink, split, s.r, split, -s.r);
			const size = Math.max(2.6, MIN_TEXT / k);
			const marks = around(
				s,
				ZOOM_MARKS,
				zoomPosition(focal) * (ZOOM_MARKS.length - 1),
				Math.max(5.2, size * 1.25),
			);
			for (const mark of marks) {
				engraveMark(
					`focal-${mark.value}`,
					mark,
					(split + s.b) / 2,
					size,
					mark.value === focal,
				);
				if (mark.squash <= 0.45) continue;
				const tall = size * k * mark.squash + 4;
				presses.push({
					kind: 'focal',
					value: mark.value,
					...bandBox(
						{ ...s, a: split },
						Y(mark.y) - tall / 2,
						tall,
					),
				});
			}
		},
		distance() {},
		focus(s) {
			ribs(s, s.a + 1, s.b - 1, 1.6);
		},
		name(s) {
			const band = s.b - s.a;
			const size = Math.min(
				band * 0.34,
				(s.r * 1.5) / (name.length * 0.66),
				4.6,
			);
			const specSize = Math.min(
				size * 0.62,
				(s.r * 1.4) / (spec.length * 0.6),
			);
			engrave('name', name, s.a + band * 0.3, 0, {
				size,
				upright: true,
				opacity: noct ? 0 : 1,
				spacing: size * 0.12,
				classes: 'is-fading is-name',
			});
			engrave('spec', spec, s.a + band * 0.64, 0, {
				size: specSize,
				upright: true,
				opacity: noct ? 0 : 1,
				minimum: MIN_TEXT * 0.85,
				classes: 'is-fading',
			});
			engrave('noct', `f/${NOCT}`, s.a + band * 0.78, 0, {
				size: Math.max(specSize, size * 0.7),
				upright: true,
				opacity: noct ? 1 : 0,
				classes: 'is-fading is-noct',
			});
			if (noct)
				nox = placeNox(
					s.a + band * 0.38,
					Math.min(
						band * 0.36,
						(s.r * 1.3) / (NOX_WIDTH / 100),
						Math.max(
							4.2,
							(MIN_TEXT * 1.7) / k,
						),
					),
				);
			for (const y of [s.r - 2.4, -s.r + 2.4])
				line(thin, s.a + 1, y, s.b - 1, y);
		},
		aperture(s) {
			const size = Math.max(2.5, MIN_TEXT / k);
			const step = Math.max(4.6, size * 1.25);
			const marks = around(
				s,
				STOPS,
				input.ringPosition ?? STOPS.indexOf(stop),
				step,
			);
			for (const mark of marks)
				engraveMark(
					`stop-${mark.value}`,
					mark,
					(s.a + s.b) / 2,
					size,
					mark.value === stop,
				);
			ring = {
				...bandBox(s, Y(s.r), Y(-s.r) - Y(s.r)),
				stepPx: step * k,
				labels: marks.map(({ index, y }) => ({
					index,
					y: Y(y),
				})),
			};
			for (let angle = -1.3; angle <= 1.3; angle += 0.26) {
				const y = s.r * Math.sin(angle);
				line(thin, s.b - 1.4, y, s.b - 0.4, y);
			}
		},
		tc(s) {
			const size = Math.max(2.2, (MIN_TEXT * 0.85) / k);
			const pitch = Math.max(5.5, size * 1.5);
			const middle = (s.a + s.b) / 2;
			const from = middle - 2;
			const to = middle + 2;
			const half = pitch + 3;
			const round = (2 * k).toFixed(2);
			const slot = `M${X(from)} ${Y(half - 2)}V${Y(2 - half)}A${round} ${round} 0 0 1 ${X(to)} ${Y(2 - half)}V${Y(half - 2)}A${round} ${round} 0 0 1 ${X(from)} ${Y(half - 2)}Z`;
			ink.push(slot);
			shade.push(slot);
			const at = (value: number) =>
				(1 - TELECONVERTERS.indexOf(value)) * pitch;
			const thumb = at(tc);
			rect(from + 0.5, thumb + 2.2, to - 0.5, thumb - 2.2);
			for (const o of [-0.9, 0, 0.9])
				line(
					accent,
					from + 1.1,
					thumb + o,
					to - 1.1,
					thumb + o,
				);
			const minimum = MIN_TEXT * 0.85;
			engrave('tc', 'TC', middle, half + size * 1.7, {
				size,
				minimum,
				classes: 'is-bold',
			});
			engrave(
				'tc-value',
				`${tc.toFixed(1)}×`,
				middle,
				-half - size * 1.7,
				{ size, minimum, classes: 'is-selected' },
			);
			for (const value of TELECONVERTERS)
				presses.push({
					kind: 'tc',
					value,
					...bandBox(
						s,
						Y(at(value)) - (pitch * k) / 2,
						pitch * k,
					),
				});
		},
		mount(s) {
			line(thin, s.a + 2, s.r, s.a + 2, -s.r);
			rect(s.b - 2.5, s.r, s.b, s.r - 5);
			rect(s.b - 2.5, 5 - s.r, s.b, -s.r);
			rect(s.b, 22, s.b + 1.2, -22);
			const r = k.toFixed(2);
			const across = (2 * k).toFixed(2);
			accent.push(
				`M${X(s.a + 4.4)} ${Y(s.r - 3)}m-${r} 0a${r} ${r} 0 1 0 ${across} 0a${r} ${r} 0 1 0 -${across} 0`,
			);
		},
	};
	for (const s of sections) {
		rect(s.a, s.r, s.b, -s.r);
		draw[s.kind](s);
	}

	// reads upwards, like the engraved name
	function placeNox(d: number, tall: number): LensDrawing['nox'] {
		const scale = tall / 100;
		const xs: number[] = [];
		const ys: number[] = [];
		const place = (path: string) =>
			path.replace(
				/(-?[\d.]+) (-?[\d.]+)/g,
				(_, u: string, v: string) => {
					const x = X(d + Number(v) * scale);
					const y = Y(Number(u) * scale);
					xs.push(x);
					ys.push(y);
					return `${x} ${y}`;
				},
			);
		const path = place(NOX_REGULAR);
		const thinPath = place(NOX_THIN);
		const left = Math.min(...xs) - 2;
		const top = Math.min(...ys) - 2;
		return {
			path,
			thin: thinPath,
			box: {
				left,
				top,
				width: Math.max(...xs) + 2 - left,
				height: Math.max(...ys) + 2 - top,
			},
		};
	}

	return {
		name,
		ink: ink.join(''),
		thin: thin.join(''),
		accent: accent.join(''),
		shade: shade.join(''),
		engravings,
		presses,
		ring: ring!,
		nox,
	};
}
