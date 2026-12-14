import type { TOC } from '@ember/component/template-only';
import Component from '@glimmer/component';
import type { ComponentLike } from '@glint/template';
import { on } from '@ember/modifier';
import { eq } from 'ember-truth-helpers';
import CanonButton from 'delphicanon/components/canon-button';
import CanonRow from 'delphicanon/components/canon-row';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonStepper from 'delphicanon/components/canon-stepper';
import CanonSwitch from 'delphicanon/components/canon-switch';
import Icon from 'delphitools-v2/components/icon';
import type { SettingId } from 'delphitools-v2/lib/settings/schema';
import { COMMIT_SHA, VERSION } from 'delphitools-v2/lib/build-flags';
import type { SettingsDraft } from './draft';

export const VERSION_LINE = `v${VERSION} · ${COMMIT_SHA.slice(0, 8)}`;

export interface Option {
	value: unknown;
	label: string;
}

interface RowArgs {
	draft: SettingsDraft;
	id: SettingId;
	title: string;
	/** muted line under the title */
	subtitle?: string;
}

const same = (a: unknown, b: unknown) =>
	JSON.stringify(a) === JSON.stringify(b);

function write(draft: SettingsDraft, id: SettingId, value: unknown): void {
	draft.set(id, value as never);
}

export class SegmentRow extends Component<{
	Args: RowArgs & { options: readonly Option[] };
}> {
	// a new items array drops the segmented control's pending pick
	labels = this.args.options.map((o) => o.label);

	get selected(): number {
		const value = this.args.draft.get(this.args.id);
		return this.args.options.findIndex((o) => same(o.value, value));
	}

	pick = (index: number) =>
		write(
			this.args.draft,
			this.args.id,
			this.args.options[index]!.value,
		);

	<template>
		<CanonRow @title={{@title}} @detail={{@subtitle}} as |titleId|>
			<CanonSegmented
				aria-labelledby={{titleId}}
				@items={{this.labels}}
				@selected={{this.selected}}
				@onChange={{this.pick}}
			/>
		</CanonRow>
	</template>
}

export class SwitchRow extends Component<{
	Args: RowArgs & {
		/** values for a switch over a two-value choice; default true and false */
		onValue?: unknown;
		offValue?: unknown;
		onFlip?: (on: boolean) => void;
	};
}> {
	get onValue() {
		return 'onValue' in this.args ? this.args.onValue : true;
	}

	get offValue() {
		return 'offValue' in this.args ? this.args.offValue : false;
	}

	get on(): boolean {
		return same(this.args.draft.get(this.args.id), this.onValue);
	}

	flip = (on: boolean) => {
		write(
			this.args.draft,
			this.args.id,
			on ? this.onValue : this.offValue,
		);
		this.args.onFlip?.(on);
	};

	<template>
		<CanonRow @title={{@title}} @detail={{@subtitle}} as |titleId|>
			<CanonSwitch
				aria-labelledby={{titleId}}
				@on={{this.on}}
				@onChange={{this.flip}}
			/>
		</CanonRow>
	</template>
}

export class SelectRow extends Component<{
	Args: RowArgs & { options: readonly Option[] };
}> {
	get selected(): number {
		const value = this.args.draft.get(this.args.id);
		return this.args.options.findIndex((o) => same(o.value, value));
	}

	change = (event: Event) => {
		const index = Number((event.target as HTMLSelectElement).value);
		const option = this.args.options[index];
		if (option) write(this.args.draft, this.args.id, option.value);
	};

	<template>
		<CanonRow @title={{@title}} @detail={{@subtitle}} as |titleId|>
			<select
				class="dt-set-select"
				aria-labelledby={{titleId}}
				{{on "change" this.change}}
			>
				{{#each @options as |opt index|}}
					<option
						value={{index}}
						selected={{eq
							index
							this.selected
						}}
					>{{opt.label}}</option>
				{{/each}}
			</select>
		</CanonRow>
	</template>
}

export class StepperRow extends Component<{
	Args: RowArgs & {
		min: number;
		max: number;
		/** shown in place of 0 */
		zeroLabel?: string;
	};
}> {
	get value(): number {
		return this.args.draft.get(this.args.id) as number;
	}

	get shown(): string {
		return this.value === 0 && this.args.zeroLabel
			? this.args.zeroLabel
			: String(this.value);
	}

	step = (direction: -1 | 1) => {
		const next = Math.min(
			this.args.max,
			Math.max(this.args.min, this.value + direction),
		);
		write(this.args.draft, this.args.id, next);
	};

	<template>
		<CanonRow @title={{@title}} @detail={{@subtitle}} as |titleId|>
			<CanonStepper
				class="dt-set-stepper"
				@onStep={{this.step}}
			>
				<output
					class="dt-set-step-value"
					aria-labelledby={{titleId}}
				>{{this.shown}}</output>
			</CanonStepper>
		</CanonRow>
	</template>
}

export const GoRow: TOC<{
	Args: {
		title: string;
		subtitle?: string;
		detail?: string;
		onClick: () => void;
	};
}> = <template>
	<button type="button" class="dt-set-go" {{on "click" @onClick}}>
		<span class="dt-set-go-text">
			<span class="dt-set-go-title">{{@title}}</span>
			{{#if @subtitle}}
				<span
					class="dt-set-go-subtitle"
				>{{@subtitle}}</span>
			{{/if}}
		</span>
		{{#if @detail}}
			<span class="dt-set-go-detail">{{@detail}}</span>
		{{/if}}
		<Icon @name="chevron-right" class="dt-set-go-chevron" />
	</button>
</template>;

export const InfoRow: TOC<{
	Args: { title: string; subtitle?: string; value: string };
}> = <template>
	<CanonRow @title={{@title}} @detail={{@subtitle}}>
		<span class="dt-set-info">{{@value}}</span>
	</CanonRow>
</template>;

export const ActionRow: TOC<{
	Args: {
		title: string;
		subtitle?: string;
		disabled?: boolean;
		/** destructive: clears or resets data */
		danger?: boolean;
		/** filled warning button for the last-resort action */
		loud?: boolean;
		onClick: () => void;
	};
}> = <template>
	<CanonRow @title={{@title}} @detail={{@subtitle}}>
		<CanonButton
			class="{{if @danger 'dt-set-danger'}}
				{{if @loud 'dt-set-loud'}}"
			@kind="secondary"
			@text={{@title}}
			@disabled={{@disabled}}
			@onClick={{@onClick}}
		/>
	</CanonRow>
</template>;

export interface SubViewSignature {
	Args: { draft: SettingsDraft };
}

export interface SubView {
	title: string;
	component: ComponentLike<SubViewSignature>;
}

/** sections/<id>.gts; push shows a sub-view inside the panel, close closes the sheet */
export interface SectionSignature {
	Args: {
		draft: SettingsDraft;
		push?: (view: SubView) => void;
		close?: () => void;
	};
}

/** writes on change (blur or Enter), not per keystroke */
export class TextRow extends Component<{
	Args: RowArgs & { maxLength?: number };
}> {
	get value(): string {
		return this.args.draft.get(this.args.id) as string;
	}

	change = (event: Event) =>
		write(
			this.args.draft,
			this.args.id,
			(event.target as HTMLInputElement).value,
		);

	<template>
		<CanonRow @title={{@title}} @detail={{@subtitle}} as |titleId|>
			<input
				type="text"
				class="dt-set-text"
				aria-labelledby={{titleId}}
				maxlength={{@maxLength}}
				value={{this.value}}
				{{on "change" this.change}}
			/>
		</CanonRow>
	</template>
}
