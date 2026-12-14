import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { service } from '@ember/service';
import { htmlSafe } from '@ember/template';
import type { TOC } from '@ember/component/template-only';
import CanonButton from 'delphicanon/components/canon-button';
import { IconSvg } from 'delphitools-v2/components/icon';
import type SidebarService from 'delphitools-v2/services/sidebar';
import { getSetting } from 'delphitools-v2/lib/settings/store';
import { TAPES, isFlag, isTapeId, tapeSrc } from 'delphitools-v2/lib/tapes';

const pick = (not = -1) => {
	const count = not < 0 ? TAPES.length : TAPES.length - 1;
	const index = Math.floor(Math.random() * count);
	return not >= 0 && index >= not ? index + 1 : index;
};

class Tape {
	@tracked index = pick();
	/** the pinned setting a Shuffle press overrode for this session */
	@tracked shuffledOver: string | null = null;

	get pinned(): number {
		const id = getSetting('appearance.tape');
		return isTapeId(id) ? TAPES.indexOf(id) : -1;
	}

	get current(): number {
		const pinned = this.pinned;
		return pinned < 0 ||
			this.shuffledOver === getSetting('appearance.tape')
			? this.index
			: pinned;
	}

	shuffle = () => {
		this.index = pick(this.current);
		this.shuffledOver = getSetting('appearance.tape');
	};
}

const tape = new Tape();

const ShuffleButton = <template>
	<CanonButton
		class={{@class}}
		@kind="cell"
		@label="Shuffle"
		@icon={{component IconSvg name="shuffle"}}
		@onClick={{tape.shuffle}}
	/>
</template> satisfies TOC<{ Args: { class: string } }>;

export const TapeShuffle = <template>
	<ShuffleButton @class="dt-bar-shuffle" />
</template>;

export default class BandTape extends Component {
	@service declare sidebar: SidebarService;

	get id(): string {
		return TAPES[tape.current]!;
	}

	get src() {
		return tapeSrc(this.id);
	}

	get isFlag() {
		return isFlag(this.id);
	}

	get flagStyle() {
		return htmlSafe(`background-image: url("${this.src}")`);
	}

	<template>
		<div class="dt-tape" inert={{this.sidebar.open}}>
			{{#if this.isFlag}}
				<div
					class="dt-tape-art is-flag"
					style={{this.flagStyle}}
				></div>
			{{else}}
				<img
					class="dt-tape-art"
					src={{this.src}}
					alt=""
				/>
			{{/if}}
			<ShuffleButton @class="dt-tape-shuffle" />
		</div>
	</template>
}
