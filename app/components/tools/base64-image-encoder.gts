import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import type Owner from '@ember/owner';
import CanonButton from 'delphicanon/components/canon-button';
import CanonCanvas from 'delphicanon/components/canon-canvas';
import CanonDropZone from 'delphicanon/components/canon-drop-zone';
import CanonEmptyRow from 'delphicanon/components/canon-empty-row';
import CanonGrid from 'delphicanon/components/canon-grid';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSplit from 'delphicanon/components/canon-split';
import CanonStatus from 'delphicanon/components/canon-status';
import type CanonToastService from 'delphicanon/services/canon-toast';
import { autoCopy } from 'delphitools-v2/lib/output-prefs';
import { IconSvg } from 'delphitools-v2/components/icon';
import { formatBytes } from 'delphitools-v2/lib/image-compress';
import filePaste, { matchesAccept } from 'delphitools-v2/modifiers/file-paste';
import stepKeys from 'delphitools-v2/modifiers/step-keys';
import DownloadAll from 'delphitools-v2/components/tools/media/download-all';
import Pager from 'delphitools-v2/components/tools/media/pager';
import { drawnSample } from 'delphitools-v2/components/tools/image-compressor/sample';
import {
	maxBytes,
	rawBase64,
	tuning,
} from 'delphitools-v2/components/tools/base64-image-encoder/mosaic';
import Mosaic, {
	type MosaicImage,
} from 'delphitools-v2/components/tools/base64-image-encoder/picture';
import './base64-image-encoder/base64-image-encoder.css';

interface Encoded extends MosaicImage {
	dataUri: string;
	bytes: number;
	sizes: string;
}

const thumbnailSide = 240;

const INPUTS = ['Solo', 'Batch'];

const Copy = <template><IconSvg @name="copy" /></template>;
const Trash = <template><IconSvg @name="trash-2" /></template>;
const Remove = <template><IconSvg @name="x" /></template>;

const keepPaste = (event: Event) => event.stopPropagation();

const selectAll = (event: Event) =>
	(event.target as HTMLTextAreaElement).select();

function readDataUri(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () =>
			reject(reader.error ?? new Error('read'));
		reader.readAsDataURL(file);
	});
}

async function thumbnailOf(dataUri: string) {
	const image = new Image();
	image.src = dataUri;
	try {
		await image.decode();
	} catch {
		return undefined;
	}
	const { naturalWidth: width, naturalHeight: height } = image;
	if (!width || !height) return undefined;
	const scale = Math.min(1, thumbnailSide / Math.max(width, height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	canvas.getContext('2d')?.drawImage(
		image,
		0,
		0,
		canvas.width,
		canvas.height,
	);
	return canvas;
}

export default class Base64ImageEncoder extends Component {
	@service('canon-toast') declare toast: CanonToastService;
	@tracked images: Encoded[] = [];
	@tracked selected?: string;
	@tracked skipped: string[] = [];
	@tracked isBatch = false;
	#queued: File[] = [];

	constructor(owner: Owner, args: object) {
		super(owner, args);
		if (
			new URLSearchParams(window.location.search).has(
				'b64Sample',
			)
		)
			void drawnSample().then((file) => this.queue(file));
	}

	get shownIndex() {
		return Math.max(
			0,
			this.images.findIndex(
				(image) => image.id === this.selected,
			),
		);
	}

	get shown() {
		return this.images[this.shownIndex];
	}

	get strip() {
		if (this.isBatch) return this.images;
		return this.shown ? [this.shown] : [];
	}

	get rows() {
		return this.images.map((image, index) => ({
			image,
			number: `${index + 1}`,
			shown: index === this.shownIndex,
		}));
	}

	// ponytail: four sizes by count; past about 24 the strip clips; the batch list names them all
	get thumbSize() {
		const count = this.strip.length;
		if (count === 1) return 'one';
		if (count <= 6) return 'few';
		return count <= 12 ? 'many' : 'lots';
	}

	get hasList() {
		return this.images.length > 0 || this.skipped.length > 0;
	}

	setInput = (index: number) => (this.isBatch = index === 1);

	// the flow hands pending files over one call each, so gather them into one load
	queue = (file: File) => {
		if (this.#queued.push(file) === 1)
			queueMicrotask(
				() =>
					void this.loadFiles(
						this.#queued.splice(0),
					),
			);
	};

	loadFiles = async (files: File[]) => {
		if (files.length > 1) this.isBatch = true;
		for (const file of files) {
			const image = await this.encode(file);
			if (!image || this.isDestroying) continue;
			const replaced =
				this.isBatch || this.images.length > 1
					? undefined
					: this.shown;
			this.images = replaced
				? this.images.map((old) =>
						old === replaced ? image : old,
					)
				: [...this.images, image];
			this.selected = image.id;
		}
		if (!this.isBatch && this.shown)
			void autoCopy(this.shown.dataUri);
	};

	allowDrop = (event: DragEvent) => {
		if (event.dataTransfer?.types.includes('Files'))
			event.preventDefault();
	};

	dropAnywhere = (event: DragEvent) => {
		if (event.defaultPrevented) return;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length === 0) return;
		event.preventDefault();
		void this.loadFiles(files);
	};

	encode = async (file: File): Promise<Encoded | undefined> => {
		const name = file.name || 'image';
		if (!matchesAccept(file, 'image/*')) {
			this.skipped = [
				...this.skipped,
				`${name} is not an image`,
			];
			return;
		}
		if (file.size > maxBytes) {
			this.skipped = [
				...this.skipped,
				`${name} is ${formatBytes(file.size)}, over the 5 MB limit`,
			];
			return;
		}
		let dataUri: string;
		try {
			dataUri = await readDataUri(file);
		} catch {
			this.skipped = [
				...this.skipped,
				`${name} is not an image`,
			];
			return;
		}
		const thumbnail = await thumbnailOf(dataUri);
		return {
			id: crypto.randomUUID(),
			name,
			raw: rawBase64(dataUri),
			dataUri,
			bytes: file.size,
			uriBytes: dataUri.length,
			sizes: `${formatBytes(file.size)} → ${formatBytes(dataUri.length)}`,
			thumbnail,
		};
	};

	select = (id: string) => (this.selected = id);

	stepBatch = (delta: number) => {
		this.selected =
			this.images[
				Math.max(
					0,
					Math.min(
						this.shownIndex + delta,
						this.images.length - 1,
					),
				)
			]?.id;
	};

	remove = (id: string) => {
		const index = this.images.findIndex((image) => image.id === id);
		this.images = this.images.filter((image) => image.id !== id);
		if (this.selected === id)
			this.selected = (
				this.images[index] ?? this.images[index - 1]
			)?.id;
	};

	clearAll = () => {
		this.images = [];
		this.skipped = [];
		this.selected = undefined;
	};

	encodedFiles = () =>
		this.images.map((image) => ({
			name: `${image.name.replace(/\.[^.]*$/, '')}.txt`,
			blob: new Blob([image.dataUri], { type: 'text/plain' }),
		}));

	copyRaw = (image: Encoded) => void this.toast.copy(image.raw);

	copyUri = (image: Encoded) => void this.toast.copy(image.dataUri);

	<template>
		<CanonSplit
			class="b64-encoder"
			{{filePaste this.queue accept="image/*"}}
			{{stepKeys this.stepBatch active=this.isBatch}}
			{{on "dragover" this.allowDrop}}
			{{on "drop" this.dropAnywhere}}
		>
			<:banner>
				<CanonCanvas @height={{tuning.height}}>
					<Mosaic @image={{this.shown}} />
				</CanonCanvas>
			</:banner>
			<:sidebar>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Images" />
					<div
						class="b64-drop-wrap
							{{if
								this.strip.length
								'b64-drop-wrap--filled'
							}}"
					>
						<CanonDropZone
							class="b64-drop"
							@prompt="Drop images here"
							@accept=""
							@multiple={{true}}
							@paste={{false}}
							@onFiles={{this.loadFiles}}
							{{on "paste" keepPaste}}
						/>
						{{#if this.strip.length}}
							<div
								class="b64-drop-shown b64-drop-shown--{{this.thumbSize}}"
								aria-hidden="true"
							>
								{{#each
									this.strip
									key="id"
									as |image|
								}}
									<img
										src={{image.dataUri}}
										alt=""
									/>
								{{/each}}
							</div>
						{{/if}}
					</div>
					{{#if this.skipped.length}}
						<CanonHeading @text="Skipped" />
						{{#each
							this.skipped
							as |reason|
						}}
							<CanonStatus
								@text={{reason}}
								@tone="warn"
								@row={{true}}
							/>
						{{/each}}
					{{/if}}
					{{#if this.hasList}}
						<CanonButton
							class="b64-clear"
							@text="Clear all"
							@icon={{Trash}}
							@onClick={{this.clearAll}}
						/>
					{{/if}}
				</CanonRows>
			</:sidebar>
			<:main>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Input" />
					<CanonSegmented
						@items={{INPUTS}}
						@selected={{if
							this.isBatch
							1
							0
						}}
						@onChange={{this.setInput}}
						aria-label="Input"
					/>
				</CanonRows>
				{{#if this.isBatch}}
					<Pager
						@page={{this.shownIndex}}
						@count={{this.images.length}}
						@onStep={{this.stepBatch}}
						@previous="Previous image"
						@next="Next image"
					/>
				{{/if}}
				{{#let this.shown as |image|}}
					{{#if image}}
						<CanonRows
							class="b64-block"
							@framed={{true}}
						>
							<div class="b64-top">
								<div
									class="b64-head"
								>
									<span
										class="b64-thumb"
									>
										<img
											src={{image.dataUri}}
											alt=""
										/>
									</span>
									<span
										class="b64-meta"
									>
										<span
											class="b64-name"
										>{{image.name}}</span>
										<span
											class="b64-size"
										>{{image.sizes}}</span>
									</span>
								</div>
								<CanonButton
									class="b64-remove"
									@kind="cell"
									@icon={{Remove}}
									@label="Remove"
									@onClick={{fn
										this.remove
										image.id
									}}
								/>
							</div>
							<textarea
								class="b64-text"
								readonly
								rows="4"
								aria-label="Base64 data URI"
								value={{image.dataUri}}
								{{on
									"focus"
									selectAll
								}}
								{{on
									"click"
									selectAll
								}}
							></textarea>
							<CanonGrid>
								<CanonButton
									class="b64-copy-raw"
									@text="Copy Raw Base64"
									@icon={{Copy}}
									@onClick={{fn
										this.copyRaw
										image
									}}
								/>
								<CanonButton
									class="b64-copy-uri"
									@kind="primary"
									@text="Copy Data URI"
									@icon={{Copy}}
									@onClick={{fn
										this.copyUri
										image
									}}
								/>
							</CanonGrid>
						</CanonRows>
					{{else}}
						<CanonRows @framed={{true}}>
							<CanonHeading
								@text="Encoded"
							/>
							<CanonEmptyRow
								@text="Data URI"
							/>
						</CanonRows>
					{{/if}}
				{{/let}}
				{{#if this.isBatch}}
					<CanonRows
						class="b64-batch"
						@framed={{true}}
					>
						<CanonHeading @text="Batch" />
						{{#each
							this.rows key="image.id"
							as |row|
						}}
							<button
								type="button"
								class="b64-head b64-pick
									{{if
										row.shown
										'b64-pick--shown'
									}}"
								aria-current={{if
									row.shown
									"true"
								}}
								{{on
									"click"
									(fn
										this.select
										row.image.id
									)
								}}
								{{on
									"focus"
									(fn
										this.select
										row.image.id
									)
								}}
							>
								<span
									class="b64-index"
								>{{row.number}}</span>
								<span
									class="b64-thumb"
								>
									<img
										src={{row.image.dataUri}}
										alt=""
									/>
								</span>
								<span
									class="b64-meta"
								>
									<span
										class="b64-name"
									>{{row.image.name}}</span>
									<span
										class="b64-size"
									>{{row.image.sizes}}</span>
								</span>
							</button>
						{{else}}
							<CanonEmptyRow
								@text="Images"
							/>
						{{/each}}
						{{#if this.images.length}}
							<DownloadAll
								@kind="secondary"
								@files={{this.encodedFiles}}
								@zipName="base64.zip"
							/>
						{{/if}}
					</CanonRows>
				{{/if}}
			</:main>
		</CanonSplit>
	</template>
}
