import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import type Owner from '@ember/owner';
import CanonButton from 'delphicanon/components/canon-button';
import CanonCanvas from 'delphicanon/components/canon-canvas';
import CanonGrid from 'delphicanon/components/canon-grid';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSplit from 'delphicanon/components/canon-split';
import CanonTiles from 'delphicanon/components/canon-tiles';
import CanonTooltip from 'delphicanon/components/canon-tooltip';
import type CanonToastService from 'delphicanon/services/canon-toast';
import InfoButton from 'delphitools-v2/components/info-button';
import Drop from 'delphitools-v2/components/tools/media/drop';
import Picture from 'delphitools-v2/components/tools/unicode-inspector/picture';
import {
	countFlags,
	countText,
	escapeText,
	FLAG_KINDS,
	FLAG_LABELS,
	inspect,
	pieces,
	stripInvisibles,
	type EscapeFormat,
	type FlagKind,
} from 'delphitools-v2/components/tools/unicode-inspector/inspect';
import filePaste from 'delphitools-v2/modifiers/file-paste';
import './unicode-inspector/unicode-inspector.css';

// text by type or by name; a mangled file can come without either
const ACCEPT = 'text/*,.txt,.md,.csv,.tsv,.json,.srt,.vtt,.log';

const flagInfo: Record<FlagKind, string> = {
	invisible: 'Characters that take up no space, like the Zero Width Joiner. Since they have no width, they can hide in any text.',
	bidi: 'Control characters that change the direction that text is shown in. They can reverse the order of following text. Bidi means "bidirectional".',
	space: "Spaces that are not the ordinary space bar ones. They may look the same but can do different things. In French, the space before an exclamation point or question marks are non-breaking spaces, meaning they won't allow a line to wrap.",
	control: 'Control codes like escape or null. Can be left over after copying from a terminal.',
	confusable: 'Cyrillic or Greek letters that looks just like Latin ones, like A. May hide in spoofed web addresses.',
	mixed: 'Words that mix letters from more than one script. This almost never happens naturally, but is a common way to spoof website links.',
	nfc: 'Some characters, like Ä, can be stored as a single character or a combination of A and ¨. They may look the same but count as different symbols.',
};

const forms = [
	{
		form: 'NFC',
		tip: 'Joins letters and accents into single characters.',
	},
	{
		form: 'NFD',
		tip: 'Splits accented letters into letter and diacritic',
	},
	{
		form: 'NFKC',
		tip: 'Like NFC and decomposes ligatures or full-width letters.',
	},
	{
		form: 'NFKD',
		tip: 'Like NDF and decomposes ligatures and full-width letters.',
	},
] as const;

type Form = (typeof forms)[number]['form'];

const escapes: { format: EscapeFormat; label: string }[] = [
	{ format: 'unicode', label: '\\u{…}' },
	{ format: 'js', label: 'JS' },
	{ format: 'html', label: 'HTML' },
];

export default class UnicodeInspector extends Component {
	@service('canon-toast') declare toast: CanonToastService;

	drop = new Drop(ACCEPT, (file) => void this.readFile(file));

	@tracked text = '';
	@tracked pictureHeight?: number;

	constructor(owner: Owner, args: object) {
		super(owner, args);
		this.text =
			new URLSearchParams(window.location.search).get(
				'uiText',
			) ?? '';
	}

	@cached
	get marks() {
		return inspect(this.text);
	}

	@cached
	get pieces() {
		return pieces(this.text, this.marks);
	}

	get counts() {
		return countFlags(this.marks);
	}

	get flagCount() {
		return this.marks.length;
	}

	get tiles() {
		const counts = countText(this.text);
		return [
			{ label: 'Code Points', value: counts.codePoints },
			{ label: 'UTF-16 Units', value: counts.utf16 },
			{ label: 'UTF-8 Bytes', value: counts.utf8 },
			{ label: 'Graphemes', value: counts.graphemes },
		].map((tile) => ({
			...tile,
			value: tile.value.toLocaleString(),
		}));
	}

	get flags() {
		const { counts } = this;
		return FLAG_KINDS.map((kind) => ({
			kind,
			label: FLAG_LABELS[kind],
			info: flagInfo[kind],
			count: counts[kind],
		}));
	}

	get empty() {
		return !this.text;
	}

	setText = (text: string) => {
		this.text = text;
	};

	readFile = async (file: File) => {
		const text = await file.text();
		if (!this.isDestroying) this.setText(text);
	};

	normalise = (form: Form) => this.setText(this.text.normalize(form));

	strip = () => this.setText(stripInvisibles(this.text));

	copyEscaped = (format: EscapeFormat) =>
		void this.toast.copy(escapeText(this.text, format));

	measured = (height: number) => {
		if (height + 2 !== this.pictureHeight)
			this.pictureHeight = height + 2;
	};

	<template>
		<CanonSplit
			class="unicode-inspector"
			@halves={{true}}
			@collapsesTo={{150}}
			{{filePaste this.readFile accept=ACCEPT}}
			{{on "dragover" this.drop.enter}}
			{{on "dragleave" this.drop.leave}}
			{{on "drop" this.drop.drop}}
		>
			<:sidebar>
				<CanonCanvas @height={{this.pictureHeight}}>
					<Picture
						@text={{this.text}}
						@pieces={{this.pieces}}
						@marks={{this.marks}}
						@flags={{this.flagCount}}
						@over={{this.drop.over}}
						@onInput={{this.setText}}
						@onHeight={{this.measured}}
					/>
				</CanonCanvas>
			</:sidebar>
			<:main>
				<CanonRows @framed={{true}}>
					<CanonTiles @items={{this.tiles}} />
				</CanonRows>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Flags" />
					{{#each this.flags as |flag|}}
						<div
							class="ui-flag ui-flag--{{flag.kind}}
								{{if
									flag.count
									'ui-flag--found'
								}}"
							role="group"
							aria-label="{{flag.label}} {{flag.count}}"
						>
							<span
								class="ui-flag-swatch"
								aria-hidden="true"
							></span>
							<span
								class="ui-flag-label"
							>{{flag.label}}</span>
							<InfoButton
								@title={{flag.label}}
								@text={{flag.info}}
							/>
							<span
								class="ui-flag-count"
							>{{flag.count}}</span>
						</div>
					{{/each}}
				</CanonRows>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Normalise" />
					<CanonGrid @columns={{4}}>
						{{#each forms as |form|}}
							<CanonTooltip
								@text={{form.tip}}
								as |tip|
							>
								<CanonButton
									@kind="cell"
									@text={{form.form}}
									@disabled={{this.empty}}
									@onClick={{fn
										this.normalise
										form.form
									}}
									{{tip.trigger}}
								/>
							</CanonTooltip>
						{{/each}}
					</CanonGrid>
					<CanonButton
						@kind="secondary"
						@text="Strip Invisibles"
						@disabled={{this.empty}}
						@onClick={{this.strip}}
					/>
					<CanonHeading @text="Copy As" />
					<CanonGrid @columns={{3}}>
						{{#each escapes as |escape|}}
							<CanonButton
								@kind="cell"
								@text={{escape.label}}
								@disabled={{this.empty}}
								@onClick={{fn
									this.copyEscaped
									escape.format
								}}
							/>
						{{/each}}
					</CanonGrid>
				</CanonRows>
			</:main>
		</CanonSplit>
	</template>
}
