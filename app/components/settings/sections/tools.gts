import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import CanonButton from 'delphicanon/components/canon-button';
import CanonDialog from 'delphicanon/components/canon-dialog';
import CanonRow from 'delphicanon/components/canon-row';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonStepper from 'delphicanon/components/canon-stepper';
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
	SegmentRow,
	SelectRow,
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

const PRECISIONS = [
	{ value: 'auto', label: 'Auto' },
	...Array.from({ length: 17 }, (_, i) => ({
		value: i + 1,
		label: String(i + 1),
	})),
];

const RATES = rates.map((r) => ({ value: r.id, label: r.label }));

const JSON_INDENTS = [
	{ value: '2', label: '2' },
	{ value: '4', label: '4' },
	{ value: 'tab', label: 'Tab' },
	{ value: 'minify', label: 'Min' },
];

const SUBTITLES = {
	// ∑CG: tools.whisperModel subtitle
	//   spec: says which speech model Auto Subtitle starts with; Experimental is a large download the tool asks about, ≤ 60 chars, sentence case, no period
	//   sample: "Model Auto Subtitle starts with"
	whisperModel: '∑CG',
	// ∑CG: tools.whisperLanguage subtitle
	//   spec: says the spoken language Auto Subtitle assumes, Auto detects it, ≤ 60 chars, sentence case, no period
	//   sample: "Spoken language, or detect it"
	whisperLanguage: '∑CG',
	// ∑CG: tools.subtitleFormat subtitle
	//   spec: says the file format Auto Subtitle exports, ≤ 60 chars, sentence case, no period
	//   sample: "File type for exported subtitles"
	subtitleFormat: '∑CG',
	// ∑CG: tools.bgRemovalModel subtitle
	//   spec: says which model removes backgrounds in Background Remover and Substrata, ≤ 60 chars, sentence case, no period
	//   sample: "Model that cuts out backgrounds"
	bgRemovalModel: '∑CG',
	// ∑CG: tools.forceWasm subtitle
	//   spec: says Auto uses the GPU where it works and WASM always uses the processor, ≤ 60 chars, sentence case, no period
	//   sample: "Run AI models on the GPU or the processor"
	forceWasm: '∑CG',
	// ∑CG: tools.commentAuthor subtitle
	//   spec: says the name Errata puts on new comments, ≤ 60 chars, sentence case, no period
	//   sample: "Name on your Errata comments"
	commentAuthor: '∑CG',
	// ∑CG: errata:signatures subtitle
	//   spec: says these are the signatures drawn in Errata, kept in this browser, ≤ 60 chars, sentence case, no period
	//   sample: "Signatures you drew in Errata"
	savedSignatures: '∑CG',
	// ∑CG: tools.substrataGuides subtitle
	//   spec: says new Substrata canvases show guides, ≤ 60 chars, sentence case, no period
	//   sample: "Show guides on new canvases"
	substrataGuides: '∑CG',
	// ∑CG: tools.substrataAutosave subtitle
	//   spec: says Substrata saves open projects in this browser as you work, ≤ 60 chars, sentence case, no period
	//   sample: "Keep Substrata work between visits"
	substrataAutosave: '∑CG',
	// ∑CG: tools.substrataIntro subtitle
	//   spec: says Substrata shows its introduction on first open, ≤ 60 chars, sentence case, no period
	//   sample: "Show the welcome tour in Substrata"
	substrataIntro: '∑CG',
	// ∑CG: tools.panelMemory subtitle
	//   spec: says editor panels reopen where they were left, ≤ 60 chars, sentence case, no period
	//   sample: "Panels reopen where you left them"
	panelMemory: '∑CG',
	// ∑CG: tools.errataAutosave subtitle
	//   spec: says Errata saves open documents in this browser as you work, ≤ 60 chars, sentence case, no period
	//   sample: "Keep Errata documents between visits"
	errataAutosave: '∑CG',
	// ∑CG: tools.qrStyle subtitle
	//   spec: says the dot and corner shapes QR Generator starts with, ≤ 60 chars, sentence case, no period
	//   sample: "Shapes the QR Generator starts with"
	qrStyle: '∑CG',
	// ∑CG: tools.largeTypeTheme subtitle
	//   spec: says the colour theme Large Type starts with, ≤ 60 chars, sentence case, no period
	//   sample: "Colours Large Type opens with"
	largeTypeTheme: '∑CG',
	// ∑CG: tools.angleUnit subtitle
	//   spec: says degrees or radians for the calculators; Auto keeps each calculator’s own, ≤ 60 chars, sentence case, no period
	//   sample: "Degrees or radians in the calculators"
	angleUnit: '∑CG',
	// ∑CG: tools.calculatorPrecision subtitle
	//   spec: says how many significant figures calculators show, ≤ 60 chars, sentence case, no period
	//   sample: "Significant figures in results"
	calculatorPrecision: '∑CG',
	// ∑CG: tools.timecodeFps subtitle
	//   spec: says the frame rate Timecode Calculator starts with, ≤ 60 chars, sentence case, no period
	//   sample: "Frame rate for timecode maths"
	timecodeFps: '∑CG',
	// ∑CG: tools.passwordDefaults subtitle
	//   spec: says these are the options Password Generator starts with, ≤ 60 chars, sentence case, no period
	//   sample: "What Password Generator starts with"
	passwordDefaults: '∑CG',
	// ∑CG: tools.jsonIndent subtitle
	//   spec: says the indentation JSON Formatter uses, ≤ 60 chars, sentence case, no period
	//   sample: "Indentation in formatted JSON"
	jsonIndent: '∑CG',
	// ∑CG: tools.codeLigatures subtitle
	//   spec: says joined glyphs like => show in code text, ≤ 60 chars, sentence case, no period
	//   sample: "Join symbols like => in code"
	codeLigatures: '∑CG',
	// ∑CG: tools.passwordDefaults.phrase subtitle
	//   spec: says random characters or words from a list, ≤ 60 chars, sentence case, no period
	//   sample: "Random characters or words"
	phrase: '∑CG',
	// ∑CG: tools.passwordDefaults.length subtitle
	//   spec: says how many characters a password has, ≤ 60 chars, sentence case, no period
	//   sample: "Characters in a password"
	length: '∑CG',
	// ∑CG: tools.passwordDefaults.lowercase subtitle
	//   spec: says passwords may use a to z, ≤ 60 chars, sentence case, no period
	//   sample: "Use a to z"
	lowercase: '∑CG',
	// ∑CG: tools.passwordDefaults.uppercase subtitle
	//   spec: says passwords may use A to Z, ≤ 60 chars, sentence case, no period
	//   sample: "Use A to Z"
	uppercase: '∑CG',
	// ∑CG: tools.passwordDefaults.digits subtitle
	//   spec: says passwords may use 0 to 9, ≤ 60 chars, sentence case, no period
	//   sample: "Use 0 to 9"
	digits: '∑CG',
	// ∑CG: tools.passwordDefaults.symbols subtitle
	//   spec: says passwords may use punctuation and symbols, ≤ 60 chars, sentence case, no period
	//   sample: "Use punctuation and symbols"
	symbols: '∑CG',
	// ∑CG: tools.passwordDefaults.excludeAmbiguous subtitle
	//   spec: says look-alike characters such as l, 1 and O, 0 are left out, ≤ 60 chars, sentence case, no period
	//   sample: "Leave out look-alikes like l and 1"
	excludeAmbiguous: '∑CG',
	// ∑CG: tools.passwordDefaults.words subtitle
	//   spec: says how many words a passphrase has, ≤ 60 chars, sentence case, no period
	//   sample: "Words in a passphrase"
	words: '∑CG',
	// ∑CG: tools.passwordDefaults.separator subtitle
	//   spec: says the character between passphrase words, ≤ 60 chars, sentence case, no period
	//   sample: "Character between words"
	separator: '∑CG',
	// ∑CG: tools.passwordDefaults.capitaliseFirst subtitle
	//   spec: says the first letter of each passphrase word is a capital, ≤ 60 chars, sentence case, no period
	//   sample: "Capital at the start of each word"
	capitaliseFirst: '∑CG',
	// ∑CG: tools.passwordDefaults.trailingDigit subtitle
	//   spec: says a passphrase ends with a digit, ≤ 60 chars, sentence case, no period
	//   sample: "Add a digit at the end"
	trailingDigit: '∑CG',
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

	stepLength = (by: -1 | 1) =>
		this.update({
			length: clamp(
				this.length + by,
				PASSWORD_MIN_LENGTH,
				PASSWORD_MAX_LENGTH,
			),
		});

	stepWords = (by: -1 | 1) =>
		this.update({
			words: clamp(
				this.words + by,
				PASSPHRASE_MIN_WORDS,
				PASSPHRASE_MAX_WORDS,
			),
		});

	pickSeparator = (index: number) =>
		this.update({ separator: SEPARATORS[index]! });

	flip = (key: Flag, on: boolean) => this.update({ [key]: on });

	<template>
		<CanonRow
			@title="Mode"
			@detail={{SUBTITLES.phrase}}
			as |titleId|
		>
			<CanonSegmented
				aria-labelledby={{titleId}}
				@items={{MODES}}
				@selected={{if this.value.phrase 1 0}}
				@onChange={{this.mode}}
			/>
		</CanonRow>
		<CanonRow
			@title="Length"
			@detail={{SUBTITLES.length}}
			as |titleId|
		>
			<CanonStepper
				class="dt-set-stepper"
				@onStep={{this.stepLength}}
			>
				<output
					class="dt-set-step-value"
					aria-labelledby={{titleId}}
				>{{this.length}}</output>
			</CanonStepper>
		</CanonRow>
		{{#each this.classes as |c|}}
			<CanonRow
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
			</CanonRow>
		{{/each}}
		<CanonRow
			@title="Exclude ambiguous"
			@detail={{SUBTITLES.excludeAmbiguous}}
			as |titleId|
		>
			<CanonSwitch
				aria-labelledby={{titleId}}
				@on={{this.value.excludeAmbiguous}}
				@onChange={{fn this.flip "excludeAmbiguous"}}
			/>
		</CanonRow>
		<CanonRow
			@title="Words"
			@detail={{SUBTITLES.words}}
			as |titleId|
		>
			<CanonStepper
				class="dt-set-stepper"
				@onStep={{this.stepWords}}
			>
				<output
					class="dt-set-step-value"
					aria-labelledby={{titleId}}
				>{{this.words}}</output>
			</CanonStepper>
		</CanonRow>
		<CanonRow
			@title="Separator"
			@detail={{SUBTITLES.separator}}
			as |titleId|
		>
			<CanonSegmented
				aria-labelledby={{titleId}}
				@items={{SEPARATOR_TITLES}}
				@selected={{this.separator}}
				@onChange={{this.pickSeparator}}
			/>
		</CanonRow>
		<CanonRow
			@title="Capitalise first"
			@detail={{SUBTITLES.capitaliseFirst}}
			as |titleId|
		>
			<CanonSwitch
				aria-labelledby={{titleId}}
				@on={{this.value.capitaliseFirst}}
				@onChange={{fn this.flip "capitaliseFirst"}}
			/>
		</CanonRow>
		<CanonRow
			@title="Trailing digit"
			@detail={{SUBTITLES.trailingDigit}}
			as |titleId|
		>
			<CanonSwitch
				aria-labelledby={{titleId}}
				@on={{this.value.trailingDigit}}
				@onChange={{fn this.flip "trailingDigit"}}
			/>
		</CanonRow>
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
			@title="Transcription model"
			@subtitle={{SUBTITLES.whisperModel}}
			@options={{WHISPER_MODELS}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.whisperLanguage"
			@title="Transcription language"
			@subtitle={{SUBTITLES.whisperLanguage}}
			@options={{LANGUAGE_OPTIONS}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="tools.subtitleFormat"
			@title="Subtitle format"
			@subtitle={{SUBTITLES.subtitleFormat}}
			@options={{SUBTITLE_FORMATS}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.bgRemovalModel"
			@title="Background model"
			@subtitle={{SUBTITLES.bgRemovalModel}}
			@options={{BG_MODELS}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="tools.forceWasm"
			@title="GPU"
			@subtitle={{SUBTITLES.forceWasm}}
			@options={{GPU}}
		/>
		<TextRow
			@draft={{@draft}}
			@id="tools.commentAuthor"
			@title="Comment author"
			@subtitle={{SUBTITLES.commentAuthor}}
			@maxLength={{200}}
		/>
		<GoRow
			@title="Saved signatures"
			@subtitle={{SUBTITLES.savedSignatures}}
			@detail={{this.signatureCount}}
			@onClick={{this.savedSignatures}}
		/>
		<CanonRow
			@title="Substrata guides"
			@detail={{SUBTITLES.substrataGuides}}
			as |titleId|
		>
			<CanonSwitch
				aria-labelledby={{titleId}}
				@on={{this.guides}}
				@onChange={{this.setGuides}}
			/>
		</CanonRow>
		<SwitchRow
			@draft={{@draft}}
			@id="tools.substrataAutosave"
			@title="Substrata autosave"
			@subtitle={{SUBTITLES.substrataAutosave}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="tools.substrataIntro"
			@title="Substrata intro"
			@subtitle={{SUBTITLES.substrataIntro}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="tools.panelMemory"
			@title="Panel memory"
			@subtitle={{SUBTITLES.panelMemory}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="tools.errataAutosave"
			@title="Errata autosave"
			@subtitle={{SUBTITLES.errataAutosave}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.qrStyle"
			@title="QR style"
			@subtitle={{SUBTITLES.qrStyle}}
			@options={{QR_STYLES}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.largeTypeTheme"
			@title="Large Type theme"
			@subtitle={{SUBTITLES.largeTypeTheme}}
			@options={{LARGE_TYPE_THEMES}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="tools.angleUnit"
			@title="Angle unit"
			@subtitle={{SUBTITLES.angleUnit}}
			@options={{ANGLE_UNITS}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.calculatorPrecision"
			@title="Mantissa"
			@subtitle={{SUBTITLES.calculatorPrecision}}
			@options={{PRECISIONS}}
		/>
		<SelectRow
			@draft={{@draft}}
			@id="tools.timecodeFps"
			@title="Timecode rate"
			@subtitle={{SUBTITLES.timecodeFps}}
			@options={{RATES}}
		/>
		<GoRow
			@title="Password defaults"
			@subtitle={{SUBTITLES.passwordDefaults}}
			@onClick={{this.passwordDefaults}}
		/>
		<SegmentRow
			@draft={{@draft}}
			@id="tools.jsonIndent"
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
