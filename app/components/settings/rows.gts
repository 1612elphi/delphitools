import type { TOC } from '@ember/component/template-only';
import Component from '@glimmer/component';
import type { ComponentLike } from '@glint/template';
import { on } from '@ember/modifier';
import { guidFor } from '@ember/object/internals';
import CanonButton from 'delphicanon/components/canon-button';
// SetRow reuses CanonRow's stylesheet
import 'delphicanon/components/canon-row.css';
import CanonMenuCell from 'delphicanon/components/canon-menu-cell';
import CanonNumberField from 'delphicanon/components/canon-number-field';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSlider from 'delphicanon/components/canon-slider';
import CanonSwitch from 'delphicanon/components/canon-switch';
import CanonTextCell from 'delphicanon/components/canon-text-cell';
import Icon, { IconSvg } from 'delphitools-v2/components/icon';
import { getToolById } from 'delphitools-v2/lib/tools';
import type { SettingId } from 'delphitools-v2/lib/settings/schema';
import { COMMIT_SHA, VERSION } from 'delphitools-v2/lib/build-flags';
import type { SettingsDraft } from './draft';

export const VERSION_LINE = `v${VERSION} · ${COMMIT_SHA.slice(0, 8)}`;

export interface Option {
	value: unknown;
	label: string;
}

/** tool ids a setting belongs to, shown as chips beside the title */
export type ToolRef = string | readonly string[];

interface RowArgs {
	draft: SettingsDraft;
	id: SettingId;
	title: string;
	/** muted line under the title */
	subtitle?: string;
	tool?: ToolRef;
}

function chipsFor(tool: ToolRef | undefined) {
	const ids =
		tool === undefined
			? []
			: typeof tool === 'string'
				? [tool]
				: tool;
	return ids.flatMap((id) => {
		const found = getToolById(id);
		return found
			? [{ id, name: found.name, icon: found.icon }]
			: [];
	});
}

export const ToolChips: TOC<{ Args: { tool?: ToolRef } }> = <template>
	{{#each (chipsFor @tool) key="id" as |chip|}}
		<span class="dt-set-chip"><IconSvg
				@name={{chip.icon}}
			/>{{chip.name}}</span>
	{{/each}}
</template>;

/**
 * CanonRow's markup and classes, with tool chips beside the title:
 * CanonRow takes its title as a string only.
 */
export class SetRow extends Component<{
	Args: {
		title: string;
		detail?: string;
		form?: 'plain' | 'flush';
		tool?: ToolRef;
	};
	Blocks: { default: [titleId: string] };
	Element: HTMLDivElement;
}> {
	titleId = `${guidFor(this)}-title`;

	<template>
		<div
			class="canon-row canon-row--{{if @form @form 'plain'}}"
			...attributes
		>
			<div class="canon-row-label">
				<div class="canon-row-text">
					<span class="dt-set-row-head">
						<span
							class="canon-row-title"
							id={{this.titleId}}
						>{{@title}}</span>
						<ToolChips @tool={{@tool}} />
					</span>
					{{#if @detail}}
						<span
							class="canon-row-detail"
						>{{@detail}}</span>
					{{/if}}
				</div>
			</div>
			{{#if (has-block)}}
				<div class="canon-row-control">{{yield
						this.titleId
					}}</div>
			{{/if}}
		</div>
	</template>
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
		<SetRow
			@title={{@title}}
			@detail={{@subtitle}}
			@tool={{@tool}}
			@form="flush"
			as |titleId|
		>
			<CanonSegmented
				aria-labelledby={{titleId}}
				@items={{this.labels}}
				@selected={{this.selected}}
				@onChange={{this.pick}}
			/>
		</SetRow>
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
		<SetRow
			@title={{@title}}
			@detail={{@subtitle}}
			@tool={{@tool}}
			as |titleId|
		>
			<CanonSwitch
				aria-labelledby={{titleId}}
				@on={{this.on}}
				@onChange={{this.flip}}
			/>
		</SetRow>
	</template>
}

export class SelectRow extends Component<{
	Args: RowArgs & { options: readonly Option[] };
}> {
	// a new items array is a new menu
	labels = this.args.options.map((o) => o.label);

	/** undefined when the stored value matches no option */
	get selected(): number | undefined {
		const value = this.args.draft.get(this.args.id);
		const at = this.args.options.findIndex((o) =>
			same(o.value, value),
		);
		return at < 0 ? undefined : at;
	}

	pick = (index: number) => {
		const option = this.args.options[index];
		if (option) write(this.args.draft, this.args.id, option.value);
	};

	<template>
		<SetRow
			@title={{@title}}
			@detail={{@subtitle}}
			@tool={{@tool}}
			@form="flush"
			as |titleId|
		>
			<CanonMenuCell
				@items={{this.labels}}
				@selected={{this.selected}}
				@labelledBy={{titleId}}
				@onChange={{this.pick}}
			/>
		</SetRow>
	</template>
}

export class NumberRow extends Component<{
	Args: RowArgs & { min: number; max: number };
}> {
	get value(): number {
		return this.args.draft.get(this.args.id) as number;
	}

	change = (value: number) => write(this.args.draft, this.args.id, value);

	<template>
		<SetRow
			@title={{@title}}
			@detail={{@subtitle}}
			@tool={{@tool}}
			@form="flush"
			as |titleId|
		>
			<CanonNumberField
				@value={{this.value}}
				@min={{@min}}
				@max={{@max}}
				@labelledBy={{titleId}}
				@onChange={{this.change}}
			/>
		</SetRow>
	</template>
}

export class SliderRow extends Component<{
	Args: RowArgs & {
		min: number;
		max: number;
		step?: number;
		/** stored value of an Auto position one step below min */
		auto?: string;
		/** readout at the Auto position, or at 0 when there is none */
		autoLabel?: string;
	};
}> {
	get step(): number {
		return this.args.step ?? 1;
	}

	get autoAt(): number | undefined {
		return this.args.auto === undefined
			? undefined
			: this.args.min - this.step;
	}

	get min(): number {
		return this.autoAt ?? this.args.min;
	}

	get value(): number {
		const v = this.args.draft.get(this.args.id);
		return v === this.args.auto ? this.min : (v as number);
	}

	readout = (value: number): string =>
		value === (this.autoAt ?? 0) && this.args.autoLabel
			? this.args.autoLabel
			: String(value);

	change = (value: number) =>
		write(
			this.args.draft,
			this.args.id,
			value === this.autoAt ? this.args.auto : value,
		);

	<template>
		<SetRow
			@title={{@title}}
			@detail={{@subtitle}}
			@tool={{@tool}}
			@form="flush"
			as |titleId|
		>
			<CanonSlider
				@value={{this.value}}
				@min={{this.min}}
				@max={{@max}}
				@step={{this.step}}
				@readout={{this.readout}}
				@labelledBy={{titleId}}
				@onChange={{this.change}}
			/>
		</SetRow>
	</template>
}

export const GoRow: TOC<{
	Args: {
		title: string;
		subtitle?: string;
		detail?: string;
		tool?: ToolRef;
		onClick: () => void;
	};
}> = <template>
	<button type="button" class="dt-set-go" {{on "click" @onClick}}>
		<span class="dt-set-go-text">
			<span class="dt-set-row-head">
				<span class="dt-set-go-title">{{@title}}</span>
				<ToolChips @tool={{@tool}} />
			</span>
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
	Args: {
		title: string;
		subtitle?: string;
		value: string;
		tool?: ToolRef;
	};
}> = <template>
	<SetRow @title={{@title}} @detail={{@subtitle}} @tool={{@tool}}>
		<span class="dt-set-info">{{@value}}</span>
	</SetRow>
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
		tool?: ToolRef;
		onClick: () => void;
	};
}> = <template>
	<SetRow
		@title={{@title}}
		@detail={{@subtitle}}
		@tool={{@tool}}
		@form="flush"
	>
		<CanonButton
			class="{{if @danger 'dt-set-danger'}}
				{{if @loud 'dt-set-loud'}}"
			@kind="cell"
			@text={{@title}}
			@disabled={{@disabled}}
			@onClick={{@onClick}}
		/>
	</SetRow>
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

export class TextRow extends Component<{
	Args: RowArgs & { maxLength?: number };
}> {
	get value(): string {
		return this.args.draft.get(this.args.id) as string;
	}

	change = (value: string) => write(this.args.draft, this.args.id, value);

	<template>
		<SetRow
			@title={{@title}}
			@detail={{@subtitle}}
			@tool={{@tool}}
			@form="flush"
			as |titleId|
		>
			<CanonTextCell
				aria-labelledby={{titleId}}
				maxlength={{@maxLength}}
				@value={{this.value}}
				@onChange={{this.change}}
			/>
		</SetRow>
	</template>
}
