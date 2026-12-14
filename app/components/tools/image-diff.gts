import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { isDestroying, registerDestructor } from '@ember/destroyable';
import { fn } from '@ember/helper';
import { service } from '@ember/service';
import { on } from '@ember/modifier';
import type Owner from '@ember/owner';
import CanonButton from 'delphicanon/components/canon-button';
import CanonCanvas from 'delphicanon/components/canon-canvas';
import CanonGrid from 'delphicanon/components/canon-grid';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonRow from 'delphicanon/components/canon-row';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSlider from 'delphicanon/components/canon-slider';
import CanonSplit from 'delphicanon/components/canon-split';
import CanonStatus from 'delphicanon/components/canon-status';
import CanonTiles from 'delphicanon/components/canon-tiles';
import { stem } from 'delphicanon/lib/files';
import type CanonToastService from 'delphicanon/services/canon-toast';
import { IconSvg } from 'delphitools-v2/components/icon';
import Drop from 'delphitools-v2/components/tools/media/drop';
import { decodeImage } from 'delphitools-v2/lib/decode-image';
import { downloadBlob } from 'delphitools-v2/lib/download';
import { outputFileName } from 'delphitools-v2/lib/output-prefs';
import { downloadIcon, passAlong } from 'delphitools-v2/lib/flow-hooks';
import filePaste from 'delphitools-v2/modifiers/file-paste';
import {
	aligns,
	frameFor,
	sameSize,
	share,
	sideAspect,
	type DiffStats,
	type Size,
} from 'delphitools-v2/components/tools/image-diff/diff';
import type {
	DiffReply,
	DiffRequest,
} from 'delphitools-v2/components/tools/image-diff/diff-worker';
import Picture, {
	type Mode,
	type SideId,
} from 'delphitools-v2/components/tools/image-diff/picture';
import { samplePair } from 'delphitools-v2/components/tools/image-diff/sample';
import './image-diff/image-diff.css';

const ACCEPT = 'image/*';
// shortcut: longer sides decode scaled to this, past it three full-frame buffers outgrow tab memory
const MAX_SIDE = 8192;
const dash = '—';

const modes: Mode[] = ['swipe', 'onion', 'difference', 'side'];
const modeLabels = ['Swipe', 'Onion skin', 'Difference', 'Side by side'];
const alignLabels = ['Top left', 'Centre', 'Scale B'];

const Trash = <template><IconSvg @name="trash-2" /></template>;
const Swap = <template><IconSvg @name="arrow-left-right" /></template>;
const Copy = <template><IconSvg @name="copy" /></template>;
const Save = <template><IconSvg @name={{(downloadIcon)}} /></template>;

interface Side {
	url: string;
	bitmap: ImageBitmap;
	size: Size;
	name: string;
	stem: string;
}

const deltaReadout = (value: number) => `${value}`;
const opacityReadout = (value: number) => `${Math.round(value * 100)}%`;

export default class ImageDiff extends Component {
	@service('canon-toast') declare toast: CanonToastService;
	@tracked a?: Side;
	@tracked b?: Side;
	@tracked mode: Mode = 'swipe';
	@tracked alignIndex = 0;
	@tracked split = 0.5;
	@tracked opacity = 0.5;
	@tracked threshold = 10;
	@tracked stats?: DiffStats;
	@tracked heatmap?: ImageData;
	@tracked busy = false;

	drop = new Drop(ACCEPT, (files: File[]) => this.add(files), true);
	#worker = new Worker(
		new URL('./image-diff/diff-worker.ts', import.meta.url),
		{ type: 'module' },
	);
	#job = 0;
	#inFlight = false;
	/** A request waiting for the one in flight: true for new images. */
	#queued?: boolean;
	#loads = { a: 0, b: 0 };

	constructor(owner: Owner, args: object) {
		super(owner, args);
		const query = new URLSearchParams(window.location.search);
		const mode = modes.indexOf(query.get('imgDiffMode') as Mode);
		if (mode >= 0) this.mode = modes[mode]!;
		if (query.has('imgDiffSample'))
			void samplePair().then((files) => this.add(files));
		this.#worker.onmessage = ({ data }: MessageEvent<DiffReply>) =>
			this.#replied(data);
		this.#worker.onerror = () => {
			this.#inFlight = false;
			this.#queued = undefined;
			this.busy = false;
		};
		registerDestructor(this, () => {
			this.#worker.terminate();
			for (const side of [this.a, this.b]) this.#drop(side);
		});
	}

	@cached
	get frame() {
		const { a, b } = this;
		return a && b
			? frameFor(a.size, b.size, aligns[this.alignIndex]!)
			: undefined;
	}

	get differ() {
		const { a, b } = this;
		return !!(a && b && !sameSize(a.size, b.size));
	}

	get modeIndex() {
		return modes.indexOf(this.mode);
	}

	get onion() {
		return this.mode === 'onion';
	}

	get aspect() {
		const { frame } = this;
		if (!frame) return 1.5;
		const aspect =
			this.mode === 'side'
				? sideAspect(frame)
				: frame.width / frame.height;
		return Math.min(3, Math.max(1, aspect));
	}

	get shownBox() {
		return this.stats && this.heatmap ? this.stats.box : undefined;
	}

	get tiles() {
		const { stats } = this;
		const box = stats?.box;
		return [
			{
				label: 'Changed',
				value: stats
					? `${stats.changed.toLocaleString('en-GB')} px`
					: dash,
			},
			{ label: 'Share', value: stats ? share(stats) : dash },
			{
				label: 'Max delta',
				value: stats ? `${stats.max}` : dash,
			},
			{
				label: 'Box',
				value: box
					? `${box.width} × ${box.height}`
					: dash,
			},
			{
				label: 'Origin',
				value: box ? `${box.x}, ${box.y}` : dash,
			},
		];
	}

	get rows() {
		return (['a', 'b'] as SideId[]).map((id) => {
			const side = this[id];
			return {
				id,
				title: id.toUpperCase(),
				detail: side
					? `${side.name} · ${side.size.width} × ${side.size.height}`
					: dash,
				empty: !side,
			};
		});
	}

	get exportDisabled() {
		return !this.heatmap || !this.frame;
	}

	get swapDisabled() {
		return !this.a && !this.b;
	}

	get downloadText() {
		return passAlong('Download PNG');
	}

	/** Two or more files fill A and B; one fills the first empty slot, else B. */
	add = (files: File[]) => {
		const images = files.filter((f) => f.type.startsWith('image/'));
		if (images.length >= 2) {
			void this.load('a', images[0]!);
			void this.load('b', images[1]!);
		} else if (images[0])
			void this.load(this.a ? 'b' : 'a', images[0]);
	};

	pasted = (file: File) => this.add([file]);

	load = async (id: SideId, file: File) => {
		const run = ++this.#loads[id];
		let bitmap: ImageBitmap;
		try {
			bitmap = await decodeImage(file, MAX_SIDE);
		} catch {
			return;
		}
		if (run !== this.#loads[id] || isDestroying(this)) {
			bitmap.close();
			return;
		}
		this.#drop(this[id]);
		this[id] = {
			url: URL.createObjectURL(file),
			bitmap,
			size: { width: bitmap.width, height: bitmap.height },
			name: file.name,
			stem: stem(file.name) || 'image',
		};
		this.#fresh();
	};

	clear = (id: SideId) => {
		this.#loads[id]++;
		this.#drop(this[id]);
		this[id] = undefined;
		this.#fresh();
	};

	swap = () => {
		[this.a, this.b] = [this.b, this.a];
		this.#fresh();
	};

	setMode = (index: number) => {
		this.mode = modes[index]!;
	};

	setAlign = (index: number) => {
		this.alignIndex = index;
		this.#fresh();
	};

	setSplit = (value: number) => {
		this.split = value;
	};

	setOpacity = (value: number) => {
		this.opacity = value;
	};

	setThreshold = (value: number) => {
		this.threshold = value;
		this.#post(false);
	};

	#drop(side?: Side) {
		if (!side) return;
		URL.revokeObjectURL(side.url);
		side.bitmap.close();
	}

	#fresh() {
		this.stats = undefined;
		this.heatmap = undefined;
		this.#job++;
		this.#post(true);
	}

	#post(fresh: boolean) {
		const { a, b, frame } = this;
		if (!a || !b || !frame) return;
		this.busy = true;
		if (this.#inFlight) {
			this.#queued ||= fresh;
			return;
		}
		this.#inFlight = true;
		const id = ++this.#job;
		const { threshold } = this;
		if (!fresh) {
			this.#worker.postMessage({
				id,
				threshold,
			} satisfies DiffRequest);
			return;
		}
		void Promise.all([
			createImageBitmap(a.bitmap),
			createImageBitmap(b.bitmap),
		]).then(([copyA, copyB]) =>
			this.#worker.postMessage(
				{
					id,
					a: copyA,
					b: copyB,
					frame,
					threshold,
				} satisfies DiffRequest,
				[copyA, copyB],
			),
		);
	}

	#replied({ id, stats, heatmap }: DiffReply) {
		this.#inFlight = false;
		const queued = this.#queued;
		this.#queued = undefined;
		if (queued !== undefined) return this.#post(queued);
		this.busy = false;
		if (id !== this.#job || isDestroying(this)) return;
		this.stats = stats;
		this.heatmap = heatmap;
	}

	#png(): Promise<Blob | null> {
		const { heatmap } = this;
		if (!heatmap) return Promise.resolve(null);
		const canvas = document.createElement('canvas');
		canvas.width = heatmap.width;
		canvas.height = heatmap.height;
		canvas.getContext('2d')?.putImageData(heatmap, 0, 0);
		return new Promise((resolve) =>
			canvas.toBlob(resolve, 'image/png'),
		);
	}

	copy = async () => {
		const blob = await this.#png();
		if (!blob) return;
		try {
			await navigator.clipboard.write([
				new ClipboardItem({ 'image/png': blob }),
			]);
		} catch {
			return;
		}
		this.toast.show();
	};

	download = async () => {
		const blob = await this.#png();
		if (blob)
			downloadBlob(
				blob,
				outputFileName(
					this.a?.stem ?? 'image',
					'diff',
					'png',
				),
			);
	};

	<template>
		<CanonSplit
			class="image-diff"
			@halves={{true}}
			@collapsesTo={{200}}
			{{filePaste this.pasted accept=ACCEPT}}
			{{on "dragover" this.drop.enter}}
			{{on "dragleave" this.drop.leave}}
			{{on "drop" this.drop.drop}}
		>
			<:sidebar>
				<CanonCanvas
					@aspect={{this.aspect}}
					@background="var(--canon-muted)"
					@pattern={{true}}
				>
					<Picture
						@a={{this.a}}
						@b={{this.b}}
						@frame={{this.frame}}
						@mode={{this.mode}}
						@split={{this.split}}
						@opacity={{this.opacity}}
						@heatmap={{this.heatmap}}
						@box={{this.shownBox}}
						@busy={{this.busy}}
						@over={{this.drop.over}}
						@onFile={{this.load}}
						@onSplit={{this.setSplit}}
					/>
				</CanonCanvas>
			</:sidebar>
			<:main>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Images" />
					{{#each this.rows key="id" as |row|}}
						<CanonRow
							class="idiff-row idiff-row--{{row.id}}"
							@title={{row.title}}
							@detail={{row.detail}}
							@form="flush"
						>
							<CanonButton
								@kind="cell"
								@text="Clear"
								@icon={{Trash}}
								@disabled={{row.empty}}
								@onClick={{fn
									this.clear
									row.id
								}}
							/>
						</CanonRow>
					{{/each}}
					<CanonGrid>
						<CanonButton
							class="idiff-swap"
							@kind="cell"
							@text="Swap"
							@icon={{Swap}}
							@disabled={{this.swapDisabled}}
							@onClick={{this.swap}}
						/>
					</CanonGrid>
					{{#if this.differ}}
						<CanonStatus
							class="idiff-differ"
							@text="Sizes differ"
							@tone="warn"
							@row={{true}}
						/>
						<CanonHeading @text="Align" />
						<CanonSegmented
							class="idiff-align"
							@items={{alignLabels}}
							@selected={{this.alignIndex}}
							@onChange={{this.setAlign}}
						/>
					{{/if}}
				</CanonRows>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Mode" />
					<CanonSegmented
						class="idiff-modes"
						@columns={{2}}
						@items={{modeLabels}}
						@selected={{this.modeIndex}}
						@onChange={{this.setMode}}
					/>
					{{#if this.onion}}
						<CanonRow
							@title="Opacity"
							@form="stacked"
							as |titleId|
						>
							<CanonSlider
								class="idiff-opacity"
								@value={{this.opacity}}
								@step={{0.01}}
								@readout={{opacityReadout}}
								@labelledBy={{titleId}}
								@onChange={{this.setOpacity}}
							/>
						</CanonRow>
					{{/if}}
				</CanonRows>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Difference" />
					<CanonRow
						@title="Threshold"
						@form="stacked"
						as |titleId|
					>
						<CanonSlider
							class="idiff-threshold"
							@value={{this.threshold}}
							@min={{0}}
							@max={{254}}
							@step={{1}}
							@readout={{deltaReadout}}
							@labelledBy={{titleId}}
							@onChange={{this.setThreshold}}
						/>
					</CanonRow>
					<CanonTiles
						class="idiff-stats"
						@items={{this.tiles}}
					/>
					<CanonGrid>
						<CanonButton
							class="idiff-copy"
							@text="Copy"
							@icon={{Copy}}
							@disabled={{this.exportDisabled}}
							@onClick={{this.copy}}
						/>
						<CanonButton
							class="idiff-download"
							@kind="primary"
							@text={{this.downloadText}}
							@icon={{Save}}
							@iconStyle="oversized"
							@disabled={{this.exportDisabled}}
							@onClick={{this.download}}
						/>
					</CanonGrid>
				</CanonRows>
			</:main>
		</CanonSplit>
	</template>
}
