import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import type { TOC } from '@ember/component/template-only';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { LinkTo } from '@ember/routing';
import type RouterService from '@ember/routing/router-service';
import { service } from '@ember/service';
import { registerDestructor } from '@ember/destroyable';
import type Owner from '@ember/owner';
import { modifier } from 'ember-modifier';
import gsap from 'gsap';
import CanonButton from 'delphicanon/components/canon-button';
import CanonDialog from 'delphicanon/components/canon-dialog';
import CanonDropZone from 'delphicanon/components/canon-drop-zone';
import press from 'delphicanon/modifiers/canon-press';
import CanonGrid from 'delphicanon/components/canon-grid';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonLoader from 'delphicanon/components/canon-loader';
import CanonNumberField from 'delphicanon/components/canon-number-field';
import CanonRow from 'delphicanon/components/canon-row';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import { oneOrZip } from 'delphitools-v2/lib/schemata/shared';
import CanonSlider from 'delphicanon/components/canon-slider';
import CanonStatus from 'delphicanon/components/canon-status';
import CanonSwitch from 'delphicanon/components/canon-switch';
import Backdrop from 'delphitools-v2/components/errata/backdrop';
import { IconSvg } from 'delphitools-v2/components/icon';
import { saveBlob } from 'delphitools-v2/lib/download';
import { copyFeedback } from 'delphitools-v2/lib/output-prefs';
import { reducedMotion } from 'delphitools-v2/lib/flow-hooks';
import { formatBytes } from 'delphitools-v2/lib/image-compress';
import { pinSvgSize } from 'delphitools-v2/lib/svg-size';
import { seeded } from 'delphitools-v2/lib/mask-shapes';
import { persistencePref } from 'delphitools-v2/lib/substrata/persistence-pref';
import {
	conversionsFor,
	conversionsForFile,
	detailsFor,
	digestHex,
	initialValues,
	isOff,
	outputName,
	stopIdleWorker,
	type Conversion,
	type Setting,
	type Values,
} from 'delphitools-v2/lib/schemata/convert';
import {
	identify,
	kindOf,
	type Identity,
	type Kind,
} from 'delphitools-v2/lib/schemata/identify';
import {
	routesFor,
	StepError,
	viaOf,
} from 'delphitools-v2/lib/schemata/routes';
import {
	contentsOf,
	treeOf,
	type TreeRow,
} from 'delphitools-v2/lib/schemata/archives';
import { ERRATA_MIME } from 'delphitools-v2/lib/schemata/polyglot';
import { safeSvg } from 'delphitools-v2/lib/schemata/svg-safe';
import { toolsForFile } from 'delphitools-v2/lib/omni';
import type { Tool } from 'delphitools-v2/lib/tools';
import type FlowService from 'delphitools-v2/services/flow';
import './schemata.css';

// long enough to read
const PREP_MS = 700;
const FILL_MS = 300;
const COPIED_MS = 1500;
const CANCELLED_MS = 1000;
// receipt printer cadence
const FEED_S = 0.1;
const FEEDS: [share: number, pause: number][] = [
	[0.19, 0.42],
	[0.4, 0.3],
	[0.58, 0.45],
	[0.81, 0.26],
	[1, 0],
];
const TOOTH = 8;
const RIP_S = 0.2;
const SKEW = 5;
const FALL_S = 0.42;
const RETRACT_S = 0.15;
// px per s squared
const GRAVITY = 5000;
const SCATTER_S = 0.25;
const SETTLE_S = 0.02;
const TILT_DEG = 13;
const DRIFT_PX = 18;
const HOP_PX = 5;
const FALL_MAX_S = 1.6;
// longest wait for checks
const HOLD_MS = 400;
const STOPS = ['pointerdown', 'keydown', 'wheel'] as const;
const SHIFT_PX = 520;
const PREVIEW_BYTES = 65536;
const RECENT = 4;
const MODES = ['Solo', 'Batch'];
const MODES_NORMAL = ['Convert', 'Compress'];
const MISMATCH = 'File extension is {ext} but the file is actually a {type}';
// rows rendered, rest counted
const SHOWN_ENTRIES = 200;
const turbo = persistencePref('schemata-turbo');
const SVG = 'image/svg+xml';
const MEDIA = new Set<Kind>(['image', 'audio', 'video']);

const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));
const is = (a: unknown, b: unknown) => a === b;
const whole = (value: number) => String(Math.round(value));
const message = (error: unknown) =>
	error instanceof Error ? error.message : String(error);
const duration = (ms: number) =>
	ms < 100 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
const WATERFALL_TIP =
	'Waterfall conversion: Shows raw bytes in a different representation. Kind of a cop out, if you ask me.';
const PHONE = '(width < 800px)';

interface SettingRow {
	id: string;
	label: string;
	/** step label, first row */
	heading?: string;
	type: Setting['type'];
	min: number;
	max: number;
	step: number;
	unit?: string;
	range?: string;
	items: string[];
	/** past this file's bound */
	disabled: number[];
	number: number;
	text: string;
	secret: boolean;
	required: boolean;
	on: boolean;
	off: boolean;
	ranged: boolean;
	readout: (value: number) => string;
}

interface View {
	file: File;
	url: string;
	preview: Kind;
	text: string;
	ext: string;
}

interface Cell {
	id: string;
	index: number;
	label: string;
	via: string;
	waterfall: boolean;
	selected: boolean;
}

interface Made {
	file: File;
	label: string;
}

interface ReportRow {
	label: string;
	value: string;
	copy?: string;
}

type Limits = Record<string, Record<string, { max: number }>>;

class Job {
	@tracked identity: Identity | null = null;
	offered?: Conversion[];
	@tracked state: 'waiting' | 'running' | 'done' | 'failed' = 'waiting';
	@tracked result = '';
	@tracked error = '';
	constructor(readonly file: File) {}
}

interface Entry extends TreeRow {
	bytes: string;
}

interface Kept {
	offered: Conversion[];
	batch: boolean;
	queue: Job[];
	file: File | null;
	identity: Identity | null;
	facts: string[];
	contents: Entry[];
	conversions: Conversion[];
	expanded: boolean;
	limits: Limits;
	selected: number;
	values: Values;
	input: View | null;
	output: View | null;
	recent: Made[];
}

// survive in-app navigation
const settingsFor = new Map<string, Values>();
const targetFor = new Map<string, string>();
const unsecret = (conversion: Conversion | undefined, values: Values) => ({
	...values,
	...initialValues(
		(conversion?.settings ?? []).filter(
			(s) => s.type === 'text' && s.secret,
		),
	),
});
const downloaded = new WeakSet<File>();
let kept: Kept | null = null;
// one fall per load
let fresh = false;
let falls = 0;

async function view(
	file: File,
	preview: Kind,
	mime = file.type,
): Promise<View> {
	let url = '';
	if (mime.split(';')[0]!.trim() === SVG) {
		// img needs type, size
		const pinned = pinSvgSize(await file.text());
		const safe = pinned === null ? null : safeSvg(pinned);
		// data urls: opaque origins
		if (safe === null) preview = 'binary';
		else
			url = `data:${SVG};charset=utf-8,${encodeURIComponent(safe)}`;
	} else if (MEDIA.has(preview))
		// content decides blob type
		url = URL.createObjectURL(new Blob([file], { type: mime }));
	return {
		file,
		url,
		preview,
		text:
			preview === 'text'
				? await file.slice(0, PREVIEW_BYTES).text()
				: '',
		ext: file.name.split('.').pop()?.toUpperCase() ?? '',
	};
}

const drop = (shown: View | null) => {
	if (shown?.url.startsWith('blob:')) URL.revokeObjectURL(shown.url);
};

// description after the label, then the facts, without repeats
const detailLine = (identity: Identity | null, facts: string[]) => {
	const description = identity?.description ?? '';
	const comma = description.indexOf(',');
	const parts = [
		comma < 0 ? '' : description.slice(comma + 1).trim(),
		...facts,
	].filter(Boolean);
	return [...new Set(parts)].join(', ');
};

async function limitsOf(
	file: File,
	identity: Identity,
	conversions: Conversion[],
): Promise<Limits> {
	const pairs = await Promise.all(
		conversions.map(async (c) => [
			c.id,
			(await c
				.bounds?.(file, identity)
				.catch(() => undefined)) ?? {},
		]),
	);
	return Object.fromEntries(pairs) as Limits;
}

interface Drop {
	el: HTMLElement;
	row: number;
	left: number;
	right: number;
	rise: number;
	release: number;
	land: number;
	settled: number;
	hops: number[];
	drift: number;
	tilt: number;
}

function fall(
	scroll: HTMLElement,
	grid: HTMLElement,
	seed: number,
	done: () => void,
): gsap.core.Timeline | null {
	scroll.scrollTop = 0;
	const frame = scroll.getBoundingClientRect();
	const view = Math.min(scroll.clientHeight, innerHeight - frame.top);
	const gap = parseFloat(getComputedStyle(grid).rowGap) || 0;
	const middle = (frame.left + frame.right) / 2;
	const cells = [...(grid.children as HTMLCollectionOf<HTMLElement>)]
		.map((el) => {
			const r = el.getBoundingClientRect();
			return {
				el,
				top: r.top - frame.top,
				bottom: r.bottom - frame.top,
				left: r.left,
				right: r.right,
			};
		})
		.filter((c) => c.top < view && c.bottom > 0);
	if (!cells.length) return null;
	const rows = [...new Set(cells.map((c) => Math.round(c.top)))].sort(
		(a, b) => b - a,
	);
	const pitch = cells[0]!.bottom - cells[0]!.top + gap;
	const widest = Math.max(...cells.map((c) => c.right - c.left));
	// tilted corners stay hidden
	const lift =
		Math.max(...cells.map((c) => c.bottom)) +
		(widest / 2) * Math.sin((TILT_DEG * Math.PI) / 180) +
		gap * 4;
	const next = seeded(seed);
	const drops: Drop[] = [];
	const ordered = cells
		.map((c) => ({ ...c, row: rows.indexOf(Math.round(c.top)) }))
		.sort((a, b) => a.row - b.row || a.left - b.left);
	for (const c of ordered) {
		const [jitter, height, tilt, drift, hop, twice] = [
			next(),
			next(),
			next(),
			next(),
			next(),
			next(),
		];
		const below = drops.filter(
			(d) =>
				d.row === c.row - 1 &&
				d.left < c.right &&
				c.left < d.right,
		);
		const rise = Math.max(
			lift + height * 0.8 * pitch,
			...below.map(
				(d) => d.rise + (0.5 + height * 0.3) * pitch,
			),
		);
		const time = Math.sqrt((2 * rise) / GRAVITY);
		const release = Math.max(
			jitter * SCATTER_S,
			...below.map((d) => d.release),
			...below.map((d) => d.settled + SETTLE_S - time),
		);
		const first = HOP_PX * (0.4 + hop);
		const hops = twice > 0.5 ? [first, first * 0.35] : [first];
		const land = release + time;
		const side = Math.sign((c.left + c.right) / 2 - middle) || 1;
		drops.push({
			el: c.el,
			row: c.row,
			left: c.left,
			right: c.right,
			rise,
			release,
			land,
			settled: hops.reduce(
				(at, h) =>
					at + 2 * Math.sqrt((2 * h) / GRAVITY),
				land,
			),
			hops,
			drift: side * (8 + drift * DRIFT_PX),
			tilt: (tilt - 0.5) * 2 * TILT_DEG,
		});
	}
	const timeline = gsap.timeline({ onComplete: done });
	for (const d of drops) {
		const time = d.land - d.release;
		timeline.fromTo(
			d.el,
			{ y: -d.rise, transformOrigin: '50% 100%' },
			{ y: 0, duration: time, ease: 'power2.in' },
			d.release,
		)
			.fromTo(
				d.el,
				{ x: d.drift, rotation: d.tilt },
				{
					x: 0,
					rotation: 0,
					duration: time,
					ease: 'power3.in',
				},
				d.release,
			)
			.fromTo(
				d.el,
				{ scaleY: 0.88 },
				{
					scaleY: 1,
					duration: 0.16,
					ease: 'back.out(3)',
					immediateRender: false,
				},
				d.land,
			);
		let at = d.land;
		for (const h of d.hops) {
			const half = Math.sqrt((2 * h) / GRAVITY);
			timeline.to(
				d.el,
				{ y: -h, duration: half, ease: 'power1.out' },
				at,
			).to(
				d.el,
				{ y: 0, duration: half, ease: 'power1.in' },
				at + half,
			);
			at += 2 * half;
		}
		for (const under of drops)
			if (
				under.row === d.row - 1 &&
				under.left < d.right &&
				d.left < under.right
			)
				timeline.fromTo(
					under.el,
					{ scaleY: 0.96 },
					{
						scaleY: 1,
						duration: 0.12,
						ease: 'power2.out',
						immediateRender: false,
					},
					d.land,
				);
	}
	const budget = Math.min(FALL_MAX_S, 0.85 + 0.12 * rows.length);
	timeline.timeScale(Math.max(1, timeline.duration() / budget));
	return timeline;
}

function reveal(scroll: HTMLElement) {
	const chosen = scroll
		.querySelector('[aria-checked="true"]')
		?.getBoundingClientRect();
	const frame = scroll.getBoundingClientRect();
	if (chosen && chosen.bottom > frame.bottom)
		scroll.scrollTop += chosen.bottom - frame.bottom;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
// lettering height in boxes
const PIXEL_PX = 14;
// delay per column
const BUILD_MS = 16;

const drawn = new Map<string, ReturnType<typeof inked>>();
const pixelsOf = (text: string) => {
	let found = drawn.get(text);
	if (!found) {
		found = inked(text);
		found.catch(() => drawn.delete(text));
		drawn.set(text, found);
	}
	return found;
};

// one box per pixel
async function inked(text: string) {
	const font = `700 ${PIXEL_PX}px "Open Sans Condensed"`;
	await document.fonts.load(font);
	const probe = new OffscreenCanvas(1, 1).getContext('2d')!;
	probe.font = font;
	const m = probe.measureText(text);
	const left = Math.ceil(m.actualBoundingBoxLeft);
	const cols = Math.max(1, left + Math.ceil(m.actualBoundingBoxRight));
	const top = Math.ceil(m.actualBoundingBoxAscent);
	const rows = Math.max(1, top + Math.ceil(m.actualBoundingBoxDescent));
	const ctx = new OffscreenCanvas(cols, rows).getContext('2d')!;
	ctx.font = font;
	ctx.fillText(text, left, top);
	const { data } = ctx.getImageData(0, 0, cols, rows);
	const cells: [number, number][] = [];
	for (let y = 0; y < rows; y++)
		for (let x = 0; x < cols; x++)
			if (data[(y * cols + x) * 4 + 3]! >= 128)
				cells.push([x, y]);
	return { cols, rows, cells };
}

const CELLS = '.sch-targets [data-target]';
const SETTINGS = '.sch-settings .sch-scroll > *';

// flip kept, grow new
async function reshuffle(change: () => void) {
	const before = new Map(
		[...document.querySelectorAll<HTMLElement>(CELLS)].map(
			(cell) => [
				cell.dataset['target']!,
				{ cell, box: cell.getBoundingClientRect() },
			],
		),
	);
	change();
	// glimmer renders next frame
	await new Promise(requestAnimationFrame);
	// reads before tween writes
	const after = [...document.querySelectorAll<HTMLElement>(CELLS)].map(
		(cell) => ({ cell, box: cell.getBoundingClientRect() }),
	);
	const kept = new Set<string>();
	let fresh = 0;
	for (const { cell, box } of after) {
		const id = cell.dataset['target']!;
		const was = before.get(id);
		if (was) {
			kept.add(id);
			gsap.from(cell, {
				x: was.box.left - box.left,
				y: was.box.top - box.top,
				duration: 0.4,
				ease: 'power3.out',
				clearProps: 'transform',
			});
		} else
			gsap.from(cell, {
				opacity: 0,
				scale: 0.6,
				duration: 0.3,
				delay: 0.15 + 0.02 * fresh++,
				ease: 'back.out(2)',
				clearProps: 'transform,opacity',
			});
	}
	for (const [id, { cell, box }] of before) {
		if (kept.has(id)) continue;
		const ghost = cell.cloneNode(true) as HTMLElement;
		Object.assign(ghost.style, {
			position: 'fixed',
			left: `${box.left}px`,
			top: `${box.top}px`,
			width: `${box.width}px`,
			height: `${box.height}px`,
			margin: '0',
			pointerEvents: 'none',
			zIndex: '5',
		});
		ghost.setAttribute('aria-hidden', 'true');
		// card keeps cell styles
		(cell.closest('.sch-targets') ?? document.body).append(ghost);
		gsap.to(ghost, {
			opacity: 0,
			scale: 0.6,
			duration: 0.25,
			ease: 'power2.in',
			onComplete: () => ghost.remove(),
		});
	}
	gsap.from(document.querySelectorAll(SETTINGS), {
		opacity: 0,
		y: 10,
		duration: 0.3,
		stagger: 0.03,
		ease: 'power2.out',
		clearProps: 'transform,opacity',
	});
}

const rise = (module: HTMLElement) => {
	if (reducedMotion()) return;
	gsap.from(module, {
		y: 12,
		opacity: 0,
		duration: 0.25,
		ease: 'power2.out',
		clearProps: 'transform,opacity',
	});
};

const Preview: TOC<{
	Args: {
		view: View;
		unshown: (event: Event) => void;
		enlarge?: () => void;
	};
}> = <template>
	{{#if (is @view.preview "image")}}
		{{#if @enlarge}}
			<button
				type="button"
				class="sch-enlarge"
				aria-label="Enlarge"
				{{on "click" @enlarge}}
			><img
					src={{@view.url}}
					alt={{@view.file.name}}
					{{on "error" @unshown}}
				/></button>
		{{else}}
			<img
				src={{@view.url}}
				alt={{@view.file.name}}
				{{on "error" @unshown}}
			/>
		{{/if}}
	{{else if (is @view.preview "audio")}}
		{{! template-lint-disable require-media-caption }}
		<audio
			controls
			src={{@view.url}}
			{{on "error" @unshown}}
		></audio>
	{{else if (is @view.preview "video")}}
		{{! template-lint-disable require-media-caption }}
		<video
			controls
			src={{@view.url}}
			{{on "error" @unshown}}
		></video>
	{{else if (is @view.preview "text")}}
		<pre tabindex="0">{{@view.text}}</pre>
	{{else}}
		<span class="sch-filetype">{{@view.ext}}</span>
	{{/if}}
</template>;

const AnyFile = <template><IconSvg @name="file" /></template>;
const Home = <template><IconSvg @name="home" /></template>;
const Clear = <template><IconSvg @name="x" /></template>;
const Bin = <template><IconSvg @name="trash-2" /></template>;
const Save = <template><IconSvg @name="download" /></template>;
const Copy = <template><IconSvg @name="copy" /></template>;

const Target: TOC<{
	Args: { cell: Cell; pick: (index: number) => void };
}> = <template>
	{{! icon is svg markup }}
	{{! template-lint-disable require-presentational-children }}
	<button
		type="button"
		role="radio"
		aria-checked={{if @cell.selected "true" "false"}}
		class="canon-button canon-button--segment sch-cell
			{{if @cell.selected 'canon-button--filled'}}
			{{if @cell.via 'is-routed'}}
			{{if @cell.waterfall 'canon-button--oversized'}}"
		aria-describedby={{if @cell.waterfall "sch-waterfall"}}
		data-target={{@cell.id}}
		{{press}}
		{{on "click" (fn @pick @cell.index)}}
	>
		{{#if @cell.waterfall}}
			<span
				class="canon-button-watermark"
				title={{WATERFALL_TIP}}
				aria-hidden="true"
			><IconSvg @name="waterfall" /></span>
		{{/if}}
		<span class="canon-button-title">{{@cell.label}}</span>
		{{#if @cell.via}}
			<span class="sch-via">{{@cell.via}}</span>
		{{/if}}
	</button>
</template>;

export default class SchemataShell extends Component {
	@service declare router: RouterService;
	@service declare flow: FlowService;

	@tracked file: File | null = null;
	@tracked identity: Identity | null = null;
	@tracked facts: string[] = [];
	@tracked contents: Entry[] = [];
	/** before normal mode filter */
	offered: Conversion[] = [];
	@tracked batch = false;
	@tracked queue: Job[] = [];
	@tracked opened: Job | null = null;
	@tracked openedView: View | null = null;
	@tracked openedFacts: string[] = [];
	#opens = 0;
	@tracked shut = new Set<string>();
	@tracked lightbox = false;
	@tracked conversions: Conversion[] = [];
	@tracked expanded = false;
	@tracked limits: Limits = {};
	@tracked selected = 0;
	@tracked values: Values = {};
	@tracked nerd = turbo.get();
	@tracked phase: 'idle' | 'prep' | 'run' | 'stopping' = 'idle';
	@tracked progress = 0;
	@tracked input: View | null = null;
	@tracked loading = false;
	@tracked output: View | null = null;
	@tracked recent: Made[] = [];
	@tracked report: ReportRow[] | null = null;
	@tracked sending = false;
	@tracked error = '';
	@tracked failure = '';
	@tracked ignored = 0;
	/** one word, announced politely */
	@tracked status = '';

	#ticket?: HTMLElement;
	#flashes = 0;
	#reported: File | null = null;
	#sending = false;
	#fromOutput = false;
	#loads = 0;
	#runs = 0;
	#abort: AbortController | null = null;
	#work: Promise<Blob> | null = null;
	#arrived = false;
	#torn = new Set<() => void>();
	#checked: Promise<unknown> = Promise.resolve();
	// secrets stay per file
	#ownValues = new Map<string, Values>();

	constructor(owner: Owner, args: object) {
		super(owner, args);
		if (kept) Object.assign(this, kept);
		kept = null;
		const unload = (event: BeforeUnloadEvent) => {
			if (
				this.recent.some(
					(made) => !downloaded.has(made.file),
				)
			)
				event.preventDefault();
		};
		window.addEventListener('beforeunload', unload);
		registerDestructor(this, () => {
			window.removeEventListener('beforeunload', unload);
			this.#runs++;
			this.#abort?.abort();
			stopIdleWorker();
			for (const stop of this.#torn) stop();
			const {
				offered,
				batch,
				queue,
				file,
				identity,
				facts,
				contents,
				conversions,
				expanded,
				limits,
				selected,
			} = this;
			const values = unsecret(this.conversion, this.values);
			const { input, output, recent } = this;
			kept = {
				offered,
				batch,
				queue,
				file,
				identity,
				facts,
				contents,
				conversions,
				expanded,
				limits,
				selected,
				values,
				input,
				output,
				recent,
			};
		});
	}

	get reportTitle() {
		return this.report && this.#reported ? 'Report' : 'Failed';
	}

	get conversion(): Conversion | undefined {
		return this.conversions[this.selected];
	}

	get cells(): Cell[] {
		const { identity } = this;
		return this.conversions.map((c, index) => ({
			id: c.id,
			index,
			label: c.label,
			via: c.steps ? `via ${viaOf(c).join(', ')}` : '',
			waterfall: !!identity && !!c.waterfall?.(identity),
			selected: index === this.selected,
		}));
	}

	// direct ones come first
	get direct() {
		return this.conversions.filter((c) => !c.steps).length;
	}

	get directCells() {
		return this.cells.slice(0, this.direct);
	}

	get routedCells() {
		return this.cells.slice(this.direct);
	}

	get collapsed() {
		return (
			!this.expanded &&
			this.conversions.length - this.direct > this.direct
		);
	}

	get routedShown() {
		return this.routedCells.length > 0 && !this.collapsed;
	}

	get details() {
		return detailLine(this.identity, this.facts);
	}

	get openedDetails() {
		return detailLine(
			this.opened?.identity ?? null,
			this.openedFacts,
		);
	}

	get openedSize() {
		return this.opened ? formatBytes(this.opened.file.size) : '';
	}

	@cached
	get openContents() {
		const open: Entry[] = [];
		let hidden = '';
		for (const row of this.contents) {
			if (hidden && row.path.startsWith(hidden)) continue;
			hidden =
				row.dir && this.shut.has(row.path)
					? `${row.path}/`
					: '';
			open.push(row);
		}
		return open;
	}

	get shownContents() {
		return this.openContents.slice(0, SHOWN_ENTRIES);
	}

	get moreContents() {
		const more = this.openContents.length - SHOWN_ENTRIES;
		return more > 0 ? `+${more}` : '';
	}

	fold = (path: string) => {
		const shut = new Set(this.shut);
		if (!shut.delete(path)) shut.add(path);
		this.shut = shut;
	};

	isShut = (path: string) => this.shut.has(path);

	enlarge = () => (this.lightbox = true);
	shrink = () => (this.lightbox = false);

	get also() {
		return this.identity?.also ?? [];
	}

	get errata() {
		const { identity } = this;
		return (
			identity?.mime === ERRATA_MIME ||
			this.also.some((part) => part.mime === ERRATA_MIME)
		);
	}

	get extension() {
		return this.identity?.extension
			? `.${this.identity.extension}`
			: '—';
	}

	get size() {
		return this.file ? formatBytes(this.file.size) : '';
	}

	get mismatch() {
		const { identity } = this;
		return identity
			? MISMATCH.replace(
					'{ext}',
					identity.extension.toUpperCase(),
				).replace('{type}', identity.short)
			: '';
	}

	get ignoredText() {
		return `${this.ignored} ignored`;
	}

	get bound(): Record<string, { max: number }> {
		return this.limits[this.conversion?.id ?? ''] ?? {};
	}

	/** normal mode only */
	get presets() {
		return this.nerd ? undefined : this.conversion?.presets;
	}

	get preset() {
		const index = this.values['preset'];
		return typeof index === 'number' ? index : 0;
	}

	/** values within this file's limits */
	get bounded(): Values {
		const { bound } = this;
		const settings = this.conversion?.settings ?? [];
		const values = {
			...this.values,
			...this.presets?.[this.preset]?.values,
		};
		return Object.fromEntries(
			Object.entries(values).map(([id, v]) => {
				const max = bound[id]?.max;
				if (
					typeof v !== 'number' ||
					max === undefined ||
					v <= max
				)
					return [id, v];
				const setting = settings.find(
					(s) => s.id === id,
				);
				// invalid choice: use initial
				return [
					id,
					setting?.type === 'choice'
						? setting.initial
						: max,
				];
			}),
		);
	}

	@cached
	get rows(): SettingRow[] {
		return this.settingRows(
			new Set(
				this.presets?.flatMap((p) =>
					Object.keys(p.values),
				),
			),
		);
	}

	get compressing() {
		return this.preset > 0;
	}

	@cached
	get levels() {
		return (this.presets ?? []).slice(1).map((p) => p.label);
	}

	get level() {
		return this.preset - 1;
	}

	setCompress = (index: number) =>
		this.setValue('preset', index && Math.max(1, this.preset));

	setLevel = (index: number) => this.setValue('preset', index + 1);

	settingRows(covered: Set<string>): SettingRow[] {
		const settings = (this.conversion?.settings ?? []).filter(
			(s) => (this.nerd || !s.nerd) && !covered.has(s.id),
		);
		const values = this.bounded;
		const grouped = new Set(settings.map((s) => s.group)).size > 1;
		return settings.map((s, i) => {
			const value = values[s.id];
			const ranged =
				s.type === 'slider' || s.type === 'number';
			const unit = ranged ? s.unit : undefined;
			const cap = this.bound[s.id]?.max;
			const max = ranged
				? Math.min(s.max, cap ?? s.max)
				: s.type === 'text'
					? s.max
					: 0;
			return {
				id: s.id,
				label: s.label,
				heading:
					grouped &&
					s.group !== settings[i - 1]?.group
						? s.group
						: undefined,
				type: s.type,
				ranged,
				min: ranged ? s.min : 0,
				max,
				step: ranged ? s.step : 1,
				unit,
				range: ranged ? `${s.min}–${max}` : undefined,
				items: s.type === 'choice' ? s.items : [],
				disabled:
					s.type === 'choice' && cap !== undefined
						? s.items
								.map(
									(
										_,
										i,
									) => i,
								)
								.filter(
									(i) =>
										i >
										cap,
								)
						: [],
				number: typeof value === 'number' ? value : 0,
				text: typeof value === 'string' ? value : '',
				secret: s.type === 'text' && !!s.secret,
				required: s.type === 'text' && !!s.required,
				on: value === true,
				off: isOff(s, this.values),
				readout: (v: number) =>
					unit ? `${whole(v)} ${unit}` : whole(v),
			};
		});
	}

	get bare() {
		return !!this.conversion && !this.rows.length && !this.presets;
	}

	get goal() {
		return !!this.presets || this.bare;
	}

	get idle() {
		return this.phase === 'idle';
	}

	get busy() {
		return !this.idle;
	}

	/** a required text setting is empty */
	get missing() {
		const { values } = this;
		return (this.conversion?.settings ?? []).some(
			(s) =>
				s.type === 'text' &&
				s.required === true &&
				!values[s.id] &&
				!isOff(s, values),
		);
	}

	get runDisabled() {
		return (
			!this.idle ||
			this.loading ||
			!this.conversion ||
			this.missing
		);
	}

	get copied() {
		return this.status === 'Copied';
	}

	get cancelled() {
		return this.idle && this.status === 'Cancelled';
	}

	get route() {
		const { identity, conversion } = this;
		const from = this.batch
			? [
					...new Set(
						this.queue.map(
							(job) =>
								job.identity
									?.short,
						),
					),
				].join('/')
			: identity?.short;
		if (!from || !conversion) return '';
		return [from, ...viaOf(conversion), conversion.label].join(
			' → ',
		);
	}

	get percent() {
		return `${Math.round(this.progress * 100)} %`;
	}

	get outputSize() {
		return this.output ? formatBytes(this.output.file.size) : '—';
	}

	get tools(): Tool[] {
		const file = this.output?.file;
		// suites lack hand-off
		return file
			? toolsForFile(file).filter((tool) => !tool.route)
			: [];
	}

	get isText() {
		return this.output?.preview === 'text';
	}

	load = async (file: File) => {
		const load = ++this.#loads;
		this.batch = false;
		fresh = true;
		this.reset();
		this.tear();
		// recent keeps it
		drop(this.output);
		this.output = null;
		this.error = '';
		this.failure = '';
		this.sending = false;
		this.file = file;
		this.loading = true;
		let shown: Promise<View | null> = Promise.resolve(null);
		try {
			const identity = await identify(file);
			if (load !== this.#loads) return;
			this.identity = identity;
			void detailsFor(file, identity).then(
				(facts) => {
					if (load === this.#loads)
						this.facts = facts;
				},
				() => undefined,
			);
			void contentsOf(file, identity).then((found) => {
				if (load === this.#loads)
					this.contents = treeOf(
						found.map(({ name, blob }) => ({
							name,
							size: blob.size,
						})),
					).map((row) => ({
						...row,
						bytes: formatBytes(row.size),
					}));
			});
			// unfiltered until checks finish
			this.offer(conversionsFor(identity));
			if (identity.kind !== 'binary')
				shown = view(
					file,
					identity.kind,
					identity.mime,
				);
			const loaded = Promise.all([
				shown,
				conversionsForFile(file, identity).then(
					async (fits) => {
						// registry only, no bytes
						const offered = [
							...fits,
							...routesFor(
								identity,
								fits,
							),
						];
						return [
							offered,
							fits.length,
							await limitsOf(
								file,
								identity,
								offered,
							),
						] as const;
					},
				),
			]);
			this.#checked = loaded.catch(() => undefined);
			const [input, [offered, direct, limits]] = await loaded;
			if (load !== this.#loads) {
				drop(input);
				return;
			}
			this.input = input;
			this.limits = limits;
			if (
				offered.length !== this.offered.length ||
				direct !== this.direct
			)
				this.offer(offered);
			this.loading = false;
		} catch (error) {
			void shown.then(
				(v) => v !== this.input && drop(v),
				() => undefined,
			);
			if (load !== this.#loads) return;
			this.loading = false;
			this.file = null;
			this.error = message(error);
		}
	};

	offer = (offered: Conversion[]) => {
		this.offered = offered;
		const identity = this.identity ?? this.queue[0]?.identity;
		const plain = offered.filter(
			(c) =>
				!c.inspection &&
				!(identity && c.waterfall?.(identity)) &&
				!c.steps?.some(
					(step) => step.via || step.inspection,
				),
		);
		// none plain: keep all
		const conversions =
			this.nerd || !plain.length ? offered : plain;
		const wanted = targetFor.get(this.identity?.mime ?? '');
		const id = conversions.some((c) => c.id === wanted)
			? wanted
			: this.conversion?.id;
		this.conversions = conversions;
		const index = Math.max(
			0,
			conversions.findIndex((c) => c.id === id),
		);
		if (index >= this.direct) this.expanded = true;
		this.pick(index);
	};

	expand = () => {
		this.expanded = true;
		// the pressed cell disappears
		requestAnimationFrame(() =>
			document
				.querySelector<HTMLElement>(
					'.sch-routed [role="radio"]',
				)
				?.focus(),
		);
	};

	files = (files: File[]) => {
		if (!files[0]) return;
		if (this.batch) {
			void this.enqueue(files);
			return;
		}
		void this.load(files[0]);
		this.ignored = files.length - 1;
	};

	dragOver = (event: DragEvent) => event.preventDefault();

	dropped = (event: DragEvent) => {
		// a drop zone inside already delivered this drop
		if (event.defaultPrevented) return;
		event.preventDefault();
		this.files(Array.from(event.dataTransfer?.files ?? []));
	};

	// solo's file joins the batch; the batch stays for the next switch back
	setMode = (index: number) => {
		const batch = index === 1;
		if (batch === this.batch) return;
		this.collapseJob();
		this.batch = batch;
		const { file } = this;
		if (batch)
			void this.enqueue(
				file &&
					!this.queue.some(
						(job) => job.file === file,
					)
					? [file]
					: [],
			);
		else if (file) void this.load(file);
		else {
			this.#loads++;
			this.reset();
			this.loading = false;
		}
	};

	enqueue = async (files: File[]) => {
		if (this.busy) return;
		const load = ++this.#loads;
		this.reset();
		this.tear();
		drop(this.output);
		this.output = null;
		this.error = '';
		this.failure = '';
		const queue = [
			...this.queue,
			...files.map((file) => new Job(file)),
		];
		this.queue = queue;
		this.loading = true;
		try {
			const offered = await Promise.all(
				queue.map(async (job) => {
					if (job.offered) return job.offered;
					try {
						job.identity ??= await identify(
							job.file,
						);
						const fits =
							await conversionsForFile(
								job.file,
								job.identity,
							);
						return (job.offered = [
							...fits,
							...routesFor(
								job.identity,
								fits,
							),
						]);
					} catch (error) {
						// unreadable files skip targets
						job.state = 'failed';
						job.result = '✕';
						job.error = message(error);
						return (job.offered =
							undefined);
					}
				}),
			);
			if (load !== this.#loads) return;
			const lists = offered.filter((list) => !!list);
			const [first = []] = lists;
			this.offer(
				first.filter((c) =>
					lists.every((list) =>
						list.some((o) => o.id === c.id),
					),
				),
			);
		} catch (error) {
			if (load === this.#loads) this.error = message(error);
		} finally {
			if (load === this.#loads) this.loading = false;
		}
	};

	remove = (job: Job) => {
		if (job === this.opened) this.collapseJob();
		const queue = this.queue.filter((queued) => queued !== job);
		if (queue.length === 0) {
			this.clear();
			return;
		}
		this.queue = queue;
		// offers are cached per job, so this only narrows the targets again
		void this.enqueue([]);
	};

	collapseJob = () => {
		this.#opens++;
		drop(this.openedView);
		this.openedView = null;
		this.openedFacts = [];
		this.opened = null;
	};

	toggleJob = async (job: Job) => {
		const reopen = this.opened !== job;
		this.collapseJob();
		if (!reopen) return;
		this.opened = job;
		const open = this.#opens;
		try {
			const identity = (job.identity ??= await identify(
				job.file,
			));
			const [shown, facts] = await Promise.all([
				identity.kind === 'image'
					? view(job.file, 'image', identity.mime)
					: null,
				detailsFor(job.file, identity).catch(() => []),
			]);
			if (open !== this.#opens) {
				drop(shown);
				return;
			}
			this.openedView = shown;
			this.openedFacts = facts;
		} catch {
			// unreadable files show what the row already has
		}
	};

	rowKey = (job: Job, event: KeyboardEvent) => {
		if (event.key !== 'Enter' && event.key !== ' ') return;
		event.preventDefault();
		void this.toggleJob(job);
	};

	// each mode clears only its own input
	clear = () => {
		this.collapseJob();
		this.#loads++;
		if (this.batch) this.queue = [];
		else this.file = null;
		this.reset();
		this.loading = false;
	};

	reset = () => {
		this.cancel();
		this.phase = 'idle';
		this.identity = null;
		this.facts = [];
		this.contents = [];
		this.shut = new Set();
		this.lightbox = false;
		this.conversions = [];
		this.offered = [];
		this.expanded = false;
		this.limits = {};
		this.ignored = 0;
		this.values = {};
		this.#ownValues.clear();
		drop(this.input);
		this.input = null;
	};

	pick = (index: number) => {
		this.selected = index;
		const { conversion } = this;
		if (!conversion) {
			this.values = {};
			return;
		}
		this.values =
			this.#ownValues.get(conversion.id) ??
			settingsFor.get(conversion.id) ??
			initialValues(conversion.settings);
	};

	choose = (index: number) => {
		// runs keep their target
		if (this.busy) return;
		this.failure = '';
		if (index === this.selected) return;
		this.pick(index);
		const { conversion, identity } = this;
		if (conversion && identity)
			targetFor.set(identity.mime, conversion.id);
	};

	setValue = (id: string, value: number | boolean | string) => {
		if (this.busy) return;
		this.values = { ...this.values, [id]: value };
		const { conversion } = this;
		if (!conversion) return;
		this.#ownValues.set(conversion.id, this.values);
		settingsFor.set(
			conversion.id,
			unsecret(conversion, this.values),
		);
	};

	typed = (id: string, event: Event) =>
		this.setValue(id, (event.target as HTMLInputElement).value);

	// before field drops text
	settle = (row: SettingRow, event: FocusEvent) => {
		const field = event.target as HTMLInputElement;
		if (field.getAttribute('role') !== 'spinbutton') return;
		if (!/^\s*[-+]?\d+\s*$/.test(field.value)) return;
		const typed = Number(field.value);
		this.setValue(
			row.id,
			Math.min(Math.max(typed, row.min), row.max),
		);
	};

	// typing replaces the value
	selectAll = (event: Event) => {
		const field = event.target;
		if (field instanceof HTMLInputElement) field.select();
	};

	setNerd = (on: boolean) => {
		turbo.set(on);
		const change = () => {
			this.nerd = on;
			if (this.idle) this.offer(this.offered);
		};
		if (reducedMotion()) change();
		else void reshuffle(change);
	};

	flash = async (word: string, ms: number) => {
		const at = ++this.#flashes;
		this.status = word;
		await wait(ms);
		if (at === this.#flashes) this.status = '';
	};

	cancel = () => {
		if (this.phase === 'stopping') return;
		const active = !this.idle;
		const stop = ++this.#runs;
		this.#abort?.abort();
		this.#abort = null;
		this.progress = 0;
		const work = this.#work;
		this.#work = null;
		if (active) void this.flash('Cancelled', CANCELLED_MS);
		if (!work) {
			this.phase = 'idle';
			return;
		}
		this.phase = 'stopping';
		const settle = () => {
			if (stop !== this.#runs || this.phase !== 'stopping')
				return;
			this.phase = 'idle';
			void this.flash('Cancelled', CANCELLED_MS);
		};
		work.then(settle, settle);
	};

	run = async () => {
		if (!this.idle) {
			this.cancel();
			return;
		}
		if (this.batch) {
			await this.runBatch();
			return;
		}
		const { file, identity, conversion } = this;
		if (!file || !identity || !conversion) return;
		const values = this.bounded;
		const token = ++this.#runs;
		const current = () => token === this.#runs;
		this.#abort = new AbortController();
		this.status = '';
		this.tear();
		drop(this.output);
		this.output = null;
		this.error = '';
		this.failure = '';
		this.progress = 0;
		this.phase = 'prep';
		const via = conversion.steps
			? [
					{
						label: 'Via',
						value: viaOf(conversion).join(
							' → ',
						),
					},
				]
			: [];
		// hold is not work
		const started = performance.now();
		let ended = 0;
		const took = () =>
			duration((ended || performance.now()) - started);
		try {
			const work = conversion.run(
				file,
				identity,
				values,
				(f) => {
					if (current()) this.progress = f;
				},
				this.#abort.signal,
			);
			this.#work = work;
			const stamp = () => {
				ended = performance.now();
			};
			// also avoids unhandled rejection
			work.then(stamp, stamp);
			await wait(PREP_MS);
			if (!current()) return;
			this.phase = 'run';
			const blob = await work;
			if (!current()) return;
			const time = took();
			this.progress = 1;
			await wait(FILL_MS);
			if (!current()) return;
			const made =
				blob instanceof File
					? blob
					: new File(
							[blob],
							outputName(
								file.name,
								conversion.ext,
							),
							{ type: blob.type },
						);
			const codecs = /codecs="([^"]*)"/.exec(blob.type)?.[1];
			const shown = await view(made, kindOf(made.type));
			if (!current()) {
				drop(shown);
				return;
			}
			this.show(shown);
			this.#arrived = true;
			const size = formatBytes(made.size);
			this.recent = [
				{
					file: made,
					label: `${conversion.label} · ${size} · ${made.name}`,
				},
				...this.recent,
			].slice(0, RECENT);
			const sha: ReportRow = {
				label: 'SHA-256 out',
				value: '…',
			};
			const report = [
				{ label: 'Input', value: file.name },
				{ label: 'Detected', value: identity.label },
				{ label: 'Target', value: conversion.label },
				...via,
				{ label: 'Output', value: made.name },
				// encoder can differ
				...(codecs
					? [{ label: 'Codecs', value: codecs }]
					: []),
				{
					label: 'Size in',
					value: formatBytes(file.size),
				},
				{ label: 'Size out', value: size },
				{ label: 'Time', value: time },
				sha,
			];
			this.report = report;
			this.#reported = made;
			void made
				.arrayBuffer()
				.then((bytes) => digestHex('SHA-256', bytes))
				.then((hex) => {
					if (this.report !== report) return;
					this.report = report.map((row) =>
						row === sha
							? {
									...row,
									value: `${hex.slice(0, 8)}…${hex.slice(-8)}`,
									copy: hex,
								}
							: row,
					);
				});
		} catch (error) {
			if (!current()) return;
			this.failure = message(error);
			this.report = [
				{ label: 'Input', value: file.name },
				{ label: 'Target', value: conversion.label },
				...via,
				...(error instanceof StepError
					? [
							{
								label: 'Step',
								value: `${error.step} · ${error.stepLabel}`,
							},
						]
					: []),
				{ label: 'Error', value: this.failure },
				{ label: 'Time', value: took() },
			];
			this.#reported = null;
		} finally {
			if (current()) {
				this.phase = 'idle';
				this.#abort = null;
				this.#work = null;
			}
		}
	};

	runBatch = async () => {
		const { queue, conversion } = this;
		if (!queue.length || !conversion) return;
		const values = this.bounded;
		const token = ++this.#runs;
		const current = () => token === this.#runs;
		const abort = new AbortController();
		this.#abort = abort;
		this.status = '';
		this.tear();
		drop(this.output);
		this.output = null;
		this.error = '';
		this.failure = '';
		this.progress = 0;
		this.phase = 'prep';
		for (const job of queue) {
			job.state = 'waiting';
			job.result = '';
			job.error = '';
		}
		const started = performance.now();
		const convert = async () => {
			const made: { name: string; blob: Blob }[] = [];
			for (const [i, job] of queue.entries()) {
				abort.signal.throwIfAborted();
				if (!job.identity) continue;
				job.state = 'running';
				job.result = '…';
				try {
					const blob = await conversion.run(
						job.file,
						job.identity,
						values,
						(f) => {
							if (current())
								this.progress =
									(i +
										f) /
									queue.length;
						},
						abort.signal,
					);
					made.push({
						name:
							blob instanceof File
								? blob.name
								: outputName(
										job
											.file
											.name,
										conversion.ext,
									),
						blob,
					});
					job.state = 'done';
					job.result = formatBytes(blob.size);
				} catch (error) {
					if (abort.signal.aborted) {
						job.state = 'waiting';
						job.result = '';
						throw error;
					}
					job.state = 'failed';
					job.result = '✕';
					job.error = message(error);
				}
			}
			if (!made.length) throw new Error('nothing converted');
			const zip = `schemata-${conversion.id}.zip`;
			const out = await oneOrZip(made, made[0]!.name);
			return out instanceof File
				? out
				: new File([out], zip, {
						type: 'application/zip',
					});
		};
		try {
			const work = convert();
			this.#work = work;
			// also avoids unhandled rejection
			work.catch(() => undefined);
			await wait(PREP_MS);
			if (!current()) return;
			this.phase = 'run';
			const zip = await work;
			if (!current()) return;
			const time = duration(performance.now() - started);
			this.progress = 1;
			await wait(FILL_MS);
			if (!current()) return;
			const shown = await view(zip, kindOf(zip.type));
			if (!current()) {
				drop(shown);
				return;
			}
			this.show(shown);
			this.#arrived = true;
			const size = formatBytes(zip.size);
			this.recent = [
				{
					file: zip,
					label: `${conversion.label} · ${size} · ${zip.name}`,
				},
				...this.recent,
			].slice(0, RECENT);
			const failed = queue.filter(
				(job) => job.state === 'failed',
			);
			this.report = [
				{ label: 'Files', value: String(queue.length) },
				{ label: 'Target', value: conversion.label },
				{
					label: 'Failed',
					value: String(failed.length),
				},
				{ label: 'Output', value: zip.name },
				{ label: 'Size out', value: size },
				{ label: 'Time', value: time },
			];
			this.#reported = zip;
		} catch (error) {
			if (!current()) return;
			this.failure = message(error);
			this.report = [
				{ label: 'Files', value: String(queue.length) },
				{ label: 'Target', value: conversion.label },
				{ label: 'Error', value: this.failure },
			];
			this.#reported = null;
		} finally {
			if (current()) {
				this.phase = 'idle';
				this.#abort = null;
				this.#work = null;
			}
		}
	};

	show = (shown: View) => {
		drop(this.output);
		this.output = shown;
		this.failure = '';
	};

	deliver = async (file: File) => {
		if (file !== this.#reported) this.tear();
		this.show(await view(file, kindOf(file.type)));
	};

	// tiff, jxl cannot show
	unshown = (event: Event) => {
		const { src } = event.target as HTMLImageElement;
		// stale elements still report
		if (this.output?.url === src)
			this.output = { ...this.output, preview: 'binary' };
		if (this.input?.url === src) {
			drop(this.input);
			this.input = null;
		}
	};

	download = () => {
		if (!this.output) return;
		downloaded.add(this.output.file);
		saveBlob(this.output.file, this.output.file.name);
	};

	copyOutput = async () => {
		if (!this.output) return;
		await this.write(await this.output.file.text());
	};

	copyRow = async (text: string) => {
		if ((await this.write(text)) && copyFeedback())
			void this.flash('Copied', COPIED_MS);
	};

	write = async (text: string) => {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// unfocused or insecure pages
			const active =
				document.activeElement as HTMLElement | null;
			const area = document.createElement('textarea');
			area.value = text;
			document.body.append(area);
			area.select();
			const done = document.execCommand('copy');
			area.remove();
			active?.focus();
			return done;
		}
	};

	reuse = () => {
		if (!this.output) return;
		// layout slides back
		this.#fromOutput = !this.sending;
		void this.load(this.output.file);
	};

	send = () => {
		this.tear();
		this.sending = true;
	};

	back = () => {
		this.sending = false;
	};

	handOff = (tool: Tool) => {
		if (!this.output) return;
		this.flow.handoff = { toolId: tool.id, file: this.output.file };
		this.router.transitionTo('tools.tool', tool.id);
	};

	tear = () => {
		const ticket = this.#ticket;
		if (!this.report) return;
		this.report = null;
		if (ticket && !reducedMotion()) this.rip(ticket);
	};

	// inert copies tear
	rip = (ticket: HTMLElement) => {
		const shell = ticket.closest('.sch-shell');
		const box = ticket.getBoundingClientRect();
		const line = ticket
			.querySelector('.sch-tear')
			?.getBoundingClientRect();
		const { width, height } = box;
		if (!shell || !height) return;
		const cut = Math.min(
			line ? (line.top + line.bottom) / 2 - box.top : height,
			height - TOOTH / 2,
		);
		const copy = () => {
			const paper = ticket.cloneNode(true) as HTMLElement;
			paper.classList.add('sch-torn');
			paper.inert = true;
			paper.setAttribute('aria-hidden', 'true');
			Object.assign(paper.style, {
				left: `${box.left}px`,
				top: `${box.top}px`,
				width: `${width}px`,
				height: `${height}px`,
			});
			shell.append(paper);
			return paper;
		};
		const edge = (floor: number) => {
			const points = [];
			for (
				let x = 0, k = 0;
				x < width + TOOTH;
				x += TOOTH, k++
			)
				points.push(
					`${Math.min(x, width)}px ${Math.min(cut + (k % 2 ? 1 : -1) * (TOOTH / 2), floor)}px`,
				);
			return points;
		};
		const piece = copy();
		const stub = copy();
		const front = { x: 0 };
		const sink = { y: 0 };
		const retract = () =>
			gsap.set(stub, {
				y: sink.y,
				clipPath: `polygon(${[
					...edge(height - sink.y),
					`${width}px ${height - sink.y}px`,
					`0 ${height - sink.y}px`,
				].join()})`,
			});
		gsap.set(piece, {
			clipPath: `polygon(0 0, ${width}px 0, ${edge(height)
				.reverse()
				.join()})`,
		});
		retract();
		const stop = () => {
			timeline.kill();
			piece.remove();
			stub.remove();
			this.#torn.delete(stop);
		};
		const timeline = gsap
			.timeline({ onComplete: stop })
			.to(front, {
				x: width,
				duration: RIP_S,
				ease: 'power1.in',
				onUpdate: () =>
					gsap.set(piece, {
						transformOrigin: `${front.x}px ${cut}px`,
						skewY: (SKEW * front.x) / width,
					}),
			})
			.set(piece, { zIndex: 4 })
			.to(piece, {
				x: width * 0.12,
				y: innerHeight - box.top + height * 0.4,
				rotation: 22,
				skewY: 0,
				duration: FALL_S,
				ease: 'power2.in',
			})
			.to(
				sink,
				{
					y: height - cut + TOOTH / 2,
					duration: RETRACT_S,
					ease: 'power1.in',
					onUpdate: retract,
				},
				RIP_S,
			);
		this.#torn.add(stop);
	};

	close = () => {
		const ticket = this.#ticket;
		const inside = ticket?.contains(document.activeElement);
		this.tear();
		if (inside)
			ticket?.parentElement
				?.querySelector<HTMLElement>('.sch-run')
				?.focus();
	};

	escape = (event: KeyboardEvent) => {
		if (event.key === 'Escape' && this.report) this.close();
	};

	print = modifier((ticket: HTMLElement) => {
		this.#ticket = ticket;
		document.addEventListener('keydown', this.escape);
		const stop = () => {
			document.removeEventListener('keydown', this.escape);
			this.#ticket = undefined;
		};
		if (reducedMotion()) return stop;
		const full = ticket.scrollHeight;
		const timeline = gsap.timeline();
		timeline.set(ticket, { height: 0 });
		let pause = 0;
		for (const [share, next] of FEEDS) {
			timeline.to(
				ticket,
				{
					height: full * share,
					duration: FEED_S,
					ease: 'none',
				},
				`+=${pause}`,
			);
			pause = next;
		}
		timeline.set(ticket, { height: 'auto' });
		return () => {
			timeline.kill();
			stop();
		};
	});

	focusOnArrival = modifier(
		(button: HTMLElement, [output]: [View | null]) => {
			if (!output || !this.#arrived) return;
			this.#arrived = false;
			const phone = matchMedia(PHONE).matches;
			const active = document.activeElement;
			if (
				active === document.body ||
				active?.closest('.sch-run')
			)
				button.focus({ preventScroll: phone });
			if (phone) requestAnimationFrame(this.showTicket);
		},
	);

	// phone: ticket above output
	showTicket = () => {
		const ticket = this.#ticket;
		const shell = ticket?.closest('.sch-shell');
		const dock = ticket?.parentElement;
		if (!ticket || !shell || !dock) return;
		shell.scrollBy({
			top:
				dock.getBoundingClientRect().top -
				ticket.scrollHeight -
				16,
			behavior: reducedMotion() ? 'auto' : 'smooth',
		});
	};

	roving = modifier((group: HTMLElement) => {
		const radios = () => [
			...group.querySelectorAll<HTMLButtonElement>(
				'[role="radio"]:not(:disabled)',
			),
		];
		const mark = () => {
			const all = radios();
			const current =
				all.find(
					(r) =>
						r.getAttribute(
							'aria-checked',
						) === 'true',
				) ?? all[0];
			for (const radio of all)
				radio.tabIndex = radio === current ? 0 : -1;
		};
		const key = (event: KeyboardEvent) => {
			const all = radios();
			const at = all.indexOf(
				event.target as HTMLButtonElement,
			);
			const next = {
				ArrowRight: at + 1,
				ArrowDown: at + 1,
				ArrowLeft: at - 1,
				ArrowUp: at - 1,
				Home: 0,
				End: all.length - 1,
			}[event.key];
			if (at < 0 || next === undefined) return;
			event.preventDefault();
			const radio = all[(next + all.length) % all.length];
			radio?.focus();
			radio?.click();
		};
		mark();
		const observer = new MutationObserver(mark);
		observer.observe(group, {
			subtree: true,
			childList: true,
			attributeFilter: ['aria-checked', 'disabled'],
		});
		group.addEventListener('keydown', key);
		return () => {
			observer.disconnect();
			group.removeEventListener('keydown', key);
		};
	});

	arrive = modifier((input: HTMLElement, [file]: [File | null]) => {
		const fromOutput = this.#fromOutput;
		this.#fromOutput = false;
		if (!file || reducedMotion()) return;
		const output =
			input.parentElement?.querySelector('.sch-output');
		if (!fromOutput || !output) {
			gsap.from(input, {
				y: -32,
				opacity: 0,
				duration: 0.3,
				ease: 'power2.out',
				clearProps: 'transform,opacity',
			});
			return;
		}
		const from = output.getBoundingClientRect();
		const to = input.getBoundingClientRect();
		gsap.from(input, {
			x: from.left - to.left,
			y: from.top - to.top,
			opacity: 0.3,
			duration: 0.5,
			ease: 'power3.in',
			clearProps: 'transform,opacity',
		});
	});

	appear = modifier((module: HTMLElement) => rise(module));

	pixels = modifier((svg: SVGSVGElement, [text]: [string]) => {
		let live = true;
		void pixelsOf(text).then(
			({ cols, rows, cells }) => {
				if (!live) return;
				svg.setAttribute(
					'viewBox',
					`0 0 ${cols} ${rows}`,
				);
				svg.replaceChildren(
					...cells.map(([x, y]) => {
						const box =
							document.createElementNS(
								SVG_NS,
								'rect',
							);
						box.setAttribute(
							'x',
							String(x),
						);
						box.setAttribute(
							'y',
							String(y),
						);
						box.setAttribute(
							'width',
							'0.84',
						);
						box.setAttribute(
							'height',
							'0.84',
						);
						// left to right, staggered
						box.style.animationDelay = `${x * BUILD_MS + ((x * 7 + y * 13) % 5) * 40}ms`;
						return box;
					}),
				);
				// aria-label keeps it readable
			},
			() => undefined,
		);
		return () => {
			live = false;
		};
	});

	breakable = modifier((code: HTMLElement, [text]: [string]) =>
		code.replaceChildren(
			...text
				.split(/(?<=[/.-])/)
				.flatMap((part) => [
					part,
					document.createElement('wbr'),
				]),
		),
	);

	tumble = modifier((section: HTMLElement) => {
		const scroll =
			section.querySelector<HTMLElement>('.sch-scroll');
		const grid = scroll?.querySelector<HTMLElement>('.sch-direct');
		const due = fresh;
		fresh = false;
		if (!due || !scroll || !grid || reducedMotion()) {
			rise(section);
			// routed group renders later
			if (scroll) requestAnimationFrame(() => reveal(scroll));
			return;
		}
		let timeline: gsap.core.Timeline | null = null;
		let live = true;
		const seed = ++falls;
		const settle = () =>
			gsap.set([...grid.children], {
				clearProps: 'transform,transformOrigin',
			});
		const start = () => {
			if (!live) return;
			clearTimeout(hold);
			scroll.classList.remove('is-holding');
			const at = timeline?.time() ?? 0;
			timeline?.kill();
			settle();
			timeline = fall(scroll, grid, seed, end);
			if (timeline) timeline.time(at);
			else end();
		};
		const end = (event?: Event) => {
			if (!live) return;
			live = false;
			clearTimeout(hold);
			scroll.classList.remove('is-holding');
			observer.disconnect();
			for (const type of STOPS)
				document.removeEventListener(type, end, true);
			timeline?.kill();
			settle();
			scroll.classList.remove('is-tumbling');
			reveal(scroll);
			const pressed =
				event?.type === 'pointerdown' &&
				(event.target as Element).closest?.(
					'[role="radio"]',
				);
			if (
				pressed instanceof HTMLElement &&
				grid.contains(pressed)
			)
				pressed.click();
		};
		// checked list replaces it
		const observer = new MutationObserver(() =>
			queueMicrotask(start),
		);
		observer.observe(grid, { childList: true });
		for (const type of STOPS)
			document.addEventListener(type, end, true);
		scroll.classList.add('is-tumbling', 'is-holding');
		const begin = () => {
			if (!timeline) start();
		};
		const hold = setTimeout(begin, HOLD_MS);
		void this.#checked.then(() => requestAnimationFrame(begin));
		return end;
	});

	shift = modifier((flow: HTMLElement, [sending]: [boolean]) => {
		if (sending === this.#sending) return;
		this.#sending = sending;
		if (reducedMotion()) return;
		gsap.from(flow, {
			x: sending ? SHIFT_PX : -SHIFT_PX,
			duration: 0.4,
			ease: 'power2.out',
			clearProps: 'transform',
		});
	});

	// layout ignores animation transforms
	trace = modifier((svg: SVGSVGElement) => {
		const flow = svg.parentElement as HTMLElement;
		const slots = [
			'.sch-input',
			'.sch-slot-to',
			'.sch-slot-set',
			'.sch-output',
		].map((selector) => flow.querySelector<HTMLElement>(selector)!);
		const box = (slot: HTMLElement) => {
			let x = 0;
			let y = 0;
			for (
				let at: HTMLElement | null = slot;
				at && at !== flow;
				at = at.offsetParent as HTMLElement | null
			) {
				x += at.offsetLeft;
				y += at.offsetTop;
			}
			return {
				left: x,
				right: x + slot.offsetWidth,
				top: y,
				bottom: y + slot.offsetHeight,
				middle: Math.round(y + slot.offsetHeight / 2),
				centre: Math.round(x + slot.offsetWidth / 2),
			};
		};
		type Box = ReturnType<typeof box>;
		const elbow = (from: Box, to: Box) =>
			`M${from.right} ${from.middle}H${Math.round((from.right + to.left) / 2)}V${to.middle}H${to.left}`;
		const draw = () => {
			const [input, to, set, output] = slots.map(box) as [
				Box,
				Box,
				Box,
				Box,
			];
			const legs = [
				elbow(input, to),
				`M${to.centre} ${to.bottom}V${set.top}`,
				elbow(set, output),
			];
			svg.querySelectorAll('path').forEach((path, i) =>
				path.setAttribute('d', legs[i] ?? ''),
			);
		};
		const observer = new ResizeObserver(draw);
		for (const element of [flow, ...slots])
			observer.observe(element);
		return () => observer.disconnect();
	});

	fill = modifier((bar: HTMLElement, [progress]: [number]) => {
		bar.style.width = `${progress * 100}%`;
	});

	#wasIdle = true;

	// the pressed button disappears
	keepFocus = modifier((dock: HTMLElement, [idle]: [boolean]) => {
		if (idle === this.#wasIdle) return;
		this.#wasIdle = idle;
		const active = document.activeElement;
		if (active !== document.body && !dock.contains(active)) return;
		dock.querySelector<HTMLElement>(
			idle ? '.sch-run' : '.sch-cancel',
		)?.focus();
	});

	<template>
		<div
			class="sch-shell"
			{{on "dragover" this.dragOver}}
			{{on "drop" this.dropped}}
		>
			<Backdrop
				class="sch-backdrop"
				@name="Schemata"
				@kind="FILE CONVERTER"
			/>
			<span id="sch-waterfall" hidden>Waterfall</span>
			<span
				class="dt-sr-only sch-status"
				role="status"
			>{{this.status}}</span>

			{{#if this.input}}
				<CanonDialog
					class="sch-lightbox"
					@open={{this.lightbox}}
					@title={{this.input.file.name}}
					@onClose={{this.shrink}}
				>
					<img
						src={{this.input.url}}
						alt={{this.input.file.name}}
					/>
				</CanonDialog>
			{{/if}}

			<header class="sch-top">
				<LinkTo
					class="sch-home"
					@route="index"
					aria-label="Home"
				><Home /></LinkTo>
				<label class="sch-nerd">
					<span
						class={{unless
							this.nerd
							"is-on"
						}}
					>Normal</span>
					<CanonSwitch
						aria-label="Turbo nerd mode"
						@on={{this.nerd}}
						@onChange={{this.setNerd}}
					/>
					<span
						class={{if this.nerd "is-on"}}
					>Turbo nerd mode</span>
				</label>
				<span class="sch-top-end"></span>
			</header>

			<main
				class="sch-flow
					{{if this.sending 'is-sending'}}"
				{{this.shift this.sending}}
			>
				{{#unless this.sending}}
					<svg
						class="sch-path
							{{unless
								this.conversion
								'is-dim'
							}}"
						aria-hidden="true"
						{{this.trace}}
					><path /><path /><path /></svg>
					<section
						class="sch-module sch-input
							{{if
								this.loading
								'is-loading'
							}}"
						aria-label="Input"
						aria-busy={{if
							this.loading
							"true"
						}}
						{{this.arrive this.file}}
					>
						{{#if this.loading}}
							<div
								class="sch-loading"
							>
								<CanonLoader
									@cell={{10}}
								/>
							</div>
						{{/if}}
						<CanonRows
							@framed={{true}}
							inert={{this.loading}}
						>
							<div
								class="sch-input-head"
							>
								<CanonHeading
									@text="Input"
								/>
								<CanonSegmented
									class="sch-mode"
									@items={{MODES}}
									@selected={{if
										this.batch
										1
										0
									}}
									@disabled={{this.busy}}
									@onChange={{this.setMode}}
								/>
							</div>
							{{#if this.batch}}
								{{#if
									this.queue.length
								}}
									<div
										class="sch-tree-scroll sch-queue"
										tabindex="0"
									>
										<table
											class="sch-tree"
										>
											<thead
											>
												<tr
												>
													<th
														scope="col"
													>Name</th>
													<th
														scope="col"
													>Type</th>
													<th
														scope="col"
														class="sch-tree-size"
													>Out</th>
													<th
														scope="col"
													><span
															class="dt-sr-only"
														>Remove</span></th>
												</tr>
											</thead>
											<tbody
											>
												{{#each
													this.queue
													as |job|
												}}
													<tr
														class="is-{{job.state}}
															{{if
																(is
																	this.opened
																	job
																)
																'is-open'
															}}"
													>
														<td
															class="sch-tree-name"
															title={{job.file.name}}
														>
															<div
																class="sch-tree-line"
															>
																<span
																	class="sch-tree-file sch-queue-name"
																	role="button"
																	tabindex="0"
																	aria-expanded={{if
																		(is
																			this.opened
																			job
																		)
																		"true"
																		"false"
																	}}
																	{{on
																		"click"
																		(fn
																			this.toggleJob
																			job
																		)
																	}}
																	{{on
																		"keydown"
																		(fn
																			this.rowKey
																			job
																		)
																	}}
																>{{job.file.name}}</span>
															</div>
														</td>
														<td
															class="sch-queue-type"
														>{{if
																job.identity
																job.identity.short
																"…"
															}}</td>
														<td
															class="sch-tree-size"
															title={{job.error}}
														>{{job.result}}</td>
														<td
															class="sch-queue-remove"
														>
															<CanonButton
																@kind="cell"
																@icon={{Bin}}
																@label="Remove"
																@disabled={{this.busy}}
																@onClick={{fn
																	this.remove
																	job
																}}
															/>
														</td>
													</tr>
													{{#if
														(is
															this.opened
															job
														)
													}}
														<tr
															class="sch-queue-detail"
														>
															<td
																class="sch-queue-detail-cell"
																colspan="4"
															>
																<div
																	class="sch-queue-card"
																>
																	<div
																		class="sch-queue-thumb"
																	>
																		{{#if
																			this.openedView
																		}}
																			<img
																				src={{this.openedView.url}}
																				alt=""
																			/>
																		{{else}}
																			<span
																				class="sch-filetype"
																			>{{if
																					job.identity
																					job.identity.short
																					"…"
																				}}</span>
																		{{/if}}
																	</div>
																	<div
																		class="sch-queue-facts"
																	>
																		<strong
																		>{{if
																				job.identity
																				job.identity.label
																				"Identifying"
																			}}</strong>
																		<code
																			class="sch-mime"
																		>{{job.identity.mime}}</code>
																		<span
																		>{{this.openedSize}}</span>
																		{{#if
																			this.openedDetails
																		}}
																			<span
																			>{{this.openedDetails}}</span>
																		{{/if}}
																	</div>
																</div>
															</td>
														</tr>
													{{/if}}
												{{/each}}
											</tbody>
										</table>
									</div>
								{{/if}}
								<CanonDropZone
									class="sch-drop
										{{if
											this.queue.length
											'is-more'
										}}"
									@prompt="Drop any files"
									@icon={{AnyFile}}
									@accept=""
									@multiple={{true}}
									@paste={{false}}
									@onFiles={{this.files}}
								/>
								{{#if
									this.queue.length
								}}
									<CanonGrid
									>
										<CanonButton
											class="sch-clear"
											@kind="cell"
											@text="Clear"
											@icon={{Clear}}
											@onClick={{this.clear}}
										/>
									</CanonGrid>
								{{/if}}
							{{else if this.file}}
								<div
									class="sch-identity"
								>
									<strong
										class="sch-type"
									>{{#if
											this.errata
										}}<span
												class="sch-logo"
												aria-hidden="true"
											><IconSvg
													@name="errata"
												/></span>{{/if}}{{if
											this.identity
											this.identity.label
											"Identifying"
										}}</strong>
									<code
										class="sch-mime"
										{{this.breakable
											(if
												this.identity
												this.identity.mime
												""
											)
										}}
									></code>
								</div>
								{{#if
									this.identity.mismatch
								}}
									<div
										class="sch-mismatch"
										role="note"
									>
										<span
											class="sch-mismatch-track"
											aria-hidden="true"
										>
											<span
											>{{this.mismatch}}</span>
											<span
											>{{this.mismatch}}</span>
										</span>
										<span
											class="dt-sr-only"
										>{{this.mismatch}}</span>
									</div>
								{{/if}}
								{{#if
									this.input
								}}
									<div
										class="sch-preview sch-input-preview"
									>
										<Preview
											@view={{this.input}}
											@unshown={{this.unshown}}
											@enlarge={{this.enlarge}}
										/>
									</div>
								{{/if}}
								<CanonRow
									title={{this.file.name}}
									@title="Name"
									@detail={{this.file.name}}
								/>
								<CanonRow
									@title="Extension"
									@detail={{this.extension}}
								/>
								<CanonRow
									@title="Size"
									@detail={{this.size}}
								/>
								{{#if
									this.details
								}}
									<CanonRow
										class="sch-details"
										@title="Details"
										@detail={{this.details}}
									/>
								{{/if}}
								{{#if
									this.contents.length
								}}
									<div
										class="sch-contents"
									>
										<CanonHeading
											@text="Contents"
										/>
										<div
											class="sch-tree-scroll"
											tabindex="0"
										>
											<table
												class="sch-tree"
											>
												<thead
												>
													<tr
													>
														<th
															scope="col"
														>Name</th>
														<th
															scope="col"
														>Size</th>
													</tr>
												</thead>
												<tbody
												>
													{{#each
														this.shownContents
														as |row|
													}}
														<tr
															class={{if
																row.dir
																"is-dir"
															}}
														>
															<td
																class="sch-tree-name"
																title={{row.path}}
															><div
																	class="sch-tree-line"
																>
																	{{#each
																		row.guides
																		as |line|
																	}}
																		<span
																			class="sch-tree-guide
																				{{if
																					line
																					'has-line'
																				}}"
																		></span>
																	{{/each}}
																	{{#if
																		row.depth
																	}}
																		<span
																			class="sch-tree-elbow
																				{{if
																					row.last
																					'is-last'
																				}}"
																		></span>
																	{{/if}}
																	{{#if
																		row.dir
																	}}
																		<button
																			type="button"
																			class="sch-tree-fold"
																			aria-expanded={{if
																				(this.isShut
																					row.path
																				)
																				"false"
																				"true"
																			}}
																			{{on
																				"click"
																				(fn
																					this.fold
																					row.path
																				)
																			}}
																		><IconSvg
																				@name="chevron-right"
																			/><span
																			>{{row.name}}</span></button>
																	{{else}}
																		<span
																			class="sch-tree-file"
																		>{{row.name}}</span>
																	{{/if}}
																</div></td>
															<td
																class="sch-tree-size"
															>{{row.bytes}}</td>
														</tr>
													{{/each}}
													{{#if
														this.moreContents
													}}
														<tr
														>
															<td
																class="sch-tree-more"
																colspan="2"
															>{{this.moreContents}}</td>
														</tr>
													{{/if}}
												</tbody>
											</table>
										</div>
									</div>
								{{/if}}
								{{#if
									this.also.length
								}}
									<div
										class="sch-also"
									>
										{{#each
											this.also
											as |found|
										}}
											<CanonRow
												@title="Also"
												@detail={{found.label}}
											/>
										{{/each}}
									</div>
								{{/if}}
								<CanonGrid>
									<CanonButton
										class="sch-clear"
										@kind="cell"
										@text="Clear"
										@icon={{Clear}}
										@onClick={{this.clear}}
									/>
								</CanonGrid>
							{{else}}
								<CanonDropZone
									class="sch-drop"
									@prompt="Drop any file"
									@icon={{AnyFile}}
									@accept=""
									@paste={{false}}
									@onFiles={{this.files}}
								/>
							{{/if}}
							{{#if this.error}}
								<CanonStatus
									class="sch-error"
									@text={{this.error}}
									@tone="warn"
									@row={{true}}
								/>
							{{/if}}
							{{#if this.ignored}}
								<CanonStatus
									class="sch-ignored"
									@text={{this.ignoredText}}
									@tone="warn"
									@row={{true}}
								/>
							{{/if}}
						</CanonRows>
					</section>

					<div
						class="sch-line
							{{unless
								this.conversion
								'is-dim'
							}}"
						aria-hidden="true"
					></div>

					<div
						class="sch-middle
							{{unless
								this.conversion
								'is-dim'
							}}"
					>
						<div
							class="sch-slot sch-slot-to"
						>
							{{#if this.conversion}}
								<section
									class="sch-module sch-targets
										{{unless
											this.idle
											'is-locked'
										}}"
									inert={{this.busy}}
									{{this.tumble}}
								>
									<CanonRows
										@framed={{true}}
									>
										<CanonHeading
											@text="Convert to"
										/>
										<div
											class="sch-scroll"
										>
											<div
												class="sch-choices"
												role="radiogroup"
												aria-label="Convert to"
												{{this.roving}}
											>
												<CanonGrid
													class="canon-segmented sch-direct"
													@columns={{4}}
												>
													{{#each
														this.directCells
														key="id"
														as |cell|
													}}
														<Target
															@cell={{cell}}
															@pick={{this.choose}}
														/>
													{{/each}}
												</CanonGrid>
												{{#if
													this.routedShown
												}}
													<CanonGrid
														class="canon-segmented sch-routed"
														@columns={{4}}
													>
														{{#each
															this.routedCells
															key="id"
															as |cell|
														}}
															<Target
																@cell={{cell}}
																@pick={{this.choose}}
															/>
														{{/each}}
													</CanonGrid>
												{{/if}}
											</div>
											{{#if
												this.collapsed
											}}
												<CanonGrid
													class="sch-more-row"
												>
													<CanonButton
														class="sch-more"
														aria-expanded="false"
														@kind="cell"
														@text="More"
														@onClick={{this.expand}}
													/>
												</CanonGrid>
											{{/if}}
										</div>
									</CanonRows>
								</section>
							{{else}}
								<section
									class="sch-module sch-skeleton"
								>
									<CanonRows
										@framed={{true}}
									>
										<CanonHeading
											@text="Convert to"
										/>
										<div
											class="sch-ghost-grid"
											aria-hidden="true"
										>
											<span
											></span><span
											></span><span
											></span><span
											></span>
											<span
											></span><span
											></span><span
											></span><span
											></span>
										</div>
									</CanonRows>
								</section>
							{{/if}}
						</div>
						<div
							class="sch-link
								{{unless
									this.conversion
									'is-dim'
								}}
								{{if
									this.bare
									'is-bare'
								}}"
							aria-hidden="true"
						></div>
						<div
							class="sch-slot sch-slot-set
								{{if
									this.bare
									'is-bare'
								}}"
						>
							{{#if this.conversion}}
								<section
									class="sch-module sch-settings
										{{unless
											this.idle
											'is-locked'
										}}"
									inert={{this.busy}}
									{{this.appear}}
								>
									<CanonRows
										@framed={{true}}
									>
										<CanonHeading
											@text="Settings"
										/>
										<div
											class="sch-scroll"
										>
											{{#if
												this.goal
											}}
												<div
													class="sch-goal"
												>
													<span
														class="sch-kicker"
													>Convert
														to</span>
													<svg
														class="sch-pixels"
														role="img"
														aria-label={{this.conversion.label}}
														{{this.pixels
															this.conversion.label
														}}
													></svg>
													{{#if
														this.bare
													}}
														<span
															class="sch-kicker sch-none"
														>Nothing
															to
															set</span>
													{{/if}}
												</div>
											{{/if}}
											{{#if
												this.presets
											}}
												<div
													class="sch-presets"
												>
													<CanonSegmented
														class="sch-preset"
														aria-label="Mode"
														@items={{MODES_NORMAL}}
														@selected={{if
															this.compressing
															1
															0
														}}
														@onChange={{this.setCompress}}
													/>
													{{#if
														this.compressing
													}}
														<CanonSegmented
															class="sch-preset sch-level"
															aria-label="Compression"
															@items={{this.levels}}
															@selected={{this.level}}
															@onChange={{this.setLevel}}
														/>
													{{/if}}
												</div>
											{{/if}}
											{{#each
												this.rows
												key="id"
												as |row|
											}}
												{{#if
													row.heading
												}}
													<div
														class="sch-group"
													>{{row.heading}}</div>
												{{/if}}
												<CanonRow
													class="sch-setting
														{{if
															row.off
															'is-off'
														}}"
													data-setting={{row.id}}
													aria-disabled={{if
														row.off
														"true"
													}}
													inert={{row.off}}
													@title={{row.label}}
													@detail={{row.range}}
													@form="flush"
													as |titleId|
												>
													{{#if
														row.ranged
													}}
														{{#if
															(is
																row.type
																"slider"
															)
														}}
															<CanonSlider
																@value={{row.number}}
																@min={{row.min}}
																@max={{row.max}}
																@step={{row.step}}
																@readout={{row.readout}}
																@label={{row.label}}
																@labelledBy={{titleId}}
																@onChange={{fn
																	this.setValue
																	row.id
																}}
															/>
														{{/if}}
														<CanonNumberField
															{{on
																"blur"
																(fn
																	this.settle
																	row
																)
																capture=true
															}}
															{{on
																"focusin"
																this.selectAll
															}}
															{{on
																"click"
																this.selectAll
															}}
															@value={{row.number}}
															@min={{row.min}}
															@max={{row.max}}
															@step={{row.step}}
															@unit={{row.unit}}
															@label={{row.label}}
															@labelledBy={{titleId}}
															@onChange={{fn
																this.setValue
																row.id
															}}
														/>
													{{else if
														(is
															row.type
															"text"
														)
													}}
														<span
															class="canon-stepper sch-text"
														>
															<span
																class="canon-stepper-centre"
															>
																<input
																	class="canon-stepper-field"
																	type={{if
																		row.secret
																		"password"
																		"text"
																	}}
																	autocomplete="off"
																	spellcheck="false"
																	enterkeyhint="done"
																	maxlength={{row.max}}
																	required={{row.required}}
																	placeholder={{if
																		row.required
																		"Required"
																	}}
																	aria-labelledby={{titleId}}
																	value={{row.text}}
																	{{on
																		"input"
																		(fn
																			this.typed
																			row.id
																		)
																	}}
																/>
															</span>
														</span>
													{{else if
														(is
															row.type
															"choice"
														)
													}}
														<CanonSegmented
															aria-labelledby={{titleId}}
															{{this.roving}}
															@items={{row.items}}
															@disabledIndices={{row.disabled}}
															@selected={{row.number}}
															@onChange={{fn
																this.setValue
																row.id
															}}
														/>
													{{else}}
														<CanonSwitch
															aria-labelledby={{titleId}}
															@on={{row.on}}
															@onChange={{fn
																this.setValue
																row.id
															}}
														/>
													{{/if}}
												</CanonRow>
											{{/each}}
										</div>
									</CanonRows>
								</section>
							{{else}}
								<section
									class="sch-module sch-skeleton"
								>
									<CanonRows
										@framed={{true}}
									>
										<CanonHeading
											@text="Settings"
										/>
										<div
											class="sch-ghost-rows"
											aria-hidden="true"
										>
											<span
											></span><span
											></span><span
											></span>
										</div>
									</CanonRows>
								</section>
							{{/if}}
						</div>
					</div>

					<div
						class="sch-line sch-line-out
							{{unless
								this.conversion
								'is-dim'
							}}"
						aria-hidden="true"
					></div>
					<div
						class="sch-dock"
						{{this.keepFocus this.idle}}
					>
						<button
							class="sch-run is-{{this.phase}}
								{{if
									this.failure
									'is-failed'
								}}"
							type="button"
							disabled={{this.runDisabled}}
							{{on "click" this.run}}
						>
							{{#if this.cancelled}}
								<span
									class="sch-chip"
								>Cancelled</span>
							{{else if this.idle}}
								<span
									class="sch-verb"
								>{{if
										this.failure
										"Retry"
										"Convert"
									}}</span>
								<span
									class="sch-route"
								>{{this.route}}</span>
							{{else if
								(is
									this.phase
									"prep"
								)
							}}
								<span
									class="sch-chip"
								>Preparing</span>
							{{else}}
								<span
									class="sch-fill"
									{{this.fill
										this.progress
									}}
								></span>
								<span
									class="sch-chip"
								>{{if
										(is
											this.phase
											"stopping"
										)
										"Stopping"
										this.percent
									}}</span>
							{{/if}}
						</button>
						{{#unless this.idle}}
							<button
								class="sch-cancel"
								type="button"
								disabled={{is
									this.phase
									"stopping"
								}}
								{{on
									"click"
									this.cancel
								}}
							>
								<span
									class="sch-cancel-icon"
									aria-hidden="true"
								><Clear
									/></span>Cancel
							</button>
						{{/unless}}
						{{#if this.report}}
							<div
								class="sch-ticket
									{{if
										this.failure
										'is-failed'
									}}"
								{{this.print}}
							>
								<div
									class="sch-teeth"
									aria-hidden="true"
								></div>
								<div
									class="sch-paper"
								>
									<strong
									>{{this.reportTitle}}</strong>
									<dl>
										{{#each
											this.report
											as |row|
										}}
											<div
											>
												<dt
												>{{row.label}}</dt>
												<dd
												>
													{{#if
														row.copy
													}}
														<button
															class="sch-digest"
															type="button"
															title={{row.copy}}
															{{on
																"click"
																(fn
																	this.copyRow
																	row.copy
																)
															}}
														>{{if
																this.copied
																"Copied"
																row.value
															}}</button>
													{{else}}
														{{row.value}}
													{{/if}}
												</dd>
											</div>
										{{/each}}
									</dl>
									<button
										class="sch-tear"
										type="button"
										{{on
											"click"
											this.close
										}}
									>
										<span
										></span>Close<span
										></span>
									</button>
								</div>
							</div>
						{{/if}}
					</div>
				{{/unless}}

				<div class="sch-out">
					<section
						class="sch-output
							{{if
								this.output
								'is-ready'
							}}
							{{if
								this.failure
								'is-failed'
							}}"
						aria-label="Output"
					>
						<div class="sch-module">
							<CanonRows
								@framed={{true}}
							>
								<CanonHeading
									@text="Output"
								/>
								<div
									class="sch-preview"
								>
									{{#if
										this.output
									}}
										<Preview
											@view={{this.output}}
											@unshown={{this.unshown}}
										/>
									{{else if
										this.failure
									}}
										<span
											class="sch-filetype sch-failed"
										>Failed</span>
									{{else}}
										<span
										>Empty</span>
									{{/if}}
								</div>
								{{#if
									this.failure
								}}
									<CanonStatus
										class="sch-failure"
										@text={{this.failure}}
										@tone="warn"
										@row={{true}}
									/>
								{{/if}}
								<CanonRow
									class="sch-out-name"
									title={{this.output.file.name}}
									@title="Name"
									@detail={{if
										this.output
										this.output.file.name
										"—"
									}}
								/>
								<CanonRow
									@title="Size"
									@detail={{this.outputSize}}
								/>
								<CanonGrid
									@columns={{if
										this.isText
										3
										2
									}}
								>
									<CanonButton
										class="sch-reuse"
										@kind="cell"
										@text="Use as input"
										@disabled={{unless
											this.output
											true
										}}
										@onClick={{this.reuse}}
									/>
									{{#if
										this.isText
									}}
										<CanonButton
											class="sch-copy"
											@kind="cell"
											@text="Copy"
											@icon={{Copy}}
											@flashesCopied={{true}}
											@onClick={{this.copyOutput}}
										/>
									{{/if}}
									{{#if
										this.sending
									}}
										<CanonButton
											class="sch-back"
											@kind="cell"
											@text="Back"
											@onClick={{this.back}}
										/>
									{{else}}
										<CanonButton
											class="sch-send"
											@kind="cell"
											@text="Send to tool"
											@disabled={{unless
												this.tools.length
												true
											}}
											@onClick={{this.send}}
										/>
									{{/if}}
								</CanonGrid>
								<CanonButton
									class="sch-download"
									{{this.focusOnArrival
										this.output
									}}
									@kind="primary"
									@text="Download"
									@iconStyle="oversized"
									@icon={{Save}}
									@disabled={{unless
										this.output
										true
									}}
									@onClick={{this.download}}
								/>
							</CanonRows>
						</div>
					</section>
					<section
						class="sch-recent
							{{unless
								this.recent.length
								'is-empty'
							}}"
						aria-label="Recent"
					>
						{{#if this.recent.length}}
							<div
								class="sch-link"
								aria-hidden="true"
							></div>
							<div
								class="sch-module"
								{{this.appear}}
							>
								<CanonRows
									@framed={{true}}
								>
									<CanonHeading
										@text="Recent"
									/>
									<div
										class="sch-scroll"
									>
										<CanonGrid
											@columns={{1}}
										>
											{{#each
												this.recent
												as |made|
											}}
												<CanonButton
													class="sch-recent-file"
													title={{made.file.name}}
													aria-current={{if
														(is
															made.file
															this.output.file
														)
														"true"
													}}
													@kind="segment"
													@selected={{is
														made.file
														this.output.file
													}}
													@text={{made.label}}
													@onClick={{fn
														this.deliver
														made.file
													}}
												/>
											{{/each}}
										</CanonGrid>
									</div>
								</CanonRows>
							</div>
						{{/if}}
					</section>
				</div>

				{{#if this.sending}}
					<div
						class="sch-line sch-line-send"
						aria-hidden="true"
					></div>
					<section
						class="sch-module sch-tools"
						aria-label="Send to"
					>
						<CanonRows @framed={{true}}>
							<CanonHeading
								@text="Send to"
							/>
							<CanonGrid
								@columns={{3}}
							>
								{{#each
									this.tools
									key="id"
									as |tool|
								}}
									<CanonButton
										class="sch-tool"
										data-tool={{tool.id}}
										@kind="cell"
										@text={{tool.name}}
										@onClick={{fn
											this.handOff
											tool
										}}
									/>
								{{/each}}
							</CanonGrid>
						</CanonRows>
					</section>
				{{/if}}
			</main>

		</div>
	</template>
}
