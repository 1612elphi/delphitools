import Component from '@glimmer/component';
import { on } from '@ember/modifier';
import { htmlSafe } from '@ember/template';
import { modifier } from 'ember-modifier';
import CanonButton from 'delphicanon/components/canon-button';
import CanonFigure from 'delphicanon/components/canon-figure';
import CanonStatus from 'delphicanon/components/canon-status';
import { IconSvg } from 'delphitools-v2/components/icon';
import MarkedEditor, {
	reportHeight,
} from 'delphitools-v2/components/tools/media/marked-editor';
import { STATE_WORDS } from 'delphitools-v2/components/tools/jwt-decoder/anatomy';
import { remaining, type Mark } from './view';
import { ACCEPT, ROLE_WORDS, type Card } from './card';

interface PictureSignature {
	Args: {
		text: string;
		runs: Mark[];
		cards: Card[];
		over: boolean;
		onInput: (text: string) => void;
		onFile: (file: File) => void;
		onHeight: (height: number) => void;
	};
}

const PasteIcon = <template><IconSvg @name="clipboard" /></template>;
const FilesIcon = <template><IconSvg @name="folder-open" /></template>;
const ClearIcon = <template><IconSvg @name="trash-2" /></template>;

export const stateColours = {
	valid: 'var(--canon-primary)',
	expired: 'var(--canon-destructive)',
	early: 'var(--canon-muted-foreground)',
};

const markClass = (run: Mark) =>
	run.tone ? `cert-mark--${run.tone}` : undefined;

const PLACEHOLDER = 'Paste or drop a certificate PEM file';

export default class Picture extends Component<PictureSignature> {
	#input?: HTMLInputElement;

	keep = modifier((input: HTMLInputElement) => {
		this.#input = input;
	});

	get placeholder() {
		return PLACEHOLDER;
	}

	get runs() {
		return this.args.runs.map((run) => ({
			text: run.text,
			class: markClass(run),
		}));
	}

	get figure() {
		const timing = this.args.cards.find(
			(c) => c.validity,
		)?.validity;
		if (!timing) return undefined;
		const [number, unit] = remaining(timing.seconds);
		return {
			number,
			unit,
			word: STATE_WORDS[timing.state],
			colour: stateColours[timing.state],
			wordStyle: htmlSafe(
				`color: ${stateColours[timing.state]}`,
			),
		};
	}

	get error() {
		return this.args.cards.every((c) => c.error)
			? this.args.cards[0]?.error
			: undefined;
	}

	get chain() {
		if (this.error) return [];
		return this.args.cards.map((card) => {
			const timing = card.validity;
			const detail = timing
				? `${ROLE_WORDS[card.role!]} · ${remaining(timing.seconds).join(' ')}`
				: card.role
					? ROLE_WORDS[card.role]
					: '';
			return {
				name: card.error ?? card.name,
				detail,
				failed: !!card.error,
				bar: timing
					? htmlSafe(
							`--cert-used: ${(timing.used * 100).toFixed(2)}%; --cert-state: ${stateColours[timing.state]}`,
						)
					: undefined,
				link:
					card.link === undefined
						? undefined
						: {
								broken: !card.link,
								word: card.link
									? 'Issuer matches'
									: 'Issuer differs',
							},
			};
		});
	}

	paste = async () => {
		const text = await navigator.clipboard
			.readText()
			.catch(() => '');
		if (text && !this.isDestroying) this.args.onInput(text);
	};

	choose = () => this.#input?.click();

	picked = (event: Event) => {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (file) this.args.onFile(file);
	};

	clear = () => this.args.onInput('');

	<template>
		<div class="cert-picture {{if @over 'cert-picture--over'}}">
			<div class="cert-picture-head">
				{{#if this.figure}}
					<span class="cert-picture-figure">
						<CanonFigure
							@text={{this.figure.number}}
							@unit={{this.figure.unit}}
							@size={{26}}
							@colour={{this.figure.colour}}
						/>
						<span
							class="cert-picture-word"
							style={{this.figure.wordStyle}}
						>{{this.figure.word}}</span>
					</span>
				{{else if this.error}}
					<CanonStatus
						@text={{this.error}}
						@tone="warn"
					/>
				{{/if}}
				<span class="cert-picture-tools">
					<CanonButton
						@kind="cell"
						@label="Paste"
						@icon={{PasteIcon}}
						@onClick={{this.paste}}
					/>
					<CanonButton
						@kind="cell"
						@label="Files"
						@icon={{FilesIcon}}
						@onClick={{this.choose}}
					/>
					<CanonButton
						@kind="cell"
						@label="Clear"
						@icon={{ClearIcon}}
						@disabled={{if
							@text
							false
							true
						}}
						@onClick={{this.clear}}
					/>
				</span>
				{{! template-lint-disable require-input-label }}
				<input
					type="file"
					accept={{ACCEPT}}
					hidden
					{{this.keep}}
					{{on "change" this.picked}}
				/>
			</div>
			<div class="cert-picture-scroll">
				<div
					class="cert-picture-body"
					{{reportHeight @onHeight}}
				>
					{{#if this.chain.length}}
						<ol
							class="cert-chain"
							aria-hidden="true"
						>
							{{#each
								this.chain
								key="@index"
								as |entry|
							}}
								<li
									class="cert-entry
										{{if
											entry.failed
											'cert-entry--failed'
										}}"
								>
									<span
										class="cert-entry-bar"
										style={{entry.bar}}
									></span>
									<span
										class="cert-entry-name"
									>{{entry.name}}</span>
									<span
										class="cert-entry-detail"
									>{{entry.detail}}</span>
								</li>
								{{#if
									entry.link
								}}
									<li
										class="cert-link
											{{if
												entry.link.broken
												'cert-link--broken'
											}}"
									>{{entry.link.word}}</li>
								{{/if}}
							{{/each}}
						</ol>
					{{/if}}
					<MarkedEditor
						class="cert-pem"
						@text={{@text}}
						@placeholder={{this.placeholder}}
						@label="Certificate"
						@onInput={{@onInput}}
					>
						{{~#each
							this.runs key="@index"
							as |run|
						~}}
							<span
								class={{run.class}}
							>{{run.text}}</span>
						{{~/each~}}
					</MarkedEditor>
				</div>
			</div>
		</div>
	</template>
}
