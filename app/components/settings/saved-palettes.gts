import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { htmlSafe } from '@ember/template';
import CanonButton from 'delphicanon/components/canon-button';
import { IconSvg } from 'delphitools-v2/components/icon';
import type { SubViewSignature } from './rows';

const count = (colours: readonly string[]) =>
	colours.length === 1 ? '1 colour' : `${colours.length} colours`;

const chip = (colour: string) => htmlSafe(`background: ${colour}`);

export default class SavedPalettes extends Component<SubViewSignature> {
	get palettes() {
		return this.args.draft.get('colour.savedPalettes');
	}

	remove = (name: string) =>
		this.args.draft.set(
			'colour.savedPalettes',
			this.palettes.filter((p) => p.name !== name),
		);

	<template>
		{{#each this.palettes key="name" as |palette|}}
			<div class="dt-set-palette">
				<span class="dt-set-palette-name">
					{{palette.name}}
					<span class="dt-set-sub-count">{{count
							palette.colours
						}}</span>
				</span>
				<span
					class="dt-set-palette-chips"
					aria-hidden="true"
				>
					{{#each palette.colours as |colour|}}
						<i style={{chip colour}}></i>
					{{/each}}
				</span>
				<CanonButton
					@kind="cell"
					@icon={{component
						IconSvg
						name="trash-2"
					}}
					@label="Remove"
					@onClick={{fn this.remove palette.name}}
				/>
			</div>
		{{else}}
			<p class="dt-set-empty">No saved palettes</p>
		{{/each}}
	</template>
}
