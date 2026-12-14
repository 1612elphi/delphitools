import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';

export interface PickerChoice {
	id: string;
	label: string;
}

interface PickerGridSignature<T extends PickerChoice> {
	Args: {
		/** accessible name of the group */
		label: string;
		choices: readonly T[];
		chosen: string;
		onPick: (id: string) => void;
		/** cell shape: tall strips, squares or short wide swatches */
		shape?: 'tall' | 'square' | 'wide';
	};
	/** the cell's picture; it sits beside the radio, which covers the cell */
	Blocks: { default: [choice: T] };
}

/** A radio group of pictures: arrows, Home and End move the choice. */
export default class PickerGrid<T extends PickerChoice> extends Component<
	PickerGridSignature<T>
> {
	get cells() {
		const chosen = this.args.chosen;
		const any = this.args.choices.some((c) => c.id === chosen);
		return this.args.choices.map((choice, index) => ({
			choice,
			checked: choice.id === chosen,
			// with no pick the first cell takes the group's tab stop
			focusable:
				choice.id === chosen || (!any && index === 0),
		}));
	}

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
		const { choices, chosen } = this.args;
		const at = choices.findIndex((c) => c.id === chosen);
		let next: number;
		if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = choices.length - 1;
		else if (event.key in by)
			next = Math.max(0, at) + by[event.key]!;
		else return;
		event.preventDefault();
		next = Math.min(choices.length - 1, Math.max(0, next));
		this.args.onPick(choices[next]!.id);
		grid.querySelectorAll<HTMLElement>('[role="radio"]')[
			next
		]?.focus();
	};

	<template>
		{{! template-lint-disable no-invalid-interactive }}
		<div
			class="dt-set-picker is-{{if @shape @shape 'square'}}"
			role="radiogroup"
			aria-label={{@label}}
			{{on "keydown" this.key}}
		>
			{{#each this.cells key="choice.id" as |cell|}}
				<div class="dt-set-pick">
					{{yield cell.choice}}
					<button
						type="button"
						role="radio"
						class="dt-set-pick-btn"
						title={{cell.choice.label}}
						aria-checked={{if
							cell.checked
							"true"
							"false"
						}}
						tabindex={{if
							cell.focusable
							"0"
							"-1"
						}}
						{{on
							"click"
							(fn
								@onPick
								cell.choice.id
							)
						}}
					>{{cell.choice.label}}</button>
				</div>
			{{/each}}
		</div>
	</template>
}
