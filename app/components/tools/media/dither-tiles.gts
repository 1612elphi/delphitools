import type { TOC } from '@ember/component/template-only';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { modifier } from 'ember-modifier';
import {
	dither,
	DITHER_ALGORITHMS,
	type DitherAlgorithm,
} from 'delphitools-v2/lib/dither';
import './dither-tiles.css';

export type DitherPreviews = Partial<Record<DitherAlgorithm, string>>;

interface DitherTilesSignature {
	Args: {
		selected: string;
		onPick: (algorithm: DitherAlgorithm) => void;
		/** Portraits dithered in colour rather than in grey. */
		colour?: boolean;
		/** Image per algorithm in place of the portraits; a missing one stays blank until it comes. */
		previews?: DitherPreviews;
	};
	Element: HTMLDivElement;
}

export const TILE_SIDE = 96;

const PORTRAITS: Record<DitherAlgorithm, string> = {
	'floyd-steinberg': '/dither/floyd.webp',
	atkinson: '/dither/atkinson.webp',
	jarvis: '/dither/judice.webp',
	stucki: '/dither/stucki.webp',
	burkes: '/dither/david.webp',
	sierra: '/dither/sierra.webp',
	'sierra-lite': '/dither/sierra-2014.webp',
	'bayer-2': '/dither/bayer.webp',
	'bayer-4': '/dither/bayer.webp',
	'bayer-8': '/dither/bayer.webp',
};

const COLOUR_PORTRAITS: Partial<Record<DitherAlgorithm, string>> = {
	'floyd-steinberg': '/dither/floyd-colour.webp',
	burkes: '/dither/david-colour.webp',
};

const is = (a: unknown, b: unknown) => a === b;
const previewOf = (previews: DitherPreviews, id: DitherAlgorithm) =>
	previews[id];

const portrait = modifier(
	(img: HTMLImageElement, [id, colour]: [DitherAlgorithm, boolean]) => {
		const side = TILE_SIDE;
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = side;
		const context = canvas.getContext('2d')!;
		const image = new Image();
		image.onload = () => {
			const s = Math.min(image.width, image.height);
			context.drawImage(
				image,
				(image.width - s) / 2,
				(image.height - s) / 2,
				s,
				s,
				0,
				0,
				side,
				side,
			);
			const pixels = context.getImageData(0, 0, side, side);
			dither(pixels.data, side, side, {
				algorithm: id,
				colour,
				levels: 2,
				scale: 1,
			});
			context.putImageData(pixels, 0, 0);
			img.src = canvas.toDataURL();
		};
		image.src = (colour && COLOUR_PORTRAITS[id]) || PORTRAITS[id];
		return () => {
			image.onload = null;
		};
	},
);

/** The dither algorithms as a grid of pressable preview tiles. */
<template>
	<div
		class="dith-algorithms"
		role="group"
		aria-label="Algorithm"
		...attributes
	>
		{{#each DITHER_ALGORITHMS as |a|}}
			<button
				type="button"
				class="dith-tile"
				data-algorithm={{a.id}}
				aria-pressed={{if
					(is a.id @selected)
					"true"
					"false"
				}}
				{{on "click" (fn @onPick a.id)}}
			>
				{{#if @previews}}
					<img
						alt=""
						width="96"
						height="96"
						src={{previewOf @previews a.id}}
					/>
				{{else}}
					<img
						alt=""
						width="96"
						height="96"
						{{portrait
							a.id
							(if @colour true false)
						}}
					/>
				{{/if}}
				<span>{{a.label}}</span>
			</button>
		{{/each}}
	</div>
</template> satisfies TOC<DitherTilesSignature>;
