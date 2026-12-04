import Component from '@glimmer/component';
import type { TOC } from '@ember/component/template-only';
import { on } from '@ember/modifier';
import { htmlSafe } from '@ember/template';
import { modifier } from 'ember-modifier';
import CanonStatus from 'delphicanon/components/canon-status';
import {
	SEPARATOR,
	type BicReport,
	type Part,
	type PartKind,
} from 'delphitools-v2/components/tools/iban-checker/anatomy';
import PasteClear from 'delphitools-v2/components/tools/text-tool/paste-clear';

interface PictureSignature {
	Args: {
		text: string;
		parts: Part[];
		/** part kinds drawn wrong */
		failed: PartKind[];
		status?: { text: string; ok: boolean };
		/** bic under valid iban */
		bic?: BicReport;
		onInput: (text: string) => void;
		onHeight: (height: number) => void;
	};
}

const INKS = ['a', 'b', 'c'];

const reportHeight = modifier(
	(element: HTMLElement, [report]: [(height: number) => void]) => {
		const observer = new ResizeObserver(() =>
			report(element.offsetHeight),
		);
		observer.observe(element);
		return () => observer.disconnect();
	},
);

/** parts over typed columns */
function segmentsOf(text: string, parts: Part[], failed: PartKind[]) {
	const column: number[] = [];
	[...text].forEach((char, i) => {
		if (!SEPARATOR.test(char)) column.push(i);
	});
	return parts.flatMap((part, i) => {
		const first = column[part.start];
		const last = column[part.end - 1];
		if (first === undefined || last === undefined) return [];
		return [
			{
				...part,
				failed: failed.includes(part.kind),
				style: htmlSafe(
					`grid-column: ${first + 1} / ${last + 2}; --ib-ink: var(--ib-${INKS[i % 3]})`,
				),
			},
		];
	});
}

const Strip: TOC<{
	Args: { segments: ReturnType<typeof segmentsOf> };
}> = <template>
	<div class="ib-strip" aria-hidden="true">
		{{#each @segments as |segment|}}
			<span
				class="ib-segment
					{{if segment.failed 'ib-part--failed'}}"
				style={{segment.style}}
				title={{segment.label}}
			><span
					class="ib-segment-name"
				>{{segment.label}}</span></span>
		{{/each}}
	</div>
</template>;

export default class Picture extends Component<PictureSignature> {
	get segments() {
		return segmentsOf(
			this.args.text,
			this.args.parts,
			this.args.failed,
		);
	}

	get bicSegments() {
		const { bic } = this.args;
		return bic ? segmentsOf(bic.bic, bic.parts, []) : [];
	}

	/** caret column, 24 minimum */
	get size() {
		const cols = Math.max(this.args.text.length + 1, 24);
		return htmlSafe(`--ib-cols: ${cols}`);
	}

	typed = (event: Event) =>
		this.args.onInput((event.target as HTMLInputElement).value);

	pasted = (text: string) => this.args.onInput(text.trim());

	<template>
		<div
			class="ib-picture"
			style={{this.size}}
			{{reportHeight @onHeight}}
		>
			<Strip @segments={{this.segments}} />
			<input
				class="ib-input"
				value={{@text}}
				placeholder="IBAN or BIC"
				aria-label="IBAN or BIC"
				autocomplete="off"
				autocapitalize="characters"
				spellcheck="false"
				{{on "input" this.typed}}
			/>
			{{#if @bic}}
				<div class="ib-drop">
					<div class="ib-drop-inner">
						<Strip
							@segments={{this.bicSegments}}
						/>
						<output
							class="ib-line"
						>{{@bic.bic}}</output>
					</div>
				</div>
			{{/if}}
			<div class="ib-picture-head">
				{{#if @status}}
					<CanonStatus
						@text={{@status.text}}
						@tone={{if
							@status.ok
							"ok"
							"warn"
						}}
					/>
				{{/if}}
				<span class="ib-picture-tools">
					<PasteClear
						@text={{@text}}
						@onChange={{this.pasted}}
						@cells={{true}}
					/>
				</span>
			</div>
		</div>
	</template>
}
