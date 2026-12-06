import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { htmlSafe } from '@ember/template';
import { modifier } from 'ember-modifier';
import CanonLoader from 'delphicanon/components/canon-loader';
import sidewaysPan from 'delphicanon/modifiers/canon-sideways-pan';
import { IconSvg } from 'delphitools-v2/components/icon';
import Slot from 'delphitools-v2/components/tools/media/slot';
import type {
	Frame,
	Rect,
	Size,
} from 'delphitools-v2/components/tools/image-diff/diff';
import {
	sideAspect,
	stacks,
} from 'delphitools-v2/components/tools/image-diff/diff';

export type SideId = 'a' | 'b';
export type Mode = 'swipe' | 'onion' | 'difference' | 'side';

export interface Shown {
	url: string;
	size: Size;
}

interface PictureSignature {
	Args: {
		a?: Shown;
		b?: Shown;
		frame?: Frame;
		mode: Mode;
		split: number;
		opacity: number;
		heatmap?: ImageData;
		box?: Rect | null;
		busy: boolean;
		over: boolean;
		onFile: (side: SideId, file: File) => void;
		onSplit: (split: number) => void;
	};
}

const percent = (value: number) => `${Math.round(value * 10000) / 100}%`;

function placed(rect: Rect, frame: Size) {
	return htmlSafe(
		`left: ${percent(rect.x / frame.width)}; top: ${percent(rect.y / frame.height)}; width: ${percent(rect.width / frame.width)}; height: ${percent(rect.height / frame.height)}`,
	);
}

const nudge = 0.05;

const paint = modifier(
	(canvas: HTMLCanvasElement, [heatmap]: [ImageData | undefined]) => {
		if (!heatmap) return;
		canvas.width = heatmap.width;
		canvas.height = heatmap.height;
		canvas.getContext('2d')?.putImageData(heatmap, 0, 0);
	},
);

export default class Picture extends Component<PictureSignature> {
	get comparing() {
		return !!(this.args.a && this.args.b && this.args.frame);
	}

	get halves() {
		return (['a', 'b'] as SideId[]).map((id) => ({
			id,
			label: id.toUpperCase(),
			shown: this.args[id],
			style: this.args.frame
				? placed(this.args.frame[id], this.args.frame)
				: undefined,
		}));
	}

	get frameStyle() {
		const { frame, mode } = this.args;
		if (!frame) return undefined;
		const aspect =
			mode === 'side'
				? sideAspect(frame)
				: frame.width / frame.height;
		return htmlSafe(`--idiff-aspect: ${aspect}`);
	}

	get stacked() {
		return !!this.args.frame && stacks(this.args.frame);
	}

	get aStyle() {
		const { frame } = this.args;
		return frame && placed(frame.a, frame);
	}

	get bStyle() {
		const { frame } = this.args;
		return frame && placed(frame.b, frame);
	}

	get boxStyle() {
		const { frame, box } = this.args;
		return frame && box ? placed(box, frame) : undefined;
	}

	get layerStyle() {
		const { mode, split, opacity } = this.args;
		if (mode === 'onion') return htmlSafe(`opacity: ${opacity}`);
		return htmlSafe(`--idiff-split: ${split}`);
	}

	get percent() {
		return Math.round(this.args.split * 100);
	}

	get valueText() {
		return `${this.percent}%`;
	}

	get swipe() {
		return this.args.mode === 'swipe';
	}

	get onion() {
		return this.args.mode === 'onion';
	}

	get difference() {
		return this.args.mode === 'difference';
	}

	get side() {
		return this.args.mode === 'side';
	}

	slide(element: HTMLElement, clientX: number) {
		const box = element.getBoundingClientRect();
		if (box.width <= 0) return;
		let share = (clientX - box.left) / box.width;
		if (getComputedStyle(element).direction === 'rtl')
			share = 1 - share;
		this.args.onSplit(Math.min(Math.max(share, 0), 1));
	}

	onMove = (event: PointerEvent) =>
		this.slide(event.currentTarget as HTMLElement, event.clientX);

	onClick = (event: MouseEvent) =>
		this.slide(event.currentTarget as HTMLElement, event.clientX);

	onKey = (event: KeyboardEvent) => {
		const element = event.currentTarget as HTMLElement;
		const sign =
			getComputedStyle(element).direction === 'rtl' ? -1 : 1;
		const step = {
			ArrowRight: nudge * sign,
			ArrowLeft: -nudge * sign,
			ArrowUp: nudge,
			ArrowDown: -nudge,
			Home: -1,
			End: 1,
		}[event.key];
		if (step === undefined) return;
		event.preventDefault();
		this.args.onSplit(
			Math.min(Math.max(this.args.split + step, 0), 1),
		);
	};

	dropOn = (side: SideId, event: DragEvent) => {
		const file = [...(event.dataTransfer?.files ?? [])].find((f) =>
			f.type.startsWith('image/'),
		);
		if (!file) return;
		event.preventDefault();
		this.args.onFile(side, file);
	};

	<template>
		{{! template-lint-disable no-invalid-interactive require-presentational-children }}
		<div class="idiff-picture">
			{{#if this.comparing}}
				<div class="idiff-area">
					{{#if this.swipe}}
						<div
							class="idiff-frame idiff-frame--swipe"
							style={{this.frameStyle}}
							role="slider"
							tabindex="0"
							aria-label="A, B"
							aria-valuemin="0"
							aria-valuemax="100"
							aria-valuenow={{this.percent}}
							aria-valuetext={{this.valueText}}
							{{sidewaysPan
								onMove=this.onMove
							}}
							{{on
								"click"
								this.onClick
							}}
							{{on
								"keydown"
								this.onKey
							}}
						>
							<img
								class="idiff-image"
								src={{@a.url}}
								style={{this.aStyle}}
								alt=""
								draggable="false"
							/>
							<div
								class="idiff-layer idiff-layer--clipped"
								style={{this.layerStyle}}
							>
								<img
									class="idiff-image"
									src={{@b.url}}
									style={{this.bStyle}}
									alt=""
									draggable="false"
								/>
							</div>
							{{#if this.boxStyle}}
								<span
									class="idiff-box"
									style={{this.boxStyle}}
								></span>
							{{/if}}
							<span
								class="idiff-divider"
								style={{this.layerStyle}}
							></span>
							<span
								class="idiff-grip"
								style={{this.layerStyle}}
							><IconSvg
									@name="arrow-left-right"
								/></span>
							<span
								class="idiff-tag idiff-tag--a"
							>A</span>
							<span
								class="idiff-tag idiff-tag--b"
							>B</span>
						</div>
					{{else if this.onion}}
						<div
							class="idiff-frame idiff-frame--onion"
							style={{this.frameStyle}}
							role="img"
							aria-label="A, B"
						>
							<img
								class="idiff-image"
								src={{@a.url}}
								style={{this.aStyle}}
								alt=""
								draggable="false"
							/>
							<div
								class="idiff-layer"
								style={{this.layerStyle}}
							>
								<img
									class="idiff-image"
									src={{@b.url}}
									style={{this.bStyle}}
									alt=""
									draggable="false"
								/>
							</div>
							{{#if this.boxStyle}}
								<span
									class="idiff-box"
									style={{this.boxStyle}}
								></span>
							{{/if}}
						</div>
					{{else if this.difference}}
						<div
							class="idiff-frame idiff-frame--difference"
							style={{this.frameStyle}}
						>
							<canvas
								class="idiff-heatmap"
								role="img"
								aria-label="Difference"
								{{paint
									@heatmap
								}}
							></canvas>
							{{#if this.boxStyle}}
								<span
									class="idiff-box"
									style={{this.boxStyle}}
								></span>
							{{/if}}
						</div>
					{{else}}
						<div
							class="idiff-frame idiff-frame--side
								{{if
									this.stacked
									'idiff-frame--stacked'
								}}"
							style={{this.frameStyle}}
						>
							{{#each
								this.halves
								key="id"
								as |half|
							}}
								<div
									class="idiff-pane"
									role="img"
									aria-label={{half.label}}
								>
									<img
										class="idiff-image"
										src={{half.shown.url}}
										style={{half.style}}
										alt=""
										draggable="false"
									/>
									{{#if
										this.boxStyle
									}}
										<span
											class="idiff-box"
											style={{this.boxStyle}}
										></span>
									{{/if}}
									<span
										class="idiff-tag idiff-tag--a"
									>{{half.label}}</span>
								</div>
							{{/each}}
						</div>
					{{/if}}
				</div>
				{{#if @busy}}
					<CanonLoader class="idiff-busy" />
				{{/if}}
			{{else}}
				<div class="idiff-halves">
					{{#each this.halves key="id" as |half|}}
						<div
							class="idiff-half"
							{{on
								"drop"
								(fn
									this.dropOn
									half.id
								)
							}}
						>
							{{#if half.shown}}
								<img
									class="idiff-thumb"
									src={{half.shown.url}}
									alt={{half.label}}
									draggable="false"
								/>
							{{else}}
								<Slot
									class="idiff-slot idiff-slot--{{half.id}}"
									@prompt="Drop an image here"
									@icon="image"
									@accept="image/*"
									@dashed={{true}}
									@fills={{true}}
									@over={{@over}}
									@onFile={{fn
										@onFile
										half.id
									}}
								/>
							{{/if}}
							<span
								class="idiff-tag idiff-tag--a"
								aria-hidden="true"
							>{{half.label}}</span>
						</div>
					{{/each}}
				</div>
			{{/if}}
		</div>
	</template>
}
