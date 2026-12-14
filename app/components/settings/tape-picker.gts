import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { htmlSafe } from '@ember/template';
import { IconSvg } from 'delphitools-v2/components/icon';
import { TAPES, isFlag, tapeSrc } from 'delphitools-v2/lib/tapes';
import type { SubViewSignature } from './rows';

const CHOICES = [
	{
		id: 'shuffle',
		shuffle: true,
		flag: false,
		src: '',
		style: undefined,
	},
	...TAPES.map((id) => ({
		id,
		shuffle: false,
		flag: isFlag(id),
		src: tapeSrc(id),
		style: isFlag(id)
			? htmlSafe(`background-image: url("${tapeSrc(id)}")`)
			: undefined,
	})),
];

export default class TapePicker extends Component<SubViewSignature> {
	get chosen(): string {
		return this.args.draft.get('appearance.tape');
	}

	get choices() {
		const chosen = this.chosen;
		return CHOICES.map((c) => ({ ...c, checked: c.id === chosen }));
	}

	pick = (id: string) => this.args.draft.set('appearance.tape', id);

	/** radio group keys: arrows move the choice, up and down by a grid row */
	key = (event: KeyboardEvent) => {
		const grid = event.currentTarget as HTMLElement;
		const columns =
			getComputedStyle(grid).gridTemplateColumns.split(
				' ',
			).length;
		const by: Record<string, number> = {
			ArrowRight: 1,
			ArrowLeft: -1,
			ArrowDown: columns,
			ArrowUp: -columns,
		};
		const at = CHOICES.findIndex((c) => c.id === this.chosen);
		let next: number;
		if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = CHOICES.length - 1;
		else if (event.key in by) next = at + by[event.key]!;
		else return;
		event.preventDefault();
		next = Math.min(CHOICES.length - 1, Math.max(0, next));
		this.pick(CHOICES[next]!.id);
		grid.querySelectorAll<HTMLElement>('[role="radio"]')[
			next
		]?.focus();
	};

	<template>
		{{! template-lint-disable no-invalid-interactive }}
		<div
			class="dt-set-tapes"
			role="radiogroup"
			aria-label="Tape"
			{{on "keydown" this.key}}
		>
			{{#each this.choices key="id" as |c|}}
				<div class="dt-set-tape">
					{{#if c.shuffle}}
						<span
							class="dt-set-tape-art"
							aria-hidden="true"
						><IconSvg
								@name="shuffle"
							/></span>
					{{else if c.flag}}
						<span
							class="dt-set-tape-art is-flag"
							style={{c.style}}
						></span>
					{{else}}
						<img
							class="dt-set-tape-art"
							src={{c.src}}
							alt=""
							loading="lazy"
							decoding="async"
						/>
					{{/if}}
					<button
						type="button"
						role="radio"
						class="dt-set-tape-pick"
						title={{if
							c.shuffle
							"Shuffle"
							c.id
						}}
						aria-checked={{if
							c.checked
							"true"
							"false"
						}}
						tabindex={{if
							c.checked
							"0"
							"-1"
						}}
						{{on
							"click"
							(fn this.pick c.id)
						}}
					>{{if
							c.shuffle
							"Shuffle"
							c.id
						}}</button>
				</div>
			{{/each}}
		</div>
	</template>
}
