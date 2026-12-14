import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { isDestroying, registerDestructor } from '@ember/destroyable';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import type Owner from '@ember/owner';
import { htmlSafe } from '@ember/template';
import { modifier } from 'ember-modifier';
import CanonButton from 'delphicanon/components/canon-button';
import CanonCanvas from 'delphicanon/components/canon-canvas';
import CanonColourWell from 'delphicanon/components/canon-colour-well';
import CanonDialog, {
	type CanonDialogClose,
} from 'delphicanon/components/canon-dialog';
import CanonDropZone from 'delphicanon/components/canon-drop-zone';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonLoader from 'delphicanon/components/canon-loader';
import CanonRow from 'delphicanon/components/canon-row';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSlider from 'delphicanon/components/canon-slider';
import CanonSplit from 'delphicanon/components/canon-split';
import { hex, parseHex, takesBlackInk, type Rgb } from 'delphicanon/lib/colour';
import { stem } from 'delphicanon/lib/files';
import { IconSvg } from 'delphitools-v2/components/icon';
import { drawnSample } from 'delphitools-v2/components/tools/image-compressor/sample';
import DitherTiles, {
	is,
	type DitherPreviews,
} from 'delphitools-v2/components/tools/media/dither-tiles';
import Drop from 'delphitools-v2/components/tools/media/drop';
import { JobProgress } from 'delphitools-v2/components/tools/media/job';
import type { JobOutcome } from 'delphitools-v2/lib/job-notify';
import Slot from 'delphitools-v2/components/tools/media/slot';
import { decodeImage } from 'delphitools-v2/lib/decode-image';
import type { DitherAlgorithm } from 'delphitools-v2/lib/dither';
import { downloadBlob } from 'delphitools-v2/lib/download';
import { outputFileName } from 'delphitools-v2/lib/output-prefs';
import { downloadIcon, passAlong } from 'delphitools-v2/lib/flow-hooks';
import { formatBytes } from 'delphitools-v2/lib/image-compress';
import filePaste from 'delphitools-v2/modifiers/file-paste';
import { INKS, INKS_BY_HUE, type Ink } from './riso-separator/inks';
import type { RisoReply, RisoRequest } from './riso-separator/riso-worker';
import {
	MAX_INKS,
	moved,
	movedIndex,
	plateName,
	type Layer,
	type Screen,
} from './riso-separator/separate';
import './riso-separator/riso-separator.css';

const ACCEPT = 'image/*';
const DEBOUNCE = 120;
// sliders send every step of a drag; the plates wait for it to rest
const SLIDE = 400;
const DPIS = [150, 300, 600];
const DPI_NAMES = DPIS.map((dpi) => `${dpi} dpi`);
const SCREENS: Screen[] = ['solid', 'halftone', 'dither'];
const SCREEN_NAMES = ['Solid', 'Halftone', 'Dither'];
const ANGLES = [15, 75, 45, 0];
const WHITE: Rgb = [1, 1, 1];
const NONE: DitherPreviews = {};

interface Plate extends Layer {
	name: string;
	hex: string;
	colour: Rgb;
	/** The plate under each dither algorithm, from the last run. */
	previews?: DitherPreviews;
}

const previewsOf = (plate: Plate) => plate.previews ?? NONE;

interface Source {
	name: string;
	stem: string;
	detail: string;
	width: number;
	height: number;
}

interface Result {
	plates: Uint8Array[];
	composite: Uint8ClampedArray<ArrayBuffer>;
	names: string[];
	width: number;
	height: number;
}

const last = (index: number, list: unknown[]) => index === list.length - 1;
const screenIndex = (screen: Screen) => SCREENS.indexOf(screen);
const dpiIndex = (dpi: number) => DPIS.indexOf(dpi);
const inkStyle = (colour: string) =>
	htmlSafe(
		`--riso-ink: ${colour}; --riso-on-ink: ${takesBlackInk(parseHex(colour)!) ? 'black' : 'white'}`,
	);
const hundredths = (value: number) => value.toFixed(2);
const degrees = (value: number) => `${Math.round(value)}°`;
const lines = (value: number) => `${Math.round(value)} lpi`;

const keepPaste = (event: Event) => event.stopPropagation();

const Trash = <template><IconSvg @name="trash-2" /></template>;
const Up = <template><IconSvg @name="arrow-up" /></template>;
const Down = <template><IconSvg @name="arrow-down" /></template>;
const Remove = <template><IconSvg @name="x" /></template>;
const Plus = <template><IconSvg @name="plus" /></template>;
const Custom = <template><IconSvg @name="pipette" /></template>;
const Back = <template><IconSvg @name="arrow-left" /></template>;
const Save = <template><IconSvg @name={{(downloadIcon)}} /></template>;
// the composite as a symbol, so four ink names fit beside it
const VIEW_ICONS = [<template><IconSvg @name="layers" /></template>];

function plateOf(ink: Ink, index: number): Plate {
	return {
		name: ink.name,
		hex: ink.hex,
		colour: parseHex(ink.hex)!,
		gamma: 1,
		screen: 'halftone',
		angle: ANGLES[index % ANGLES.length]!,
		lpi: 60,
		algorithm: 'floyd-steinberg',
		grain: 0,
	};
}

const named = (name: string) => INKS.find((ink) => ink.name === name)!;

export default class RisoSeparator extends Component {
	@tracked source?: Source;
	@tracked loading = false;
	@tracked failed = false;
	@tracked plates: Plate[] = [
		plateOf(named('Blue'), 0),
		plateOf(named('Fluorescent Pink'), 1),
	];
	@tracked paper: Rgb = WHITE;
	@tracked dpi = 300;
	@tracked custom: Rgb = parseHex('#00A95C')!;
	@tracked view = 0;
	@tracked result?: Result;
	@tracked busy = false;
	@tracked progress?: number;
	@tracked exporting = false;
	@tracked exportProgress?: number;
	@tracked exportOutcome: JobOutcome = 'cancelled';
	@tracked choosing = false;
	/** The ink dialog shows the custom colour instead of the swatches. */
	@tracked customising = false;
	/** The ink a grab handle is dragging. */
	@tracked held?: number;

	drop = new Drop(ACCEPT, (file) => void this.load(file));

	#worker = new Worker(
		new URL('./riso-separator/riso-worker.ts', import.meta.url),
		{ type: 'module' },
	);
	#next = 0;
	#render = 0;
	#export = 0;
	#run = 0;
	#timer = 0;
	#names: string[] = [];

	constructor(owner: Owner, args: object) {
		super(owner, args);
		this.#worker.onmessage = this.#receive;
		this.#worker.onerror = () => {
			this.busy = false;
			this.exportOutcome = 'failed';
			this.exporting = false;
			this.failed = true;
		};
		registerDestructor(this, () => {
			window.clearTimeout(this.#timer);
			this.#worker.terminate();
		});
		if (
			new URLSearchParams(window.location.search).has(
				'risoSample',
			)
		)
			void drawnSample().then((file) => this.load(file));
	}

	get aspect() {
		const { source } = this;
		return source ? Math.max(1, source.width / source.height) : 1.5;
	}

	get viewNames() {
		return ['Composite', ...this.plates.map((plate) => plate.name)];
	}

	/** The view, while the shown result has that plate. */
	get shownView() {
		return this.view <= (this.result?.plates.length ?? 0)
			? this.view
			: 0;
	}

	get viewLabel() {
		const plate = this.plates[this.shownView - 1];
		return plate ? `${plate.name} layer` : 'Composite';
	}

	get percent() {
		return `${Math.round((this.progress ?? 0) * 100)}%`;
	}

	get full() {
		return this.plates.length >= MAX_INKS;
	}

	get single() {
		return this.plates.length === 1;
	}

	get saveDisabled() {
		return !this.result || this.busy;
	}

	#post(request: RisoRequest, transfer: Transferable[] = []) {
		this.#worker.postMessage(request, transfer);
	}

	#receive = ({ data }: MessageEvent<RisoReply>) => {
		if (isDestroying(this)) return;
		if (data.type === 'progress') {
			if (data.id === this.#render)
				this.progress = data.share;
			else if (data.id === this.#export)
				this.exportProgress = data.share;
		} else if (data.type === 'rendered') {
			if (data.id !== this.#render || !this.source) return;
			this.result = {
				plates: data.plates,
				composite: data.composite,
				names: this.#names,
				width: this.source.width,
				height: this.source.height,
			};
			// a newer run may still wait on its debounce
			this.busy = this.#timer !== 0;
			this.progress = undefined;
		} else if (data.type === 'exported') {
			if (data.id !== this.#export || !this.source) return;
			this.exportOutcome = 'done';
			this.exporting = false;
			downloadBlob(
				new Blob([data.zip], {
					type: 'application/zip',
				}),
				outputFileName(this.source.stem, 'riso', 'zip'),
			);
		} else if (data.type === 'previews') {
			// a newer run brings its own
			if (data.id !== this.#render || this.#timer) return;
			this.plates = this.plates.map((plate, k) => ({
				...plate,
				previews: data.previews[k],
			}));
		} else if (data.id === this.#render) {
			this.busy = this.#timer !== 0;
			this.failed = true;
		} else if (data.id === this.#export) {
			this.exportOutcome = 'failed';
			this.exporting = false;
		}
	};

	#queue(delay = DEBOUNCE) {
		if (!this.source) return;
		this.busy = true;
		window.clearTimeout(this.#timer);
		this.#timer = window.setTimeout(() => this.#start(), delay);
	}

	#start() {
		this.#timer = 0;
		this.#render = ++this.#next;
		this.#names = this.plates.map((plate, i) =>
			plateName(i, plate.name),
		);
		this.progress = 0;
		this.#post({
			type: 'render',
			id: this.#render,
			inks: this.plates.map((plate) => plate.colour),
			paper: this.paper,
			dpi: this.dpi,
			layers: this.plates.map(
				({
					gamma,
					screen,
					angle,
					lpi,
					algorithm,
					grain,
				}) => ({
					gamma,
					screen,
					angle,
					lpi,
					algorithm,
					grain,
				}),
			),
		});
	}

	loadFiles = (files: File[]) => {
		if (files[0]) void this.load(files[0]);
	};

	load = async (file: File) => {
		const run = ++this.#run;
		this.loading = true;
		this.failed = false;
		let bitmap: ImageBitmap;
		try {
			bitmap = await decodeImage(file);
		} catch {
			if (run !== this.#run) return;
			this.loading = false;
			this.failed = true;
			return;
		}
		if (run !== this.#run || isDestroying(this)) {
			bitmap.close();
			return;
		}
		const { width, height } = bitmap;
		const known = !!file.name && file.name !== 'pasted';
		this.#post({ type: 'source', bitmap }, [bitmap]);
		this.source = {
			name: known ? file.name : 'Image',
			stem: (known && stem(file.name)) || 'image',
			detail: `${width} × ${height} · ${formatBytes(file.size)}`,
			width,
			height,
		};
		this.result = undefined;
		this.loading = false;
		this.#queue(0);
	};

	clear = () => {
		this.#run++;
		this.cancel();
		this.source = undefined;
		this.result = undefined;
		this.failed = false;
		this.view = 0;
	};

	cancel = () => {
		window.clearTimeout(this.#timer);
		this.#timer = 0;
		this.#render = this.#export = ++this.#next;
		this.#post({ type: 'cancel', id: this.#next });
		this.busy = false;
		this.exporting = false;
		this.progress = undefined;
	};

	pickView = (index: number) => {
		this.view = index;
	};

	#setPlate(index: number, change: Partial<Plate>, delay = DEBOUNCE) {
		this.plates = this.plates.map((plate, i) =>
			i === index ? { ...plate, ...change } : plate,
		);
		this.#queue(delay);
	}

	#addPlate(ink: Ink) {
		if (this.full) return;
		this.plates = [
			...this.plates,
			plateOf(ink, this.plates.length),
		];
		this.#queue();
	}

	choose = () => {
		this.customising = false;
		this.choosing = true;
	};

	chosen = () => {
		this.choosing = false;
	};

	pickInk = (close: CanonDialogClose, ink: Ink) => {
		this.#addPlate(ink);
		close();
	};

	customise = (on: boolean) => {
		this.customising = on;
	};

	pickCustom = (colour: Rgb) => {
		this.custom = colour;
	};

	addCustom = (close: CanonDialogClose) => {
		const code = hex(this.custom);
		this.#addPlate({ name: code, hex: code });
		close();
	};

	reorder = (from: number, to: number) => {
		if (isDestroying(this) || from === to) return;
		this.plates = moved(this.plates, from, to);
		if (this.view > 0)
			this.view = movedIndex(this.view - 1, from, to) + 1;
		this.#queue();
	};

	move = (index: number, delta: number) =>
		this.reorder(index, index + delta);

	/** A grab handle drags its ink; the list reorders as it passes a row's middle. */
	grab = modifier((list: HTMLElement) => {
		const down = (event: PointerEvent) => {
			const handle = (event.target as Element).closest(
				'.riso-grab',
			);
			if (!handle || event.button !== 0) return;
			event.preventDefault();
			const rows = () => [
				...list.querySelectorAll(':scope > .riso-ink'),
			];
			let at = rows().indexOf(handle.parentElement!);
			this.held = at;
			const move = (e: PointerEvent) => {
				if (e.pointerId !== event.pointerId) return;
				const to = rows().filter((row, i) => {
					const box = row.getBoundingClientRect();
					return (
						i !== at &&
						box.top + box.height / 2 <
							e.clientY
					);
				}).length;
				if (to === at) return;
				this.reorder(at, to);
				this.held = at = to;
			};
			const up = (e: PointerEvent) => {
				if (e.pointerId !== event.pointerId) return;
				window.removeEventListener('pointermove', move);
				window.removeEventListener('pointerup', up);
				window.removeEventListener('pointercancel', up);
				if (!isDestroying(this)) this.held = undefined;
			};
			window.addEventListener('pointermove', move);
			window.addEventListener('pointerup', up);
			window.addEventListener('pointercancel', up);
		};
		list.addEventListener('pointerdown', down);
		return () => list.removeEventListener('pointerdown', down);
	});

	remove = (index: number) => {
		this.plates = this.plates.filter((_, i) => i !== index);
		if (this.view === index + 1) this.view = 0;
		else if (this.view > index + 1) this.view--;
		this.#queue();
	};

	pickPaper = (colour: Rgb) => {
		this.paper = colour;
		this.#queue();
	};

	pickDpi = (index: number) => {
		this.dpi = DPIS[index] ?? 300;
		this.#queue();
	};

	setGamma = (index: number, gamma: number) =>
		this.#setPlate(index, { gamma }, SLIDE);

	pickScreen = (index: number, choice: number) =>
		this.#setPlate(index, { screen: SCREENS[choice] ?? 'solid' });

	setAngle = (index: number, angle: number) =>
		this.#setPlate(index, { angle }, SLIDE);

	setLpi = (index: number, lpi: number) =>
		this.#setPlate(index, { lpi }, SLIDE);

	pickAlgorithm = (index: number, algorithm: DitherAlgorithm) =>
		this.#setPlate(index, { algorithm });

	setGrain = (index: number, grain: number) =>
		this.#setPlate(index, { grain }, SLIDE);

	download = () => {
		if (this.saveDisabled) return;
		this.#export = ++this.#next;
		this.exportOutcome = 'cancelled';
		this.exporting = true;
		this.exportProgress = 0;
		this.#post({
			type: 'export',
			id: this.#export,
			names: this.result!.names,
			dpi: this.dpi,
		});
	};

	paint = modifier(
		(
			canvas: HTMLCanvasElement,
			[result, view]: [Result, number],
		) => {
			const { width, height } = result;
			canvas.width = width;
			canvas.height = height;
			const plate = result.plates[view - 1];
			let pixels = result.composite;
			if (plate) {
				pixels = new Uint8ClampedArray(
					width * height * 4,
				);
				for (
					let i = 0, o = 0;
					i < plate.length;
					i++, o += 4
				) {
					const grey = 255 - plate[i]!;
					pixels[o] =
						pixels[o + 1] =
						pixels[o + 2] =
							grey;
					pixels[o + 3] = 255;
				}
			}
			canvas.getContext('2d')!.putImageData(
				new ImageData(pixels, width, height),
				0,
				0,
			);
		},
	);

	<template>
		<CanonSplit
			class="riso-separator"
			@halves={{true}}
			@collapsesTo={{240}}
			{{filePaste this.load accept=ACCEPT}}
			{{on "dragover" this.drop.enter}}
			{{on "dragleave" this.drop.leave}}
			{{on "drop" this.drop.drop}}
		>
			<:sidebar>
				<CanonCanvas
					@aspect={{this.aspect}}
					@background="var(--canon-muted)"
				>
					<div class="riso-frame">
						<div class="riso-area">
							{{#if this.result}}
								<canvas
									class="riso-picture"
									role="img"
									aria-label={{this.viewLabel}}
									{{this.paint
										this.result
										this.shownView
									}}
								></canvas>
							{{else if this.failed}}
								<p
									class="riso-failed"
								>Failed</p>
							{{else if this.loading}}
								<div
									class="riso-busy riso-busy--centre"
								>
									<CanonLoader
									/>
								</div>
							{{else}}{{#unless
									this.source
								}}
									<Slot
										@prompt="Drop an image here"
										@icon="image"
										@accept={{ACCEPT}}
										@dashed={{true}}
										@fills={{true}}
										@over={{this.drop.over}}
										@onFile={{this.load}}
									/>
								{{/unless}}{{/if}}
							{{#if this.busy}}
								<div
									class="riso-busy riso-busy--late
										{{unless
											this.result
											'riso-busy--centre'
										}}"
								>
									<CanonLoader
										@cell={{5}}
										@gap={{1}}
									/>
									<span
										class="riso-percent"
										role="status"
									>{{this.percent}}</span>
									<CanonButton
										class="riso-cancel"
										@kind="cell"
										@icon={{Remove}}
										@label="Cancel"
										@onClick={{this.cancel}}
									/>
								</div>
							{{/if}}
						</div>
						{{#if this.source}}
							<CanonSegmented
								class="riso-view"
								@icons={{VIEW_ICONS}}
								@items={{this.viewNames}}
								@selected={{this.shownView}}
								@onChange={{this.pickView}}
								aria-label="View"
							/>
						{{/if}}
					</div>
				</CanonCanvas>
			</:sidebar>
			<:main>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Source" />
					{{#if this.source}}
						<CanonRow
							class="riso-source"
							@title={{this.source.name}}
							@detail={{this.source.detail}}
							@form="flush"
						>
							<CanonButton
								@kind="cell"
								@text="Clear"
								@icon={{Trash}}
								@onClick={{this.clear}}
							/>
						</CanonRow>
					{{else}}
						<CanonDropZone
							class="riso-drop"
							@prompt="Drop an image"
							@onFiles={{this.loadFiles}}
							{{on "paste" keepPaste}}
						/>
					{{/if}}
				</CanonRows>
				<CanonRows
					class="riso-inks"
					@framed={{true}}
					{{this.grab}}
				>
					<CanonHeading @text="Inks" />
					{{#each this.plates as |plate i|}}
						<div
							class="riso-ink
								{{if
									(is
										this.held
										i
									)
									'riso-ink--held'
								}}"
							style={{inkStyle
								plate.hex
							}}
						>
							<span
								class="riso-grab"
								aria-hidden="true"
							><IconSvg
									@name="grab"
								/></span>
							<CanonRow
								class="riso-ink-row"
								@title={{plate.name}}
								@detail={{plate.hex}}
								@form="flush"
							>
								<CanonButton
									class="riso-up"
									@kind="cell"
									@icon={{Up}}
									@label="Move up"
									@disabled={{is
										i
										0
									}}
									@onClick={{fn
										this.move
										i
										-1
									}}
								/>
								<CanonButton
									class="riso-down"
									@kind="cell"
									@icon={{Down}}
									@label="Move down"
									@disabled={{last
										i
										this.plates
									}}
									@onClick={{fn
										this.move
										i
										1
									}}
								/>
								<CanonButton
									class="riso-remove"
									@kind="cell"
									@icon={{Remove}}
									@label="Remove"
									@disabled={{this.single}}
									@onClick={{fn
										this.remove
										i
									}}
								/>
							</CanonRow>
						</div>
					{{/each}}
					<CanonButton
						class="riso-add"
						@text="Add ink"
						@icon={{Plus}}
						@disabled={{this.full}}
						@onClick={{this.choose}}
						aria-haspopup="dialog"
					/>
					<CanonDialog
						class="riso-inks-dialog"
						@open={{this.choosing}}
						@title="Add ink"
						@onClose={{this.chosen}}
					>
						<:default as |close|>
							{{#if this.customising}}
								<CanonColourWell
									class="riso-custom"
									@label="Custom ink"
									@colour={{this.custom}}
									@onChange={{this.pickCustom}}
								/>
								<CanonButton
									class="riso-add-custom"
									@kind="primary"
									@text="Add"
									@icon={{Plus}}
									@onClick={{fn
										this.addCustom
										close
									}}
								/>
							{{else}}
								<div
									class="riso-swatches"
								>
									{{#each
										INKS_BY_HUE
										as |ink|
									}}
										<button
											type="button"
											class="riso-swatch"
											style={{inkStyle
												ink.hex
											}}
											title={{ink.hex}}
											{{on
												"click"
												(fn
													this.pickInk
													close
													ink
												)
											}}
										>
											<span
												class="riso-swatch-chip"
											></span>
											<span
												class="riso-swatch-name"
											>{{ink.name}}</span>
										</button>
									{{/each}}
								</div>
								<CanonButton
									class="riso-to-custom"
									@kind="primary"
									@text="Custom"
									@icon={{Custom}}
									@onClick={{fn
										this.customise
										true
									}}
								/>
							{{/if}}
						</:default>
						<:footer as |close|>
							{{#if this.customising}}
								<CanonButton
									class="riso-back"
									@text="Back"
									@icon={{Back}}
									@onClick={{fn
										this.customise
										false
									}}
								/>
							{{/if}}
							<CanonButton
								@text="Close"
								@onClick={{fn
									close
									""
								}}
							/>
						</:footer>
					</CanonDialog>
				</CanonRows>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Paper" />
					<CanonColourWell
						class="riso-paper"
						@label="Paper"
						@colour={{this.paper}}
						@onChange={{this.pickPaper}}
					/>
					<CanonRow
						class="riso-dpi"
						@title="Resolution"
						@form="stacked"
						as |titleId|
					>
						<CanonSegmented
							@items={{DPI_NAMES}}
							@selected={{dpiIndex
								this.dpi
							}}
							@onChange={{this.pickDpi}}
							aria-labelledby={{titleId}}
						/>
					</CanonRow>
				</CanonRows>
				{{#each this.plates key="@index" as |plate i|}}
					<CanonRows
						class="riso-plate"
						style={{inkStyle plate.hex}}
						@framed={{true}}
					>
						<CanonHeading
							@text={{plate.name}}
						/>
						<CanonSegmented
							class="riso-screen"
							@items={{SCREEN_NAMES}}
							@selected={{screenIndex
								plate.screen
							}}
							@onChange={{fn
								this.pickScreen
								i
							}}
							aria-label="Screen"
						/>
						{{#if
							(is
								plate.screen
								"halftone"
							)
						}}
							<CanonRow
								class="riso-angle riso-slider"
								@title="Angle"
								@form="flush"
								as |titleId|
							>
								<CanonSlider
									@value={{plate.angle}}
									@min={{0}}
									@max={{90}}
									@step={{1}}
									@readout={{degrees}}
									@labelledBy={{titleId}}
									@onChange={{fn
										this.setAngle
										i
									}}
								/>
							</CanonRow>
							<CanonRow
								class="riso-lpi riso-slider"
								@title="Frequency"
								@form="flush"
								as |titleId|
							>
								<CanonSlider
									@value={{plate.lpi}}
									@min={{20}}
									@max={{150}}
									@step={{1}}
									@readout={{lines}}
									@labelledBy={{titleId}}
									@onChange={{fn
										this.setLpi
										i
									}}
								/>
							</CanonRow>
						{{else if
							(is
								plate.screen
								"dither"
							)
						}}
							<DitherTiles
								class="riso-algorithms"
								@selected={{plate.algorithm}}
								@previews={{previewsOf
									plate
								}}
								@onPick={{fn
									this.pickAlgorithm
									i
								}}
							/>
						{{/if}}
						<CanonRow
							class="riso-gamma riso-slider"
							@title="Gamma"
							@form="flush"
							as |titleId|
						>
							<CanonSlider
								@value={{plate.gamma}}
								@min={{0.3}}
								@max={{3}}
								@step={{0.05}}
								@readout={{hundredths}}
								@labelledBy={{titleId}}
								@onChange={{fn
									this.setGamma
									i
								}}
							/>
						</CanonRow>
						<CanonRow
							class="riso-grain riso-slider"
							@title="Grain"
							@form="flush"
							as |titleId|
						>
							<CanonSlider
								@value={{plate.grain}}
								@labelledBy={{titleId}}
								@onChange={{fn
									this.setGrain
									i
								}}
							/>
						</CanonRow>
					</CanonRows>
				{{/each}}
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Export" />
					{{#if this.exporting}}
						<JobProgress
							@progress={{this.exportProgress}}
							@outcome={{this.exportOutcome}}
							@onCancel={{this.cancel}}
						/>
					{{else}}
						<CanonButton
							class="riso-download"
							@kind="primary"
							@text={{passAlong
								"Download"
							}}
							@icon={{Save}}
							@iconStyle="oversized"
							@disabled={{this.saveDisabled}}
							@onClick={{this.download}}
						/>
					{{/if}}
				</CanonRows>
			</:main>
		</CanonSplit>
	</template>
}
