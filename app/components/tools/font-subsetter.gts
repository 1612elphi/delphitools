import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { htmlSafe } from '@ember/template';
import { modifier } from 'ember-modifier';
import CanonButton from 'delphicanon/components/canon-button';
import CanonCanvas from 'delphicanon/components/canon-canvas';
import CanonCodeBlock from 'delphicanon/components/canon-code-block';
import CanonCompressionScale from 'delphicanon/components/canon-compression-scale';
import CanonGrid from 'delphicanon/components/canon-grid';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonRow from 'delphicanon/components/canon-row';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSplit from 'delphicanon/components/canon-split';
import CanonStatus from 'delphicanon/components/canon-status';
import CanonTextCell from 'delphicanon/components/canon-text-cell';
import CanonTextInput from 'delphicanon/components/canon-text-input';
import CanonTiles from 'delphicanon/components/canon-tiles';
import CanonValueLine from 'delphicanon/components/canon-value-line';
import { IconSvg } from 'delphitools-v2/components/icon';
import {
	readFont,
	tableDescriptions,
	type FontFacts,
} from 'delphitools-v2/components/tools/font-explorer/sfnt';
import Drop from 'delphitools-v2/components/tools/media/drop';
import Job, { JobProgress } from 'delphitools-v2/components/tools/media/job';
import type { JobOutcome } from 'delphitools-v2/lib/job-notify';
import Slot from 'delphitools-v2/components/tools/media/slot';
import { getSetting } from 'delphitools-v2/lib/settings/store';
import { downloadBlob } from 'delphitools-v2/lib/download';
import { formatBytes } from 'delphitools-v2/lib/image-compress';
import filePaste, { matchesAccept } from 'delphitools-v2/modifiers/file-paste';
import {
	faceStyle,
	glyphMap,
} from 'delphitools-v2/components/tools/font-subsetter/cmap';
import {
	FORMATS,
	PRESETS,
	blockedFormats,
	fontFaceCss,
	keptCodes,
	mergeRanges,
	parseRanges,
	selectedRanges,
	subsetName,
	textCodes,
	type Range,
} from 'delphitools-v2/components/tools/font-subsetter/selection';
import type {
	Reply,
	Request,
} from 'delphitools-v2/components/tools/font-subsetter/subset.worker';
import './media/media.css';
import './font-subsetter/font-subsetter.css';

const ACCEPT = '.ttf,.otf,.woff,.woff2';
// any text file adds its characters to the selection
const TEXT_ACCEPT = '.txt,text/*';
const DROP_ACCEPT = `${ACCEPT},${TEXT_ACCEPT}`;
const NOT_A_FONT = 'Please upload a font file (.ttf, .otf, .woff, .woff2)';
const LOAD_FAILED =
	'Failed to load font. The file may be corrupted or invalid.';
const DEFAULT_PREVIEW = 'The quick brown fox jumps over the lazy dog';
const FORMAT_LABELS = FORMATS.map((f) => f.label);
const TTF = 2;
const OTF = 3;
const count = (n: number) => n.toLocaleString('en');
// typing in the custom field settles before a recount
const COUNT_DELAY = 120;

const BAD_RANGES = 'Please specify range as U+0000-00FF: {tokens}';

const Trash = <template><IconSvg @name="trash-2" /></template>;
const Cut = <template><IconSvg @name="scissors" /></template>;
const FileText = <template><IconSvg @name="file-text" /></template>;

const keepPaste = (event: Event) => event.stopPropagation();

let familySeq = 0;

interface Source {
	file: File;
	sfnt: ArrayBuffer;
	facts: FontFacts;
	cmap: Map<number, number>;
	weight: string;
	stretch?: string;
	italic: boolean;
	family: string;
}

interface Result {
	blob: Blob;
	size: number;
	glyphs: number;
	tables: string[];
	family: string;
}

interface TextFile {
	name: string;
	/** Its distinct characters, controls left out, merged. */
	ranges: Range[];
	characters: number;
}

type Done = Exclude<Reply, { progress: number }>;

interface Call {
	resolve: (done: Done) => void;
	reject: (error: Error) => void;
}

async function loadFace(family: string, bytes: ArrayBuffer | Uint8Array) {
	const face = new FontFace(family, bytes as BufferSource);
	await face.load();
	document.fonts.add(face);
	return face;
}

export default class FontSubsetter extends Component {
	drop = new Drop(DROP_ACCEPT, (files) => this.take(files), true);

	@tracked source: Source | null = null;
	@tracked opening: File | null = null;
	@tracked error: string | null = null;
	@tracked text = '';
	@tracked presets: string[] = ['basic-latin'];
	@tracked custom = '';
	@tracked textFiles: TextFile[] = [];
	@tracked formatIndex = 0;
	@tracked previewText = DEFAULT_PREVIEW;
	@tracked glyphs?: number;
	@tracked result: Result | null = null;
	@tracked subsetting = false;
	@tracked progress?: number;
	@tracked failed = false;

	#worker?: Worker;
	#calls = new Map<number, Call>();
	#ids = 0;
	#faces: FontFace[] = [];
	#textInput?: HTMLInputElement;
	#seq = 0;
	#opened = 0;
	#counted = 0;
	#countTimer?: number;

	willDestroy() {
		super.willDestroy();
		window.clearTimeout(this.#countTimer);
		this.#stop();
		this.#dropFaces(0);
	}

	get cff() {
		const tables = this.source?.facts.tables ?? [];
		return tables.includes('CFF ') || tables.includes('CFF2');
	}

	get blocked() {
		return blockedFormats(this.cff);
	}

	get format() {
		return FORMATS[this.formatIndex]!;
	}

	@cached
	get parsed() {
		return parseRanges(this.custom);
	}

	get badRanges() {
		const { invalid } = this.parsed;
		return invalid.length
			? BAD_RANGES.replace('{tokens}', invalid.join(', '))
			: '';
	}

	@cached
	get ranges() {
		return selectedRanges(this.text, this.presets, [
			...this.parsed.ranges,
			...this.textFiles.flatMap((f) => f.ranges),
		]);
	}

	get textFileRows() {
		return this.textFiles.map((file, index) => ({
			name: file.name,
			detail: `${count(file.characters)} ${file.characters === 1 ? 'character' : 'characters'}`,
			index,
		}));
	}

	@cached
	get kept() {
		return this.source
			? keptCodes(this.ranges, this.source.cmap)
			: [];
	}

	get counts() {
		return [
			{ label: 'Characters', value: count(this.kept.length) },
			{
				label: 'Glyphs',
				value:
					this.glyphs === undefined
						? '—'
						: count(this.glyphs),
			},
		];
	}

	get presetCells() {
		return PRESETS.map((p) => ({
			...p,
			active: this.presets.includes(p.id),
		}));
	}

	get overview() {
		const { source } = this;
		if (!source) return [];
		return [
			{ label: 'Family', value: source.facts.family || '—' },
			{ label: 'Style', value: source.facts.style },
			{
				label: 'Glyphs',
				value: count(source.facts.glyphCount),
			},
			{ label: 'Size', value: formatBytes(source.file.size) },
		];
	}

	get outputName() {
		return this.source
			? subsetName(
					this.source.file.name,
					this.format,
					getSetting('output.fileNames'),
				)
			: '';
	}

	get css() {
		const { source } = this;
		if (!source || !this.ranges.length) return '';
		return fontFaceCss({
			family:
				source.facts.family ||
				source.file.name.replace(/\.[^.]+$/, ''),
			file: this.outputName,
			format: this.format,
			weight: source.weight,
			stretch: source.stretch,
			italic: source.italic,
			ranges: this.ranges,
		});
	}

	get resultRow() {
		const { result } = this;
		if (!result) return null;
		return {
			name: this.outputName,
			detail: [
				formatBytes(result.size),
				`${count(result.glyphs)} glyphs`,
			].join(' · '),
		};
	}

	get scale() {
		const { result, source } = this;
		return result && source
			? { before: source.file.size, after: result.size }
			: null;
	}

	get dropped() {
		const { result, source } = this;
		if (!result || !source) return [];
		return source.facts.tables
			.filter((tag) => !result.tables.includes(tag))
			.map((tag) => ({
				tag: tag.trim(),
				description: tableDescriptions[tag] ?? '—',
			}));
	}

	get previewStyle() {
		const family =
			this.result?.family ?? this.source?.family ?? 'inherit';
		return htmlSafe(`font-family: ${family}, var(--canon-font)`);
	}

	/** Ends the worker, its font and every call in flight; the next call starts a new one. */
	#stop() {
		this.#worker?.terminate();
		this.#worker = undefined;
		for (const call of this.#calls.values())
			call.reject(new Error('stopped'));
		this.#calls.clear();
	}

	#ensure(): Worker {
		if (this.#worker) return this.#worker;
		const worker = new Worker(
			new URL(
				'./font-subsetter/subset.worker.ts',
				import.meta.url,
			),
			{ type: 'module' },
		);
		worker.onmessage = ({ data }: MessageEvent<Reply>) => {
			if ('progress' in data) {
				this.progress = data.progress;
				return;
			}
			const call = this.#calls.get(data.id);
			this.#calls.delete(data.id);
			if ('error' in data)
				call?.reject(new Error(data.error));
			else call?.resolve(data);
		};
		worker.onerror = () => this.#stop();
		this.#worker = worker;
		if (this.source) {
			const load = this.source.sfnt.slice(0);
			worker.postMessage({ id: 0, load }, [load]);
		}
		return worker;
	}

	#call(request: Request): Promise<Done> {
		const worker = this.#ensure();
		const id = ++this.#ids;
		return new Promise((resolve, reject) => {
			this.#calls.set(id, { resolve, reject });
			worker.postMessage({ ...request, id });
		});
	}

	#recount() {
		window.clearTimeout(this.#countTimer);
		const counted = ++this.#counted;
		const codes = this.kept;
		if (!this.source || !codes.length) {
			this.glyphs = undefined;
			return;
		}
		this.#countTimer = window.setTimeout(() => {
			this.#call({ count: codes }).then(
				(done) => {
					if (
						counted === this.#counted &&
						'glyphs' in done
					)
						this.glyphs = done.glyphs;
				},
				() => {
					if (counted === this.#counted)
						this.glyphs = undefined;
				},
			);
		}, COUNT_DELAY);
	}

	/** Removes every face added after the first `keep`. */
	#dropFaces(keep: number) {
		for (const face of this.#faces.splice(keep))
			document.fonts.delete(face);
	}

	load = (file: File) => {
		if (!matchesAccept(file, ACCEPT)) {
			this.error = NOT_A_FONT;
			return;
		}
		void this.#open(file);
	};

	/** A drop: the first font opens, every text file adds its characters. */
	take = (files: File[]) => {
		const font = files.find((f) => matchesAccept(f, ACCEPT));
		if (font) this.load(font);
		void this.#addText(files.filter((f) => f !== font));
	};

	// shortcut: decodes and scans on the main thread, fine to a few MB of text; move into the worker if novels stall the page
	async #addText(files: File[]) {
		if (!files.length) return;
		const added: TextFile[] = [];
		for (const file of files) {
			const codes = new Set(textCodes(await file.text()));
			added.push({
				name: file.name,
				ranges: mergeRanges(
					[...codes].map((code): Range => [
						code,
						code,
					]),
				),
				characters: codes.size,
			});
		}
		if (this.isDestroying) return;
		this.textFiles = [...this.textFiles, ...added];
		this.#selectionChanged();
	}

	keepTextInput = modifier((input: HTMLInputElement) => {
		this.#textInput = input;
	});

	chooseText = () => this.#textInput?.click();

	uploadText = (event: Event) => {
		const input = event.target as HTMLInputElement;
		const files = [...(input.files ?? [])];
		input.value = '';
		void this.#addText(files);
	};

	removeTextFile = (index: number) => {
		this.textFiles = this.textFiles.filter((_, i) => i !== index);
		this.#selectionChanged();
	};

	async #open(file: File) {
		this.clear();
		const opened = this.#opened;
		this.opening = file;
		try {
			const done = await this.#call({ open: file });
			if (opened !== this.#opened || !('sfnt' in done))
				return;
			const { sfnt } = done;
			const facts = readFont(sfnt);
			if (!facts) throw new Error('unreadable font');
			const family = `fs-source-${familySeq++}`;
			const face = await loadFace(family, sfnt.slice(0));
			if (opened !== this.#opened)
				return void document.fonts.delete(face);
			this.#faces = [face];
			this.source = {
				file,
				sfnt,
				facts,
				cmap: glyphMap(sfnt),
				...faceStyle(sfnt),
				family,
			};
			if (this.cff && this.formatIndex === TTF)
				this.formatIndex = OTF;
			this.#recount();
		} catch (cause) {
			if (opened !== this.#opened) return;
			console.error('Font load failed:', cause);
			this.error = LOAD_FAILED;
		} finally {
			if (opened === this.#opened) this.opening = null;
		}
	}

	subset = () => void this.#subset();

	async #subset() {
		const { source, kept, format } = this;
		if (!source || !kept.length || this.subsetting) return;
		const seq = ++this.#seq;
		this.subsetting = true;
		this.failed = false;
		this.progress = undefined;
		try {
			const done = await this.#call({
				subset: kept,
				ext: format.ext,
			});
			if (seq !== this.#seq || !('bytes' in done)) return;
			const family = `fs-subset-${familySeq++}`;
			const face = await loadFace(family, done.bytes);
			if (seq !== this.#seq)
				return void document.fonts.delete(face);
			this.#faces.push(face);
			this.result = {
				blob: new Blob([done.bytes], {
					type: `font/${format.ext}`,
				}),
				size: done.bytes.byteLength,
				glyphs: done.glyphs,
				tables: done.tables,
				family,
			};
		} catch (cause) {
			if (seq !== this.#seq) return;
			console.error('Subset failed:', cause);
			this.failed = true;
		} finally {
			if (seq === this.#seq) this.subsetting = false;
		}
	}

	#invalidate() {
		this.#seq++;
		if (this.subsetting) this.#stop();
		this.subsetting = false;
		this.failed = false;
		this.result = null;
		this.#dropFaces(1);
	}

	#selectionChanged() {
		this.#invalidate();
		this.#recount();
	}

	get openOutcome(): JobOutcome {
		if (this.source) return 'done';
		return this.error ? 'failed' : 'cancelled';
	}

	cancel = () => {
		if (this.opening) this.clear();
		else this.#selectionChanged();
	};

	setText = (text: string) => {
		this.text = text;
		this.#selectionChanged();
	};

	togglePreset = (id: string) => {
		this.presets = this.presets.includes(id)
			? this.presets.filter((p) => p !== id)
			: [...this.presets, id];
		this.#selectionChanged();
	};

	setCustom = (value: string) => {
		this.custom = value;
		this.#selectionChanged();
	};

	pickFormat = (index: number) => {
		if (index === this.formatIndex) return;
		this.formatIndex = index;
		this.#invalidate();
	};

	setPreview = (event: Event) =>
		(this.previewText = (
			event.target as HTMLTextAreaElement
		).value);

	save = () => {
		if (this.result)
			downloadBlob(this.result.blob, this.outputName);
	};

	clear = () => {
		this.#opened++;
		this.#invalidate();
		window.clearTimeout(this.#countTimer);
		this.#stop();
		this.#dropFaces(0);
		this.opening = null;
		this.source = null;
		this.glyphs = undefined;
		this.error = null;
	};

	<template>
		<CanonSplit
			class="font-subsetter"
			@oneColumn={{true}}
			@collapsesTo={{110}}
			{{filePaste this.load accept=ACCEPT}}
			{{on "dragover" this.drop.enter}}
			{{on "dragleave" this.drop.leave}}
			{{on "drop" this.drop.drop}}
		>
			<:banner>
				<CanonCanvas @height={{220}}>
					{{#if this.source}}
						<textarea
							class="fs-preview"
							style={{this.previewStyle}}
							value={{this.previewText}}
							spellcheck="false"
							aria-label="Preview"
							{{on
								"input"
								this.setPreview
							}}
							{{on "paste" keepPaste}}
						></textarea>
					{{else}}
						<Slot
							@prompt="Drop font file here"
							@icon="file-type"
							@accept={{ACCEPT}}
							@fills={{true}}
							@over={{this.drop.over}}
							@onFile={{this.load}}
						/>
					{{/if}}
				</CanonCanvas>
			</:banner>
			<:sidebar>
				{{#if this.opening}}
					<CanonRows @framed={{true}}>
						<CanonHeading @text="Source" />
						<CanonRow
							class="fs-source"
							@title={{this.opening.name}}
							@form="flush"
						/>
						<JobProgress
							@outcome={{this.openOutcome}}
							@onCancel={{this.cancel}}
						/>
					</CanonRows>
				{{else if this.source}}
					<CanonRows @framed={{true}}>
						<CanonHeading @text="Source" />
						<CanonRow
							class="fs-source"
							@title={{this.source.file.name}}
							@form="flush"
						>
							<CanonButton
								@kind="cell"
								@text="Clear"
								@icon={{Trash}}
								@onClick={{this.clear}}
							/>
						</CanonRow>
						{{#each
							this.overview
							key="label"
							as |line|
						}}
							<CanonValueLine
								@label={{line.label}}
								@value={{line.value}}
								@labelWidth={{64}}
							/>
						{{/each}}
					</CanonRows>
				{{/if}}
				{{#if this.error}}
					<CanonRows @framed={{true}}>
						<CanonStatus
							class="fs-error"
							@text={{this.error}}
							@tone="warn"
							@row={{true}}
						/>
					</CanonRows>
				{{/if}}
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Text" />
					<CanonTextInput
						class="fs-text"
						@height={{96}}
						@label="Text"
						@onChange={{this.setText}}
						{{on "paste" keepPaste}}
					/>
					{{#each this.textFileRows as |file|}}
						<CanonRow
							class="fs-text-file"
							@title={{file.name}}
							@detail={{file.detail}}
							@form="flush"
						>
							<CanonButton
								@kind="cell"
								@text="Remove"
								@icon={{Trash}}
								@onClick={{fn
									this.removeTextFile
									file.index
								}}
							/>
						</CanonRow>
					{{/each}}
					<CanonButton
						class="fs-add-text"
						@text="Add text file"
						@icon={{FileText}}
						@onClick={{this.chooseText}}
					/>
					<input
						type="file"
						class="fs-hidden-input"
						accept={{TEXT_ACCEPT}}
						multiple
						aria-label="Add text file"
						tabindex="-1"
						{{this.keepTextInput}}
						{{on "change" this.uploadText}}
					/>
					<CanonHeading @text="Ranges" />
					<CanonGrid
						class="fs-presets"
						@columns={{2}}
					>
						{{#each
							this.presetCells
							key="id"
							as |cell|
						}}
							<CanonButton
								@kind="segment"
								@text={{cell.label}}
								@selected={{cell.active}}
								@onClick={{fn
									this.togglePreset
									cell.id
								}}
								aria-pressed={{if
									cell.active
									"true"
									"false"
								}}
							/>
						{{/each}}
					</CanonGrid>
					<CanonHeading @text="Custom" />
					<CanonTextCell
						class="fs-custom"
						@value={{this.custom}}
						@placeholder="U+0000-00FF, U+20AC"
						@onChange={{this.setCustom}}
						aria-label="Custom ranges"
						{{on "paste" keepPaste}}
					/>
					{{#if this.badRanges}}
						<CanonStatus
							class="fs-bad"
							@text={{this.badRanges}}
							@tone="warn"
							@row={{true}}
						/>
					{{/if}}
					<CanonTiles
						class="fs-counts"
						@items={{this.counts}}
					/>
				</CanonRows>
				<CanonRows @framed={{true}} class="fs-output">
					<CanonHeading @text="Format" />
					<CanonSegmented
						class="fs-formats"
						@items={{FORMAT_LABELS}}
						@selected={{this.formatIndex}}
						@disabled={{this.subsetting}}
						@disabledIndices={{this.blocked}}
						@onChange={{this.pickFormat}}
					/>
					{{#if this.cff}}
						<CanonStatus
							class="fs-format-note"
							@text="TTF: CFF outlines"
							@tone="muted"
							@row={{true}}
						/>
					{{/if}}
					<Job
						@title="Subset"
						@icon={{Cut}}
						@failure="Failed"
						@disabled={{if
							this.kept.length
							false
							true
						}}
						@busy={{this.subsetting}}
						@progress={{this.progress}}
						@failed={{this.failed}}
						@result={{this.resultRow}}
						@onRun={{this.subset}}
						@onCancel={{this.cancel}}
						@onSave={{this.save}}
					/>
					{{#if this.scale}}
						<CanonHeading @text="Size" />
						<CanonCompressionScale
							class="fs-scale"
							@before={{this.scale.before}}
							@after={{this.scale.after}}
							@format={{this.format.label}}
						/>
					{{/if}}
				</CanonRows>
			</:sidebar>
			<:main>
				{{#if this.css}}
					<CanonRows
						@framed={{true}}
						class="fs-css"
					>
						<CanonCodeBlock
							@code={{this.css}}
							@language="CSS"
						/>
					</CanonRows>
				{{/if}}
				{{#if this.dropped.length}}
					<CanonRows
						@framed={{true}}
						class="fs-dropped"
					>
						<CanonHeading
							@text="Dropped tables"
						/>
						{{#each
							this.dropped key="tag"
							as |table|
						}}
							<CanonValueLine
								@label={{table.tag}}
								@value={{table.description}}
								@labelWidth={{48}}
							/>
						{{/each}}
					</CanonRows>
				{{/if}}
			</:main>
		</CanonSplit>
	</template>
}
