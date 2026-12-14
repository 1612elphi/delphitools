import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { array, fn } from '@ember/helper';
import CanonButton from 'delphicanon/components/canon-button';
import CanonDialog from 'delphicanon/components/canon-dialog';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSlider from 'delphicanon/components/canon-slider';
import CanonSwitch from 'delphicanon/components/canon-switch';
import { IconSvg } from 'delphitools-v2/components/icon';
import { themes as largeTypeThemes } from 'delphitools-v2/components/tools/large-type/themes';
import { rates } from 'delphitools-v2/components/tools/timecode-calc/smpte';
import {
	removeSignature,
	signatures,
} from 'delphitools-v2/lib/errata/signatures';
import {
	PASSPHRASE_MAX_WORDS,
	PASSPHRASE_MIN_WORDS,
	PASSWORD_MAX_LENGTH,
	PASSWORD_MIN_LENGTH,
} from 'delphitools-v2/lib/password';
import type { SettingValue } from 'delphitools-v2/lib/settings/schema';
import { TrackedExternal } from 'delphitools-v2/lib/tracked-external';
import { LANGUAGES } from 'delphitools-v2/lib/transcribe';
import {
	GoRow,
	SetRow,
	SegmentRow,
	SelectRow,
	SliderRow,
	SwitchRow,
	TextRow,
	type SectionSignature,
	type SubViewSignature,
} from '../rows';
import './tools.css';

type PasswordDefaults = SettingValue<'tools.passwordDefaults'>;

// decision 8: Experimental here downloads nothing; the tool shows its warning
const WHISPER_MODELS = [
	{ value: 'fast', label: 'Rough' },
	{ value: 'reasonable', label: 'Decent' },
	{ value: 'accurate', label: 'Experimental' },
];

const LANGUAGE_OPTIONS = [
	{ value: '', label: 'Auto' },
	...[...LANGUAGES]
		.sort((a, b) => a.name.localeCompare(b.name))
		.map((l) => ({ value: l.code, label: l.name })),
];

const SUBTITLE_FORMATS = [
	{ value: 'srt', label: 'SRT' },
	{ value: 'vtt', label: 'VTT' },
];

const BG_MODELS = [{ value: 'briaai/RMBG-1.4', label: 'RMBG-1.4' }];

const GPU = [
	{ value: false, label: 'Auto' },
	{ value: true, label: 'WASM' },
];

// qr-genny's quick styles that differ in shape; key order matches the schema default
const QR_STYLES = [
	{
		label: 'Classic',
		value: {
			dotType: 'square',
			cornerSquareType: 'square',
			cornerDotType: 'square',
		},
	},
	{
		label: 'Rounded',
		value: {
			dotType: 'rounded',
			cornerSquareType: 'extra-rounded',
			cornerDotType: 'dot',
		},
	},
	{
		label: 'Dots',
		value: {
			dotType: 'dots',
			cornerSquareType: 'dot',
			cornerDotType: 'dot',
		},
	},
	{
		label: 'Classy',
		value: {
			dotType: 'classy-rounded',
			cornerSquareType: 'extra-rounded',
			cornerDotType: 'dot',
		},
	},
	{
		label: 'Blobby',
		value: {
			dotType: 'extra-rounded',
			cornerSquareType: 'extra-rounded',
			cornerDotType: 'dot',
		},
	},
	{
		label: 'Calligraph',
		value: {
			dotType: 'classy',
			cornerSquareType: 'square',
			cornerDotType: 'square',
		},
	},
];

const LARGE_TYPE_THEMES = largeTypeThemes.map((t, i) => ({
	value: i,
	label: t.name,
}));

const ANGLE_UNITS = [
	{ value: 'auto', label: 'Auto' },
	{ value: 'deg', label: 'Deg' },
	{ value: 'rad', label: 'Rad' },
];

const RATES = rates.map((r) => ({ value: r.id, label: r.label }));

const JSON_INDENTS = [
	{ value: '2', label: '2' },
	{ value: '4', label: '4' },
	{ value: 'tab', label: 'Tab' },
	{ value: 'minify', label: 'Min' },
];

const SUBTITLES = {
	whisperModel: 'Set default model for Auto Subtitle',
	whisperLanguage: 'Set spoken language or detect it automatically',
	subtitleFormat: 'Set default export format for subtitles',
	bgRemovalModel: 'Set model for background removal',
	forceWasm: 'Choose between GPU and processor for ML models',
	commentAuthor: 'Set name shown on Errata comments',
	savedSignatures: 'List signatures drawn in Errata',
	substrataGuides: 'Show guides on new Substrata canvases',
	substrataAutosave: 'Save Substrata projects in this browser',
	substrataIntro: 'Show the Substrata introduction on first launch',
	panelMemory: 'Reopen panels where they were left',
	errataAutosave: 'Save Errata documents in this browser',
	qrStyle: 'Set default style for QR Generator',
	largeTypeTheme: 'Set default colours for Large Type',
	angleUnit: 'Set angle unit for calculators',
	calculatorPrecision: 'Set Mantissa precision for calculator results',
	timecodeFps: 'Set default frame rate for timecodes',
	passwordDefaults: 'Set defaults for Password Generator',
	jsonIndent: 'Set indentation for formatted JSON',
	codeLigatures: 'Enable ligatures like => in code',
	phrase: 'Use random characters or words',
	length: 'Set password length',
	lowercase: 'Include lowercase letters',
	uppercase: 'Include uppercase letters',
	digits: 'Include numbers',
	symbols: 'Include symbols',
	excludeAmbiguous: 'Exclude look-alikes like l and 1',
	words: 'Set number of words in a passphrase',
	separator: 'Set separator between words',
	capitaliseFirst: 'Capitalise the first letter of each word',
	trailingDigit: 'Add a digit at the end',
};

const MODES = ['Password', 'Passphrase'];

const SEPARATORS = ['-', ' ', '.', '_'];
const SEPARATOR_TITLES = ['-', 'Space', '.', '_'];

type ClassKey = 'lowercase' | 'uppercase' | 'digits' | 'symbols';
const CLASSES: { key: ClassKey; title: string; subtitle: string }[] = [
	{ key: 'lowercase', title: 'Lowercase', subtitle: SUBTITLES.lowercase },
	{ key: 'uppercase', title: 'Uppercase', subtitle: SUBTITLES.uppercase },
	{ key: 'digits', title: 'Digits', subtitle: SUBTITLES.digits },
	{ key: 'symbols', title: 'Symbols', subtitle: SUBTITLES.symbols },
];

type Flag = ClassKey | 'excludeAmbiguous' | 'capitaliseFirst' | 'trailingDigit';

const clamp = (value: number, min: number, max: number) =>
	Math.min(max, Math.max(min, Math.round(value)));

const asText = (n: number) => String(n);

export class PasswordDefaultsView extends Component<SubViewSignature> {
	get value(): PasswordDefaults {
		return this.args.draft.get('tools.passwordDefaults');
	}

	get length() {
		return clamp(
			this.value.length,
			PASSWORD_MIN_LENGTH,
			PASSWORD_MAX_LENGTH,
		);
	}

	get words() {
		return clamp(
			this.value.words,
			PASSPHRASE_MIN_WORDS,
			PASSPHRASE_MAX_WORDS,
		);
	}

	get separator(): number {
		return Math.max(0, SEPARATORS.indexOf(this.value.separator));
	}

	get classes() {
		const value = this.value;
		const lastOn = CLASSES.filter((c) => value[c.key]).length === 1;
		return CLASSES.map((c) => ({
			...c,
			on: value[c.key],
			// buildCharset throws with every class off
			locked: lastOn && value[c.key],
		}));
	}

	update(patch: Partial<PasswordDefaults>) {
		this.args.draft.set('tools.passwordDefaults', {
			...this.value,
			...patch,
		});
	}

	mode = (index: number) => this.update({ phrase: index === 1 });

	setLength = (length: number) => this.update({ length });

	setWords = (words: number) => this.update({ words });

	pickSeparator = (index: number) =>
		this.update({ separator: SEPARATORS[index]! });

	flip = (key: Flag, on: boolean) => this.update({ [key]: on });

	<template>
		<SetRow
			@tool="password-genny"
			@title="Mode"
			@detail={{SUBTITLES.phrase}}
			@form="flush"
			as |titleId|
		>
			<CanonSegmented
				aria-labelledby={{titleId}}
				@items={{MODES}}
				@selected={{if this.value.phrase 1 0}}
				@onChange={{this.mode}}
			/>
		</SetRow>
		<SetRow
			@tool="password-genny"
			@title="Length"
			@detail={{SUBTITLES.length}}
			@form="flush"
			as |titleId|
		>
			<CanonSlider
				@value={{this.length}}
				@min={{PASSWORD_MIN_LENGTH}}
				@max={{PASSWORD_MAX_LENGTH}}
				@readout={{asText}}
				@labelledBy={{titleId}}
				@onChange={{this.setLength}}
			/>
		</SetRow>
		{{#each this.classes as |c|}}
			<SetRow
				@tool="password-genny"
				@title={{c.title}}
				@detail={{c.subtitle}}
				as |titleId|
			>
				<CanonSwitch
					aria-labelledby={{titleId}}
					@on={{c.on}}
					@disabled={{c.locked}}
					@onChange={{fn this.flip c.key}}
				/>
			</SetRow>
		{{/each}}
		<SetRow
			@tool="password-genny"
			@title="Exclude ambiguous"
			@detail={{SUBTITLES.excludeAmbiguous}}
			as |titleId|
		>
			<CanonSwitch
				aria-labelledby={{titleId}}
				@on={{this.value.excludeAmbiguous}}
				@onChange={{fn this.flip "excludeAmbiguous"}}
			/>
		</SetRow>
		<SetRow
			@tool="password-genny"
			@title="Words"
			@detail={{SUBTITLES.words}}
			@form="flush"
			as |titleId|
		>
			<CanonSlider
				@value={{this.words}}
				@min={{PASSPHRASE_MIN_WORDS}}
				@max={{PASSPHRASE_MAX_WORDS}}
				@readout={{asText}}
				@labelledBy={{titleId}}
				@onChange={{this.setWords}}
			/>
		</SetRow>
		<SetRow
			@tool="password-genny"
			@title="Separator"
			@detail={{SUBTITLES.separator}}
			@form="flush"
			as |titleId|
		>
			<CanonSegmented
				aria-labelledby={{titleId}}
				@items={{SEPARATOR_TITLES}}
				@selected={{this.separator}}
				@onChange={{this.pickSeparator}}
			/>
		</SetRow>
		<SetRow
			@tool="password-genny"
			@title="Capitalise first"
			@detail={{SUBTITLES.capitaliseFirst}}
			as |titleId|
		>
			<CanonSwitch
				aria-labelledby={{titleId}}
				@on={{this.value.capitaliseFirst}}
				@onChange={{fn this.flip "capitaliseFirst"}}
			/>
		</SetRow>
		<SetRow
			@tool="password-genny"
			@title="Trailing digit"
			@detail={{SUBTITLES.trailingDigit}}
			as |titleId|
		>
			<CanonSwitch
				aria-labelledby={{titleId}}
				@on={{this.value.trailingDigit}}
				@onChange={{fn this.flip "trailingDigit"}}
			/>
		</SetRow>
	</template>
}

const TrashIcon = <template><IconSvg @name="trash-2" /></template>;

export class SavedSignaturesView extends Component<SubViewSignature> {
	saved = new TrackedExternal(signatures.subscribe, signatures.get);
	@tracked deleting?: string;

	ask = (signature: string) => (this.deleting = signature);
	dismiss = () => (this.deleting = undefined);

	confirm = (close: () => void) => {
		if (this.deleting) removeSignature(this.deleting);
		close();
	};

	willDestroy() {
		super.willDestroy();
		this.saved.unsubscribe();
	}

	<template>
		{{#each this.saved.current as |signature|}}
			<div class="dt-set-signature">
				<img
					class="dt-set-signature-img"
					src={{signature}}
					alt=""
				/>
				<CanonButton
					@kind="cell"
					@icon={{TrashIcon}}
					@label="Delete"
					@onClick={{fn this.ask signature}}
				/>
			</div>
		{{else}}
			<div class="dt-set-signature-none">None</div>
		{{/each}}
		<CanonDialog
			@open={{if this.deleting true false}}
			@alert={{true}}
			@title="Delete signature"
			@onClose={{this.dismiss}}
		>
			<:default>
				{{#if this.deleting}}
					<div class="dt-set-signature">
						<img
							class="dt-set-signature-img"
							src={{this.deleting}}
							alt=""
						/>
					</div>
				{{/if}}
			</:default>
			<:footer as |close|>
				<CanonButton
					@kind="cell"
					@text="Cancel"
					@onClick={{fn close ""}}
				/>
				<CanonButton
					@kind="primary"
					class="dt-set-destructive"
					@text="Delete"
					@onClick={{fn
						this.confirm
						(fn close "confirm")
					}}
				/>
			</:footer>
		</CanonDialog>
	</template>
}

export default class ToolsSection extends Component<SectionSignature> {
	saved = new TrackedExternal(signatures.subscribe, signatures.get);

	willDestroy() {
		super.willDestroy();
		this.saved.unsubscribe();
	}

	get signatureCount(): string {
		return String(this.saved.current.length);
	}

	get guides(): boolean {
		return this.args.draft.get('tools.substrataGuides').guides;
	}

	setGuides = (on: boolean) =>
		this.args.draft.set('tools.substrataGuides', {
			...this.args.draft.get('tools.substrataGuides'),
			guides: on,
		});

	passwordDefaults = () =>
		this.args.push?.({
			title: 'Password defaults',
			component: PasswordDefaultsView,
		});

	savedSignatures = () =>
		this.args.push?.({
			title: 'Saved signatures',
			component: SavedSignaturesView,
		});

	<template>
		<SegmentRow
			@draft={{@draft}}
			@id="tools.whisperModel"
			@tool="auto-subtitle"
			@title="Transcription model"
			@subtitle={{SUBTITLES.whisperModel}}
			@options={{WHISPER_MODELS}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.whisperLanguage"
			@tool="auto-subtitle"
			@title="Transcription language"
			@subtitle={{SUBTITLES.whisperLanguage}}
			@options={{LANGUAGE_OPTIONS}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="tools.subtitleFormat"
			@tool="auto-subtitle"
			@title="Subtitle format"
			@subtitle={{SUBTITLES.subtitleFormat}}
			@options={{SUBTITLE_FORMATS}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.bgRemovalModel"
			@tool={{array "background-remover" "substrata"}}
			@title="Background model"
			@subtitle={{SUBTITLES.bgRemovalModel}}
			@options={{BG_MODELS}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="tools.forceWasm"
			@tool="substrata"
			@title="GPU"
			@subtitle={{SUBTITLES.forceWasm}}
			@options={{GPU}}
		/>
		<TextRow
			@draft={{@draft}}
			@id="tools.commentAuthor"
			@tool="errata"
			@title="Comment author"
			@subtitle={{SUBTITLES.commentAuthor}}
			@maxLength={{200}}
		/>
		<GoRow
			@title="Saved signatures"
			@tool="errata"
			@subtitle={{SUBTITLES.savedSignatures}}
			@detail={{this.signatureCount}}
			@onClick={{this.savedSignatures}}
		/>
		<SetRow
			@title="Substrata guides"
			@tool="substrata"
			@detail={{SUBTITLES.substrataGuides}}
			as |titleId|
		>
			<CanonSwitch
				aria-labelledby={{titleId}}
				@on={{this.guides}}
				@onChange={{this.setGuides}}
			/>
		</SetRow>
		<SwitchRow
			@draft={{@draft}}
			@id="tools.substrataAutosave"
			@tool="substrata"
			@title="Substrata autosave"
			@subtitle={{SUBTITLES.substrataAutosave}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="tools.substrataIntro"
			@tool="substrata"
			@title="Substrata intro"
			@subtitle={{SUBTITLES.substrataIntro}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="tools.panelMemory"
			@tool="substrata"
			@title="Panel memory"
			@subtitle={{SUBTITLES.panelMemory}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="tools.errataAutosave"
			@tool="errata"
			@title="Errata autosave"
			@subtitle={{SUBTITLES.errataAutosave}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.qrStyle"
			@tool="qr-genny"
			@title="QR style"
			@subtitle={{SUBTITLES.qrStyle}}
			@options={{QR_STYLES}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.largeTypeTheme"
			@tool="large-type"
			@title="Large Type theme"
			@subtitle={{SUBTITLES.largeTypeTheme}}
			@options={{LARGE_TYPE_THEMES}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="tools.angleUnit"
			@tool={{array "sci-calc" "graph-calc"}}
			@title="Angle unit"
			@subtitle={{SUBTITLES.angleUnit}}
			@options={{ANGLE_UNITS}}
		/>
		<SliderRow
			@draft={{@draft}}
			@id="tools.calculatorPrecision"
			@tool={{array "sci-calc" "algebra-calc"}}
			@title="Mantissa"
			@subtitle={{SUBTITLES.calculatorPrecision}}
			@min={{1}}
			@max={{17}}
			@auto="auto"
			@autoLabel="Auto"
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.timecodeFps"
			@tool="timecode-calc"
			@title="Timecode rate"
			@subtitle={{SUBTITLES.timecodeFps}}
			@options={{RATES}}
		/>
		<GoRow
			@title="Password defaults"
			@tool="password-genny"
			@subtitle={{SUBTITLES.passwordDefaults}}
			@onClick={{this.passwordDefaults}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="tools.jsonIndent"
			@tool="json-formatter"
			@title="JSON indent"
			@subtitle={{SUBTITLES.jsonIndent}}
			@options={{JSON_INDENTS}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="tools.codeLigatures"
			@title="Code ligatures"
			@subtitle={{SUBTITLES.codeLigatures}}
		/>
	</template>
}
