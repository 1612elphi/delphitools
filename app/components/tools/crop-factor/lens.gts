import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { guidFor } from '@ember/object/internals';
import { htmlSafe } from '@ember/template';
import { modifier } from 'ember-modifier';
import { capture } from 'delphicanon/lib/motion';
import { clamp } from 'delphicanon/lib/number';
import { drawLens, STOPS, type Press } from './lens-geometry';

interface LensSignature {
	Args: {
		lens: string;
		focal: number;
		stop: number;
		tc: number;
		onStop: (stop: number) => void;
		onFocal: (focal: number) => void;
		onTc: (tc: number) => void;
	};
}

const MAX_HEIGHT = 300;
const lastStop = STOPS.length - 1;

const place = (box: {
	left: number;
	top: number;
	width: number;
	height: number;
}) =>
	htmlSafe(
		`left: ${box.left}px; top: ${box.top}px; width: ${box.width}px; height: ${box.height}px`,
	);

// strokes the word upwards while it thickens from thin to regular
const writeOn = modifier((word: SVGGElement) => {
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	const mask = word.querySelector('rect')!;
	const path = word.querySelector<SVGPathElement>('.cf-nox')!;
	const timing: KeyframeAnimationOptions = {
		duration: 1300,
		delay: 300,
		easing: 'cubic-bezier(0.45, 0, 0.2, 1)',
		fill: 'backwards',
	};
	const bottom = mask.y.baseVal.value + mask.height.baseVal.value;
	// offset 0: a lone keyframe is otherwise the end
	mask.animate([{ y: `${bottom}px`, height: '0px', offset: 0 }], timing);
	path.animate([{ d: `path("${path.dataset['thin']}")`, offset: 0 }], {
		...timing,
		duration: 1700,
	});
});

export default class Lens extends Component<LensSignature> {
	@tracked width = 0;
	@tracked ringPosition?: number;

	clipId = `${guidFor(this)}-nox`;

	get height() {
		return clamp(this.width * 0.62, 180, MAX_HEIGHT);
	}

	@cached
	get drawing() {
		const { lens, focal, stop, tc } = this.args;
		return drawLens({
			lens,
			focal,
			stop,
			tc,
			width: this.width,
			height: this.height,
			ringPosition: this.ringPosition,
		});
	}

	get viewBox() {
		return `0 0 ${this.width} ${this.height}`;
	}

	get style() {
		return htmlSafe(`height: ${this.height}px`);
	}

	get stopIndex() {
		return STOPS.indexOf(this.args.stop);
	}

	get stopText() {
		return `f/${this.args.stop}`;
	}

	measure = modifier((element: HTMLElement) => {
		const observer = new ResizeObserver(([entry]) => {
			this.width = Math.round(entry!.contentRect.width);
		});
		observer.observe(element);
		return () => observer.disconnect();
	});

	turnTo(position: number) {
		const stop = STOPS[Math.round(clamp(position, 0, lastStop))]!;
		if (stop !== this.args.stop) this.args.onStop(stop);
	}

	key = (event: KeyboardEvent) => {
		const next = {
			ArrowUp: this.stopIndex + 1,
			ArrowRight: this.stopIndex + 1,
			ArrowDown: this.stopIndex - 1,
			ArrowLeft: this.stopIndex - 1,
			Home: 0,
			End: lastStop,
		}[event.key];
		if (next === undefined) return;
		event.preventDefault();
		this.turnTo(next);
	};

	press = ({ kind, value }: Press) => {
		if (kind === 'tc') this.args.onTc(value);
		else this.args.onFocal(value);
	};

	// template-lint forbids binding pointerdown
	turn = modifier((ring: HTMLElement) => {
		let pointer: number | undefined;
		let startY = 0;
		let startPosition = 0;
		let moved = false;

		const down = (event: PointerEvent) => {
			if (event.button !== 0) return;
			pointer = event.pointerId;
			startY = event.clientY;
			startPosition = this.stopIndex;
			moved = false;
			capture(ring, pointer);
		};
		const move = (event: PointerEvent) => {
			if (event.pointerId !== pointer) return;
			const dy = event.clientY - startY;
			if (!moved && Math.abs(dy) <= 3) return;
			moved = true;
			const position = clamp(
				startPosition + dy / this.drawing.ring.stepPx,
				0,
				lastStop,
			);
			this.ringPosition = position;
			this.turnTo(position);
		};
		const end = (event: PointerEvent) => {
			if (event.pointerId !== pointer) return;
			pointer = undefined;
			this.ringPosition = undefined;
			if (moved || event.type !== 'pointerup') return;
			const { labels, top } = this.drawing.ring;
			const y =
				top +
				event.clientY -
				ring.getBoundingClientRect().top;
			const nearest = labels.reduce((best, label) =>
				Math.abs(label.y - y) < Math.abs(best.y - y)
					? label
					: best,
			);
			this.turnTo(nearest.index);
		};
		ring.addEventListener('pointerdown', down);
		ring.addEventListener('pointermove', move);
		ring.addEventListener('pointerup', end);
		ring.addEventListener('pointercancel', end);
		return () => {
			ring.removeEventListener('pointerdown', down);
			ring.removeEventListener('pointermove', move);
			ring.removeEventListener('pointerup', end);
			ring.removeEventListener('pointercancel', end);
		};
	});

	<template>
		<div
			class="cf-lens"
			role="group"
			aria-label={{this.drawing.name}}
			style={{this.style}}
			{{this.measure}}
		>
			{{#if this.width}}
				<svg
					viewBox={{this.viewBox}}
					aria-hidden="true"
				>
					<path
						class="cf-shade"
						d={{this.drawing.shade}}
					/>
					<path
						class="cf-thin"
						d={{this.drawing.thin}}
					/>
					<path
						class="cf-ink"
						d={{this.drawing.ink}}
					/>
					<path
						class="cf-accent"
						d={{this.drawing.accent}}
					/>
					{{#if this.drawing.nox}}
						<g {{writeOn}}>
							<clipPath
								id={{this.clipId}}
							><rect
									x={{this.drawing.nox.box.left}}
									y={{this.drawing.nox.box.top}}
									width={{this.drawing.nox.box.width}}
									height={{this.drawing.nox.box.height}}
								/></clipPath>
							<path
								class="cf-nox"
								d={{this.drawing.nox.path}}
								data-thin={{this.drawing.nox.thin}}
								clip-path="url(#{{this.clipId}})"
							/>
						</g>
					{{/if}}
					{{#each
						this.drawing.engravings key="id"
						as |mark|
					}}
						<text
							class="cf-mark
								{{mark.classes}}"
							transform={{mark.transform}}
							font-size={{mark.size}}
							fill-opacity={{mark.opacity}}
							letter-spacing={{mark.spacing}}
							text-anchor="middle"
							dominant-baseline="central"
						>{{mark.text}}</text>
					{{/each}}
				</svg>
				{{! the slider and the teleconverter cells do the same from the keyboard }}
				{{#each this.drawing.presses as |press|}}
					<button
						type="button"
						class="cf-press"
						tabindex="-1"
						aria-hidden="true"
						data-kind={{press.kind}}
						data-value={{press.value}}
						style={{place press}}
						{{on
							"click"
							(fn this.press press)
						}}
					></button>
				{{/each}}
				<div
					class="cf-ring"
					role="slider"
					tabindex="0"
					aria-label="Aperture"
					aria-orientation="vertical"
					aria-valuemin="0"
					aria-valuemax={{lastStop}}
					aria-valuenow={{this.stopIndex}}
					aria-valuetext={{this.stopText}}
					style={{place this.drawing.ring}}
					{{on "keydown" this.key}}
					{{this.turn}}
				></div>
			{{/if}}
		</div>
	</template>
}
