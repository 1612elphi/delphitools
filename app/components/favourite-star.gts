import Component from '@glimmer/component';
import { on } from '@ember/modifier';
import { IconSvg } from 'delphitools-v2/components/icon';
import { hasFavourite, toggleFavourite } from 'delphitools-v2/lib/favourites';
import type { Tool } from 'delphitools-v2/lib/tools';
import './favourite-star.css';

export default class FavouriteStar extends Component<{
	Args: { tool: Tool };
	Element: HTMLButtonElement;
}> {
	get starred() {
		return hasFavourite(this.args.tool.id);
	}

	get label() {
		return `${this.starred ? 'Unstar' : 'Star'} ${this.args.tool.name}`;
	}

	toggle = () => toggleFavourite(this.args.tool.id);

	<template>
		<button
			type="button"
			class="dt-star {{if this.starred 'is-on'}}"
			aria-pressed={{if this.starred "true" "false"}}
			aria-label={{this.label}}
			...attributes
			{{on "click" this.toggle}}
		><IconSvg @name="star" /></button>
	</template>
}
