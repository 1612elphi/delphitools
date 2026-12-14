import type { TOC } from '@ember/component/template-only';
import Component from '@glimmer/component';
import { service } from '@ember/service';
import { htmlSafe } from '@ember/template';
import { modifier } from 'ember-modifier';
import Icon, { IconSvg } from 'delphitools-v2/components/icon';
import {
	drawSample,
	type CornerDotType,
	type CornerSquareType,
	type DotType,
} from 'delphitools-v2/components/tools/qr-genny/qr';
import { themes as largeTypeThemes } from 'delphitools-v2/components/tools/large-type/themes';
import { COLOUR_NOTATIONS } from 'delphitools-v2/lib/colour-notation';
import { ART, heroArtId } from 'delphitools-v2/lib/hero-art';
import type { QrStyle } from 'delphitools-v2/lib/settings/schema';
import { TAPES, isFlag, tapeSrc } from 'delphitools-v2/lib/tapes';
import { allTools } from 'delphitools-v2/lib/tools';
import type ThemeService from 'delphitools-v2/services/theme';
import PickerGrid from './picker-grid';
import type { SubViewSignature } from './rows';

const SHUFFLE = 'Shuffle';

const same = (a: unknown, b: unknown) =>
	JSON.stringify(a) === JSON.stringify(b);

const background = (url: string) => htmlSafe(`background-image: url("${url}")`);

/* tape */

export const TAPE_CHOICES = [
	{ id: 'shuffle', label: SHUFFLE, shuffle: true, flag: false, src: '' },
	...TAPES.map((id) => ({
		id,
		label: id,
		shuffle: false,
		flag: isFlag(id),
		src: tapeSrc(id),
	})),
].map((c) => ({ ...c, style: c.flag ? background(c.src) : undefined }));

export class TapePicker extends Component<SubViewSignature> {
	get chosen(): string {
		return this.args.draft.get('appearance.tape');
	}

	pick = (id: string) => this.args.draft.set('appearance.tape', id);

	<template>
		<PickerGrid
			@label="Tape"
			@shape="tall"
			@choices={{TAPE_CHOICES}}
			@chosen={{this.chosen}}
			@onPick={{this.pick}}
			as |c|
		>
			{{#if c.shuffle}}
				<span
					class="dt-set-pick-art"
					aria-hidden="true"
				><IconSvg @name="shuffle" /></span>
			{{else if c.flag}}
				<span
					class="dt-set-pick-art is-flag"
					style={{c.style}}
				></span>
			{{else}}
				<img
					class="dt-set-pick-art"
					src={{c.src}}
					alt=""
					loading="lazy"
					decoding="async"
				/>
			{{/if}}
		</PickerGrid>
	</template>
}

/* hero art */

export const HERO_CHOICES = [
	{ id: 'random', label: SHUFFLE, src: '', srcDark: '' },
	...ART.map((art) => ({
		id: heroArtId(art),
		label: art.artist ?? heroArtId(art),
		src: art.src,
		srcDark: art.srcDark ?? art.src,
	})),
];

export class HeroArtPicker extends Component<SubViewSignature> {
	get chosen(): string {
		return this.args.draft.get('appearance.heroArt');
	}

	@service declare theme: ThemeService;

	pick = (id: string) => this.args.draft.set('appearance.heroArt', id);

	<template>
		<PickerGrid
			@label="Hero art"
			@choices={{HERO_CHOICES}}
			@chosen={{this.chosen}}
			@onPick={{this.pick}}
			as |c|
		>
			{{#if c.src}}
				<img
					class="dt-set-pick-art"
					src={{if
						this.theme.dark
						c.srcDark
						c.src
					}}
					alt=""
					loading="lazy"
					decoding="async"
				/>
			{{else}}
				<span
					class="dt-set-pick-art"
					aria-hidden="true"
				><IconSvg @name="shuffle" /></span>
			{{/if}}
		</PickerGrid>
	</template>
}

/* QR style: qr-genny's quick styles that differ in shape */

export const QR_CHOICES: { id: string; label: string; value: QrStyle }[] = [
	['Classic', 'square', 'square', 'square'],
	['Rounded', 'rounded', 'extra-rounded', 'dot'],
	['Dots', 'dots', 'dot', 'dot'],
	['Classy', 'classy-rounded', 'extra-rounded', 'dot'],
	['Blobby', 'extra-rounded', 'extra-rounded', 'dot'],
	['Calligraph', 'classy', 'square', 'square'],
].map(([label, dotType, cornerSquareType, cornerDotType]) => ({
	id: label!,
	label: label!,
	// key order matches the schema default
	value: {
		dotType: dotType!,
		cornerSquareType: cornerSquareType!,
		cornerDotType: cornerDotType!,
	},
}));

export const qrStyleName = (style: QrStyle): string | undefined =>
	QR_CHOICES.find((c) => same(c.value, style))?.label;

const QR_SIDE = 64;

const drawQr = modifier((canvas: HTMLCanvasElement, [style]: [QrStyle]) => {
	const scale = window.devicePixelRatio || 1;
	canvas.width = canvas.height = QR_SIDE * scale;
	const context = canvas.getContext('2d');
	if (!context) return;
	context.scale(scale, scale);
	drawSample(
		context,
		QR_SIDE,
		style.dotType as DotType,
		style.cornerSquareType as CornerSquareType,
		style.cornerDotType as CornerDotType,
		getComputedStyle(canvas).color,
	);
});

export class QrStylePicker extends Component<SubViewSignature> {
	get chosen(): string {
		return qrStyleName(this.args.draft.get('tools.qrStyle')) ?? '';
	}

	pick = (id: string) => {
		const choice = QR_CHOICES.find((c) => c.id === id);
		if (choice) this.args.draft.set('tools.qrStyle', choice.value);
	};

	<template>
		<PickerGrid
			@label="QR style"
			@choices={{QR_CHOICES}}
			@chosen={{this.chosen}}
			@onPick={{this.pick}}
			as |c|
		>
			<span
				class="dt-set-pick-art is-qr"
				aria-hidden="true"
			><canvas {{drawQr c.value}}></canvas></span>
		</PickerGrid>
	</template>
}

/* Large Type theme */

export const LARGE_TYPE_CHOICES = largeTypeThemes.map((t, index) => ({
	id: String(index),
	label: t.name,
	style: htmlSafe(
		`background: ${t.background}; color: ${t.text}; --dt-set-lt-digit: ${t.digit}; --dt-set-lt-special: ${t.special}`,
	),
}));

export class LargeTypePicker extends Component<SubViewSignature> {
	get chosen(): string {
		return String(this.args.draft.get('tools.largeTypeTheme'));
	}

	pick = (id: string) =>
		this.args.draft.set('tools.largeTypeTheme', Number(id));

	<template>
		<PickerGrid
			@label="Large Type theme"
			@shape="wide"
			@choices={{LARGE_TYPE_CHOICES}}
			@chosen={{this.chosen}}
			@onPick={{this.pick}}
			as |c|
		>
			{{! sample glyphs in the theme's text, digit and symbol colours }}
			<span
				class="dt-set-pick-art is-large-type"
				style={{c.style}}
				aria-hidden="true"
			>Ag<b>12</b><i>#</i></span>
		</PickerGrid>
	</template>
}

/* colour notations: each one's example from colour-notation.ts */

export const NOTATION_CHOICES = COLOUR_NOTATIONS.map((n) => ({
	id: n.id,
	label: n.label,
	example: n.example,
}));

export const SECONDARY_CHOICES = [
	{ id: 'none', label: 'None', example: '' },
	...NOTATION_CHOICES,
];

const NotationArt: TOC<{ Args: { example: string } }> = <template>
	<span class="dt-set-pick-art is-notation" aria-hidden="true">
		{{#if @example}}
			<i></i>{{@example}}
		{{else}}
			—
		{{/if}}
	</span>
</template>;

export class NotationPicker extends Component<SubViewSignature> {
	get chosen(): string {
		return this.args.draft.get('colour.notation');
	}

	pick = (id: string) =>
		this.args.draft.set(
			'colour.notation',
			id as (typeof NOTATION_CHOICES)[number]['id'],
		);

	<template>
		<PickerGrid
			@label="Primary notation"
			@shape="wide"
			@choices={{NOTATION_CHOICES}}
			@chosen={{this.chosen}}
			@onPick={{this.pick}}
			as |c|
		>
			<NotationArt @example={{c.example}} />
		</PickerGrid>
	</template>
}

export class SecondaryNotationPicker extends Component<SubViewSignature> {
	get chosen(): string {
		return this.args.draft.get('colour.secondaryNotation');
	}

	pick = (id: string) =>
		this.args.draft.set(
			'colour.secondaryNotation',
			id as 'none' | (typeof NOTATION_CHOICES)[number]['id'],
		);

	<template>
		<PickerGrid
			@label="Secondary notation"
			@shape="wide"
			@choices={{SECONDARY_CHOICES}}
			@chosen={{this.chosen}}
			@onPick={{this.pick}}
			as |c|
		>
			<NotationArt @example={{c.example}} />
		</PickerGrid>
	</template>
}

/* start page: the drawer's tool icons and names */

export const START_CHOICES = [
	{ id: 'home', label: 'Home', icon: 'home' },
	{ id: 'last', label: 'Last tool', icon: 'history' },
	...allTools
		.filter((t) => !t.external && !t.magazine)
		.map((t) => ({ id: t.id, label: t.name, icon: t.icon }))
		.sort((a, b) => a.label.localeCompare(b.label)),
];

export class StartPagePicker extends Component<SubViewSignature> {
	get chosen(): string {
		return this.args.draft.get('drawer.startPage');
	}

	pick = (id: string) => this.args.draft.set('drawer.startPage', id);

	<template>
		<PickerGrid
			@label="Start page"
			@choices={{START_CHOICES}}
			@chosen={{this.chosen}}
			@onPick={{this.pick}}
			as |c|
		>
			<span
				class="dt-set-pick-art is-icon"
				aria-hidden="true"
			><Icon @name={{c.icon}} /></span>
		</PickerGrid>
	</template>
}

export const labelOf = (
	choices: readonly { id: string; label: string }[],
	id: string,
): string | undefined => choices.find((c) => c.id === id)?.label;
