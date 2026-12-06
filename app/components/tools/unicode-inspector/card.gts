import Component from '@glimmer/component';
import { concat, fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import CanonFigure from 'delphicanon/components/canon-figure';
import CanonValueLine from 'delphicanon/components/canon-value-line';
import press from 'delphicanon/modifiers/canon-press';
import type CanonToastService from 'delphicanon/services/canon-toast';
import { utf8 } from 'delphitools-v2/components/tools/glyph-browser/glyphs';
import {
	CATEGORY_NAMES,
	FLAG_LABELS,
	nameOf,
	type CodePointRow,
} from 'delphitools-v2/components/tools/unicode-inspector/inspect';
import type { UnicodeNames } from 'delphitools-v2/components/tools/unicode-inspector/names';

interface CardSignature {
	Args: {
		/** The grapheme the card is for. */
		cluster: string;
		rows: CodePointRow[];
		picked: number;
		onPick: (index: number) => void;
		names?: UnicodeNames;
	};
}

const isPicked = (index: number, picked: number) => index === picked;

export default class Card extends Component<CardSignature> {
	@service('canon-toast') declare toast: CanonToastService;

	get row() {
		return this.args.rows[this.args.picked] ?? this.args.rows[0]!;
	}

	get blank() {
		return this.args.rows.every((row) => row.shown !== row.char);
	}

	get glyph() {
		return this.blank
			? this.args.rows[0]!.shown
			: this.args.cluster;
	}

	get cluster() {
		return this.args.rows.length > 1;
	}

	get name() {
		const code = this.row.char.codePointAt(0)!;
		return nameOf(code) ?? this.args.names?.name(code);
	}

	get lines() {
		const { char, category } = this.row;
		const code = char.codePointAt(0)!;
		const units = Array.from({ length: char.length }, (_, i) =>
			char
				.charCodeAt(i)
				.toString(16)
				.toUpperCase()
				.padStart(4, '0'),
		);
		return [
			{
				label: 'Category',
				value: `${CATEGORY_NAMES[category]} · ${category}`,
			},
			{ label: 'Block', value: this.args.names?.block(code) },
			{ label: 'UTF-8', value: utf8(code) },
			{ label: 'UTF-16', value: units.join(' ') },
		];
	}

	get flag() {
		const { kind } = this.row;
		return kind ? { kind, label: FLAG_LABELS[kind] } : undefined;
	}

	copyCode = () => void this.toast.copy(this.row.code);

	<template>
		<div class="ui-card">
			<div class="ui-card-top">
				<div
					class="ui-card-square
						{{if
							this.blank
							'ui-card-square--blank'
						}}"
					role="img"
					aria-label={{this.row.code}}
				>
					<span
						class="ui-card-glyph"
						aria-hidden="true"
					>{{this.glyph}}</span>
				</div>
				<div class="ui-card-words">
					<button
						type="button"
						class="ui-card-figure"
						aria-label="Code Point, {{this.row.code}}"
						{{press}}
						{{on "click" this.copyCode}}
					>
						<CanonFigure
							@text={{this.row.code}}
							@size={{26}}
						/>
					</button>
					<span
						class="ui-card-name"
					>{{this.name}}</span>
					{{#if this.flag}}
						<span
							class="ui-card-flag ui-flag--{{this.flag.kind}}"
						><span
								class="ui-flag-swatch"
								aria-hidden="true"
							></span>{{this.flag.label}}</span>
					{{/if}}
				</div>
			</div>
			{{#if this.cluster}}
				<div
					class="ui-card-points"
					role="group"
					aria-label="Code Points"
				>
					{{#each @rows as |row index|}}
						<button
							type="button"
							class="ui-card-point
								{{if
									row.kind
									(concat
										'ui-flag--'
										row.kind
									)
								}}"
							aria-pressed={{if
								(isPicked
									index
									@picked
								)
								"true"
								"false"
							}}
							{{press}}
							{{on
								"click"
								(fn
									@onPick
									index
								)
							}}
						>
							<span
								class="ui-card-point-glyph"
								aria-hidden="true"
							>{{row.shown}}</span>
							<span
								class="ui-card-point-code"
							>{{row.code}}</span>
						</button>
					{{/each}}
				</div>
			{{/if}}
			<div class="ui-card-values">
				{{#each this.lines key="label" as |line|}}
					<CanonValueLine
						@label={{line.label}}
						@value={{line.value}}
						@labelWidth={{64}}
					/>
				{{/each}}
			</div>
		</div>
	</template>
}
