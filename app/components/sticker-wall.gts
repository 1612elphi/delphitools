import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import { htmlSafe } from '@ember/template';
import { concat, hash } from '@ember/helper';
import { and } from 'ember-truth-helpers';
import type { TOC } from '@ember/component/template-only';
import { isDestroying } from '@ember/destroyable';
import {
	FOLD_REACH,
	peelGeometry,
	type Point,
} from 'delphitools-v2/lib/sticker-peel';
import './sticker-wall.css';

interface Sticker {
	file: string;
	label: string;
	rot: number;
	width: string;
	align: 'flex-start' | 'center' | 'flex-end';
}

const WALL_STICKERS: Sticker[] = [
	{
		file: 'chant',
		label: 'no login, no fee, these tools stay free',
		rot: 4,
		width: 'clamp(180px, 42vw, 260px)',
		align: 'center',
	},
	{
		file: 'trans',
		label: "I had my files' gender transed at delphi.tools",
		rot: -7,
		width: 'clamp(96px, 22vw, 132px)',
		align: 'flex-start',
	},
	{
		file: 'marker',
		label: 'delphi, sketched',
		rot: 6,
		width: 'clamp(120px, 30vw, 158px)',
		align: 'flex-end',
	},
	{
		file: 'policy',
		label: 'privacy policy: no data collected',
		rot: -4,
		width: 'clamp(170px, 40vw, 240px)',
		align: 'flex-start',
	},
	{
		file: 'saas-h8r',
		label: 'certified SaaS h8r',
		rot: 5,
		width: 'clamp(120px, 30vw, 158px)',
		align: 'flex-end',
	},
];

const LOUSY_STICKER = {
	rot: -2.5,
	width: 'min(100%, 360px)',
	align: 'center',
} as const;

function downloadSticker(file: string) {
	const base = file.split('/').pop() ?? file;
	const a = document.createElement('a');
	a.href = `/stickers/${file}@2x.png`;
	a.download = `delphitools-${base}-sticker.png`;
	a.setAttribute('aria-hidden', 'true');
	document.body.appendChild(a);
	a.click();
	a.remove();
}

const polygon = (points: Point[]) =>
	`polygon(${points.map(({ x, y }) => `${x}px ${y}px`).join()})`;

const liftShadow = (alpha: number) =>
	`drop-shadow(0px 8px 10px rgba(0, 0, 0, ${alpha}))`;

/** Folds the lower right corner over, lifts the sticker off, then drops it back into its silhouette. */
function peel(
	gsap: typeof import('gsap').gsap,
	button: HTMLElement,
	onComplete: () => void,
) {
	const part = (name: string) =>
		button.querySelector<HTMLElement>(`.dt-sticker-${name}`)!;
	const silhouette = part('silhouette');
	const peeled = part('peeled');
	const face = part('img');
	const flapHolder = part('flap-holder');
	const flap = part('flap');
	const { offsetWidth: width, offsetHeight: height } = face;
	const fold = { progress: 0 };
	const draw = () => {
		const geometry = peelGeometry(width, height, fold.progress);
		face.style.clipPath = polygon(geometry.stuck);
		flap.style.clipPath = polygon(geometry.flap);
		flap.style.transform = `matrix(${geometry.matrix.join()})`;
		flap.style.setProperty('--dt-fold', String(fold.progress));
	};
	// gradient line along the diagonal, as the fold runs across it
	flap.style.setProperty(
		'--dt-sheen-angle',
		`${Math.atan2(width, -height)}rad`,
	);
	draw();
	return gsap
		.timeline({ onComplete })
		.set(button, { zIndex: 1 })
		.set([silhouette, flapHolder], { display: 'block' })
		.to(fold, {
			progress: FOLD_REACH,
			duration: 0.7,
			ease: 'power2.inOut',
			onUpdate: draw,
		})
		.fromTo(
			peeled,
			{ filter: liftShadow(0) },
			{
				y: -height / 2,
				rotation: -7,
				scale: 1.08,
				opacity: 0,
				filter: liftShadow(0.3),
				duration: 0.4,
				ease: 'power2.in',
			},
		)
		.set(
			face,
			{ opacity: 0, scale: 1.12, clearProps: 'clipPath' },
			'+=0.5',
		)
		.set(peeled, { clearProps: 'all' })
		.set(flapHolder, { clearProps: 'display' })
		.to(face, {
			scale: 1,
			duration: 0.6,
			ease: 'elastic.out(1, 0.5)',
		})
		.to(face, { opacity: 1, duration: 0.15 }, '<')
		.set(silhouette, { clearProps: 'display' }, '<0.2')
		.set(face, { clearProps: 'transform,opacity' })
		.set(button, { clearProps: 'zIndex' });
}

interface StickerButtonSignature {
	Element: HTMLButtonElement;
	Args: {
		sticker: Sticker;
		caption?: string;
	};
}

class StickerButton extends Component<StickerButtonSignature> {
	@tracked loaded = false;
	@tracked failed = false;
	#peel: ReturnType<typeof peel> | null = null;
	#peeling = false;

	get style() {
		return htmlSafe(
			`--dt-sticker-rot: ${this.args.sticker.rot}deg; --dt-sticker-src: url("${this.src}"); width: ${this.args.sticker.width}; align-self: ${this.args.sticker.align};`,
		);
	}

	get src(): string {
		return `/stickers/${this.args.sticker.file}.png`;
	}

	willDestroy() {
		super.willDestroy();
		this.#peel?.kill();
	}

	handleLoad = () => {
		this.loaded = true;
	};

	handleError = () => {
		this.failed = true;
	};

	handleClick = async (event: MouseEvent) => {
		if (this.#peeling) return;
		downloadSticker(this.args.sticker.file);
		if (
			window.matchMedia('(prefers-reduced-motion: reduce)')
				.matches
		) {
			return;
		}
		const button = event.currentTarget as HTMLButtonElement;
		this.#peeling = true;
		const gsap = await import('gsap').then(
			(m) => m.gsap,
			() => undefined,
		);
		if (!gsap || isDestroying(this)) {
			this.#peeling = false;
			return;
		}
		this.#peel = peel(gsap, button, () => {
			this.#peel = null;
			this.#peeling = false;
		});
	};

	<template>
		{{#unless this.failed}}
			<button
				type="button"
				class="dt-sticker-btn"
				style={{this.style}}
				aria-label="Peel off and download the {{@sticker.label}} sticker"
				title="Peel me off!"
				...attributes
				{{on "click" this.handleClick}}
			>
				<span
					class="dt-sticker-lift
						{{unless
							this.loaded
							'is-hidden'
						}}"
				>
					<span
						class="dt-sticker-silhouette"
					></span>
					<span class="dt-sticker-peeled">
						<img
							src={{this.src}}
							alt=""
							class="dt-sticker-img"
							draggable={{false}}
							loading="lazy"
							decoding="async"
							{{on
								"load"
								this.handleLoad
							}}
							{{on
								"error"
								this.handleError
							}}
						/>
						<span
							class="dt-sticker-flap-holder"
						>
							<span
								class="dt-sticker-flap"
							></span>
						</span>
					</span>
				</span>
			</button>
			{{#if (and this.loaded @caption)}}
				<p class="dt-sticker-caption">{{@caption}}</p>
			{{/if}}
		{{/unless}}
	</template>
}

interface PeelStickerSignature {
	Args: {
		tool: string;
		label: string;
	};
}

const TOOL_STICKER_CAPTION = 'Have a sticker! Peel it off to download.';

const PeelSticker: TOC<PeelStickerSignature> = <template>
	<StickerButton
		@sticker={{hash
			file=(concat "lousy/" @tool)
			label=@label
			rot=LOUSY_STICKER.rot
			width=LOUSY_STICKER.width
			align=LOUSY_STICKER.align
		}}
		@caption={{TOOL_STICKER_CAPTION}}
		aria-label="Sticker"
		{{! @glint-expect-error: ARIA 1.3, not in glint's attribute list }}
		aria-description={{@label}}
	/>
</template>;

const WALL_HEADING = 'Stickers';

const WALL_BLURB =
	"Free for the taking. Peel one off and it'll download a high-res PNG for you to print it yourself!";

const StickerWall: TOC<{ Element: HTMLElement }> = <template>
	<section class="dt-sticker-wall">
		<h2 class="dt-sticker-wall-title">{{WALL_HEADING}}</h2>
		<p class="dt-sticker-wall-blurb">{{WALL_BLURB}}</p>
		<div class="dt-sticker-bin">
			{{#each WALL_STICKERS key="file" as |sticker|}}
				<StickerButton @sticker={{sticker}} />
			{{/each}}
		</div>
	</section>
</template>;

export { StickerWall, PeelSticker };
