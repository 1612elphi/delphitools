import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import { htmlSafe } from '@ember/template';
import { modifier } from 'ember-modifier';
import CanonButton from 'delphicanon/components/canon-button';
import CanonFigure from 'delphicanon/components/canon-figure';
import { reducedMotion } from 'delphicanon/lib/motion';
import { attach, hide, isOpen } from 'delphicanon/lib/popover';
import { IconSvg } from 'delphitools-v2/components/icon';
import MarkedEditor, {
	reportHeight,
} from 'delphitools-v2/components/tools/media/marked-editor';
import Card from 'delphitools-v2/components/tools/unicode-inspector/card';
import {
	codePointRows,
	escapeHtml,
	inspectView,
	tracePath,
	type Mark,
	type Piece,
} from 'delphitools-v2/components/tools/unicode-inspector/inspect';
import {
	loadNames,
	type UnicodeNames,
} from 'delphitools-v2/components/tools/unicode-inspector/names';

interface PictureSignature {
	Args: {
		text: string;
		pieces: Piece[];
		marks: Mark[];
		flags: number;
		/** A file is being dragged over the tool. */
		over: boolean;
		onInput: (text: string) => void;
		onHeight: (height: number) => void;
	};
}

const PasteIcon = <template><IconSvg @name="clipboard" /></template>;
const ClearIcon = <template><IconSvg @name="trash-2" /></template>;
const InspectIcon = <template><IconSvg @name="scan-line" /></template>;

/** The pass: tracers split this many landings between them, round-robin. */
const tracerCount = 3;
const targetCap = 9;
// the random landings on text with nothing flagged
const idleTargets = 6;
const travelMs = 560;
const fadeMs = 140;
const svgNs = 'http://www.w3.org/2000/svg';
/** The fading trail: stacked dashes, longest and faintest first. */
const trails = [
	{ length: 64, width: 2, opacity: 0.2 },
	{ length: 34, width: 2, opacity: 0.45 },
	{ length: 14, width: 2.5, opacity: 0.9 },
];
const headSize = 5;

/** Index of the first element of `list`, in reading order, whose box passes `test`. */
function firstWhere(
	list: ArrayLike<Element>,
	test: (box: DOMRect) => boolean,
): number {
	let lo = 0;
	let hi = list.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (test(list[mid]!.getBoundingClientRect())) hi = mid;
		else lo = mid + 1;
	}
	return lo;
}

export default class Picture extends Component<PictureSignature> {
	@tracked inspecting = false;
	@tracked scanning = false;
	@tracked card?: { start: number; end: number };
	@tracked picked = 0;
	@tracked names?: UnicodeNames;

	#panel?: HTMLElement;
	#layer?: HTMLElement;
	#active?: HTMLElement;
	#detach?: () => void;
	#scanTimer?: number;

	get flagsText() {
		return this.args.flags.toLocaleString();
	}

	get empty() {
		return !this.args.text;
	}

	get inspectOn() {
		return this.inspecting && !this.empty;
	}

	// one string, not a span per piece: Glimmer takes seconds over 40k pieces
	get marked() {
		let html = '';
		for (const { text, kinds } of this.args.pieces)
			html += kinds.length
				? `<span class="ui-mark${kinds.map((k) => ` ui-mark--${k}`).join('')}">${escapeHtml(text)}</span>`
				: escapeHtml(text);
		return htmlSafe(html);
	}

	@cached
	get view() {
		return this.inspectOn
			? inspectView(this.args.text, this.args.marks)
			: undefined;
	}

	get viewHtml() {
		return htmlSafe(this.view?.html ?? '');
	}

	get rows() {
		const { card } = this;
		return card
			? codePointRows(
					this.args.text,
					card.start,
					card.end,
					this.args.marks,
					64,
				)
			: [];
	}

	get cluster() {
		const { card } = this;
		return card ? this.args.text.slice(card.start, card.end) : '';
	}

	paste = async () => {
		const text = await navigator.clipboard
			.readText()
			.catch(() => '');
		if (text && !this.isDestroying) this.args.onInput(text);
	};

	/** Typing happens only out of inspect mode, so an emptied text cannot drop back into it. */
	typed = (text: string) => {
		this.closeCard();
		this.inspecting = false;
		this.args.onInput(text);
	};

	clear = () => this.typed('');

	toggleInspect = () => {
		this.closeCard();
		window.clearTimeout(this.#scanTimer);
		this.inspecting = !this.inspecting;
		this.scanning = this.inspecting && !reducedMotion();
		if (!this.inspecting) return;
		void loadNames().then((names) => {
			if (!this.isDestroying) this.names = names;
		});
	};

	/** Runs again for each new view, whose characters the open card no longer points at. */
	layer = modifier((layer: HTMLElement, [view]: [unknown]) => {
		void view;
		this.#layer = layer;
		if (this.#panel) hide(this.#panel);
	});

	/**
	 * The pass: tracers leave the Inspect button and run right-angled traces,
	 * in reading order, to the flagged characters on screen (a spread of
	 * them when there are many, a few random characters when there are
	 * none), split between them round-robin. Each landing lights its
	 * character. Reads every box first, then only animates.
	 */
	tracers = modifier((overlay: SVGSVGElement) => {
		const picture = overlay.parentElement!;
		const layer = picture.querySelector('.ui-inspect')!;
		const scroller = picture.querySelector('.ui-picture-scroll')!;
		const button = picture.querySelector('.ui-inspect-toggle')!;
		const flagged = layer.querySelectorAll<HTMLElement>('.ui-mark');
		const list = flagged.length
			? flagged
			: (layer.children as HTMLCollectionOf<HTMLElement>);
		const view = scroller.getBoundingClientRect();
		const top = Math.max(view.top, 0);
		const bottom = Math.min(view.bottom, window.innerHeight);
		const from = firstWhere(list, (box) => box.bottom > top);
		const to = firstWhere(list, (box) => box.top >= bottom);
		const shown = Math.max(0, to - from);
		let picks: number[];
		if (flagged.length) {
			// one landing per run of flagged characters, so a flagged word is one stop
			const runs: number[] = [];
			for (let i = from; i < to; i++)
				if (
					!list[
						i
					]!.previousElementSibling?.classList.contains(
						'ui-mark',
					)
				)
					runs.push(i);
			const count = Math.min(targetCap, runs.length);
			picks =
				count === 1
					? [runs[0]!]
					: Array.from(
							{ length: count },
							(_, i) =>
								runs[
									Math.round(
										(i *
											(runs.length -
												1)) /
											(count -
												1),
									)
								]!,
						);
		} else {
			const chosen = new Set<number>();
			while (chosen.size < Math.min(idleTargets, shown))
				chosen.add(
					from +
						Math.floor(
							Math.random() * shown,
						),
				);
			picks = [...chosen].sort((a, b) => a - b);
		}
		const end = () => {
			if (!this.isDestroying) this.scanning = false;
		};
		if (!picks.length) {
			this.#scanTimer = window.setTimeout(end);
			return;
		}
		const origin = picture.getBoundingClientRect();
		const centre = (box: DOMRect) => ({
			x: Math.round(box.left + box.width / 2 - origin.left),
			y: Math.round(box.top + box.height / 2 - origin.top),
		});
		const start = centre(button.getBoundingClientRect());
		const stops = picks.map((i) => ({
			el: list[i]!,
			at: centre(list[i]!.getBoundingClientRect()),
		}));

		const total = travelMs + fadeMs;
		const timing = {
			duration: travelMs,
			fill: 'forwards',
		} as const;
		const tracers = Math.min(tracerCount, stops.length);
		for (let t = 0; t < tracers; t++) {
			const mine = stops.filter((_, i) => i % tracers === t);
			// side by side as they leave the button
			const exit = {
				x: start.x + (t - (tracers - 1) / 2) * 6,
				y: start.y,
			};
			const path = tracePath([
				exit,
				...mine.map((stop) => stop.at),
			]);
			// distance along the trace to each of its stops
			const arrivals: number[] = [];
			let length = 0;
			for (let i = 1; i < path.length; i++) {
				const a = path[i - 1]!;
				const b = path[i]!;
				length +=
					Math.abs(b.x - a.x) +
					Math.abs(b.y - a.y);
				const next = mine[arrivals.length]?.at;
				if (next && b.x === next.x && b.y === next.y)
					arrivals.push(length);
			}
			const group = document.createElementNS(svgNs, 'g');
			group.setAttribute('class', 'ui-tracer');
			const points = path
				.map((p) => `${p.x},${p.y}`)
				.join(' ');
			// the trail dashes, then the head as a dot of square cap
			for (const dash of [
				...trails,
				{ length: 0.01, width: headSize, opacity: 1 },
			]) {
				const line = document.createElementNS(
					svgNs,
					'polyline',
				);
				line.setAttribute('points', points);
				line.setAttribute(
					'stroke-width',
					String(dash.width),
				);
				line.setAttribute(
					'stroke-opacity',
					String(dash.opacity),
				);
				line.setAttribute(
					'stroke-dasharray',
					`${dash.length} ${length + dash.length + headSize}`,
				);
				group.append(line);
				line.animate(
					[
						{
							strokeDashoffset:
								dash.length,
						},
						{
							strokeDashoffset:
								dash.length -
								length,
						},
					],
					timing,
				);
			}
			overlay.append(group);
			group.animate(
				[
					{ opacity: 1 },
					{
						opacity: 1,
						offset: travelMs / total,
					},
					{ opacity: 0 },
				],
				{ duration: total, fill: 'forwards' },
			);
			// constant speed: each landing at its share of the trace
			mine.forEach(({ el }, i) => {
				el.style.animationDelay = `${Math.round((travelMs * arrivals[i]!) / Math.max(length, 1))}ms`;
				el.classList.add('ui-lit');
			});
		}
		this.#scanTimer = window.setTimeout(end, total);
		return () => window.clearTimeout(this.#scanTimer);
	});

	panel = modifier((panel: HTMLElement) => {
		this.#panel = panel;
		const toggle = (event: Event) => {
			if ((event as ToggleEvent).newState === 'closed')
				this.forget();
		};
		panel.addEventListener('toggle', toggle);
		return () => {
			panel.removeEventListener('toggle', toggle);
			this.#detach?.();
		};
	});

	forget() {
		this.#active?.classList.remove('ui-active');
		this.#active = undefined;
		this.card = undefined;
	}

	closeCard() {
		if (this.#panel) hide(this.#panel);
		this.forget();
	}

	open(element: HTMLElement) {
		const layer = this.#layer!;
		const index = Array.prototype.indexOf.call(
			layer.children,
			element,
		);
		const range = this.view?.ranges[index];
		if (!range || !this.#panel) return;
		this.#active?.classList.remove('ui-active');
		element.classList.add('ui-active');
		this.#active = element;
		this.card = { start: range[0], end: range[1] };
		this.picked = 0;
		this.#detach?.();
		this.#detach = attach(this.#panel, element, {
			placement: 'bottom',
			returnFocus: () => layer,
		});
		if (!isOpen(this.#panel)) this.#panel.showPopover();
	}

	pick = (event: MouseEvent) => {
		const element = (event.target as Element).closest('i');
		if (element instanceof HTMLElement) this.open(element);
	};

	pickPoint = (index: number) => {
		this.picked = index;
	};

	/** Arrows walk the characters, the card following; Enter or Space opens it. */
	key = (event: KeyboardEvent) => {
		const layer = this.#layer!;
		const active = this.#active;
		let next: Element | null | undefined;
		if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
			next = active
				? active.nextElementSibling
				: layer.firstElementChild;
		else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
			next = active
				? active.previousElementSibling
				: layer.lastElementChild;
		else if (event.key === 'Enter' || event.key === ' ')
			next = active ?? layer.firstElementChild;
		else return;
		event.preventDefault();
		if (!(next instanceof HTMLElement)) return;
		next.scrollIntoView({ block: 'nearest' });
		this.open(next);
	};

	<template>
		<div
			class="ui-picture
				{{if this.inspectOn 'ui-picture--inspecting'}}
				{{if this.scanning 'ui-picture--scanning'}}
				{{if @over 'ui-picture--over'}}"
		>
			<div class="ui-picture-head">
				<span class="ui-picture-figure">
					<CanonFigure
						@text={{this.flagsText}}
						@size={{26}}
						@colour={{if
							@flags
							"var(--canon-destructive)"
							"var(--canon-muted-foreground)"
						}}
					/>
					<span
						class="ui-picture-word"
					>Flags</span>
				</span>

				<span class="ui-picture-tools">
					<CanonButton
						class="ui-inspect-toggle"
						@kind="segment"
						@text="Inspect"
						@icon={{InspectIcon}}
						@selected={{this.inspectOn}}
						@disabled={{this.empty}}
						@onClick={{this.toggleInspect}}
						aria-pressed={{if
							this.inspectOn
							"true"
							"false"
						}}
					/>
					<CanonButton
						@kind="cell"
						@label="Paste"
						@icon={{PasteIcon}}
						@onClick={{this.paste}}
					/>
					<CanonButton
						@kind="cell"
						@label="Clear"
						@icon={{ClearIcon}}
						@disabled={{this.empty}}
						@onClick={{this.clear}}
					/>
				</span>
			</div>
			<div class="ui-picture-scroll">
				<div
					class="ui-picture-page"
					{{reportHeight @onHeight}}
				>
					<MarkedEditor
						class="ui-picture-text"
						@text={{@text}}
						@placeholder="Type or paste"
						@label="Text"
						@onInput={{this.typed}}
						inert={{this.inspectOn}}
					>
						{{~this.marked~}}
					</MarkedEditor>
					{{#if this.inspectOn}}
						<div
							class="ui-inspect ui-picture-text"
							role="group"
							aria-label="Characters"
							tabindex="0"
							{{this.layer this.view}}
							{{on "click" this.pick}}
							{{on
								"keydown"
								this.key
							}}
						>{{this.viewHtml}}</div>

					{{/if}}
					<div
						class="canon-popover ui-card-panel"
						popover="auto"
						role="dialog"
						aria-label="Character"
						{{this.panel}}
					>
						{{#if this.card}}
							<Card
								@cluster={{this.cluster}}
								@rows={{this.rows}}
								@picked={{this.picked}}
								@onPick={{this.pickPoint}}
								@names={{this.names}}
							/>
						{{/if}}
					</div>
				</div>
			</div>
			{{#if this.scanning}}
				<svg
					class="ui-tracers"
					aria-hidden="true"
					{{this.tracers}}
				></svg>
			{{/if}}
		</div>
	</template>
}
