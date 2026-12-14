import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import type Owner from '@ember/owner';
import { service } from '@ember/service';
import type RouterService from '@ember/routing/router-service';
import { modifier } from 'ember-modifier';
import CanonButton from 'delphicanon/components/canon-button';
import CanonSheet from 'delphicanon/components/canon-sheet';
import { IconSvg } from 'delphitools-v2/components/icon';
import { parseImport } from 'delphitools-v2/lib/settings/storage';
import { decodeSettingsQR } from 'delphitools-v2/lib/settings-qr';
import {
	decodeSettingsFromImage,
	loadDecoder,
	nativeQR,
	progressShare,
	scanSettingsFromVideo,
	startCamera,
	stopCamera,
	zxingReady,
	type Detect,
} from 'delphitools-v2/lib/settings-qr-scan';
import type PanesService from 'delphitools-v2/services/panes';
import type SettingsService from 'delphitools-v2/services/settings';
import './settings-scanner.css';

export type ScanState = 'starting' | 'loading' | 'scanning' | 'found' | 'error';

export interface SettingsScannerSignature {
	Args: {
		/** tests: a fake decoder in place of BarcodeDetector or zxing */
		detect?: Detect;
		/** tests: a fake camera in place of getUserMedia */
		camera?: () => Promise<MediaStream>;
	};
}

const AREAS: Record<string, string> = {
	appearance: 'Appearance',
	drawer: 'Drawer & home',
	home: 'Drawer & home',
	ui: 'Drawer & home',
	colour: 'Colour',
	output: 'Output',
	tools: 'Tools',
	privacy: 'Privacy & data',
	a11y: 'Accessibility',
	system: 'System',
};

/** valid values in an export, counted per settings section in AREAS order */
export function countByArea(json: string): {
	total: number;
	areas: { name: string; count: number }[];
} {
	const counts = new Map<string, number>();
	const ids = Object.keys(parseImport(json).values);
	for (const id of ids) {
		const name = AREAS[id.split('.')[0]!];
		if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
	}
	const order = [...new Set(Object.values(AREAS))];
	return {
		total: ids.length,
		areas: order
			.filter((name) => counts.has(name))
			.map((name) => ({ name, count: counts.get(name)! })),
	};
}

const COPY = {
	// ∑CG: no-camera reason when the person refused camera permission
	//   spec: ≤ 70 chars, one sentence, says camera access was refused and how to allow it in the browser, plain tone
	//   sample: "Camera access was refused. Allow it in the browser to scan."
	denied: '∑CG',
	// ∑CG: no-camera reason when the device has no usable camera or the camera failed to start
	//   spec: ≤ 70 chars, one sentence, says no camera could be opened and points at the image and paste buttons below
	//   sample: "No camera could be opened. Use an image or paste instead."
	noCamera: '∑CG',
	// ∑CG: hint under the decoder download bar, shown only on the first scan in a browser without a built-in QR reader
	//   spec: ≤ 90 chars, says why there is a wait and that it happens once, plain, no exclamation
	//   sample: "This browser has no QR reader, so one downloads once. Later scans start at once."
	loadingHint: '∑CG',
	// ∑CG: note above Cancel / Import in the scanner's Found state
	//   spec: ≤ 70 chars, warns that importing replaces every setting in this browser, calm tone
	//   sample: "Importing replaces the settings in this browser."
	foundNote: '∑CG',
	// ∑CG: hint beside the image and paste buttons while the camera looks for a settings QR
	//   spec: ≤ 50 chars, one line on a phone, tells the person to point the camera at the settings QR from another device
	//   sample: "Point at the settings QR on your other device"
	liveHint: '∑CG',
	// ∑CG: shown when a picked image or pasted content holds no settings QR
	//   spec: ≤ 60 chars, one sentence, says no settings QR was found in it, plain
	//   sample: "No settings QR in that image or paste."
	unreadable: '∑CG',
};

const isNumber = (v: unknown): v is number => typeof v === 'number';

const kb = (bytes: number) => Math.round(bytes / 1000);

const CloseIcon = <template><IconSvg @name="x" /></template>;
const ImageIcon = <template><IconSvg @name="image" /></template>;
const PasteIcon = <template><IconSvg @name="clipboard-paste" /></template>;

export default class SettingsScanner extends Component<SettingsScannerSignature> {
	@service declare panes: PanesService;
	@service declare settings: SettingsService;
	@service declare router: RouterService;

	@tracked state: ScanState = 'starting';
	@tracked loaded = 0;
	@tracked total = 0;
	@tracked denied = false;
	@tracked unreadable = false;
	@tracked found?: string;

	video?: HTMLVideoElement;
	stream?: MediaStream;
	abort?: AbortController;
	#closing = false;

	constructor(owner: Owner, args: SettingsScannerSignature['Args']) {
		super(owner, args);
		this.router.on('routeWillChange', this.leave);
		document.addEventListener('visibilitychange', this.visibility);
	}

	willDestroy() {
		super.willDestroy();
		this.router.off('routeWillChange', this.leave);
		document.removeEventListener(
			'visibilitychange',
			this.visibility,
		);
		this.release();
	}

	get decoder(): Promise<Detect> {
		return this.args.detect
			? Promise.resolve(this.args.detect)
			: loadDecoder(this.progress);
	}

	get isLoading() {
		return this.state === 'loading';
	}
	get isFound() {
		return this.state === 'found';
	}
	get isError() {
		return this.state === 'error';
	}
	get isLive() {
		return this.state === 'scanning' || this.state === 'found';
	}

	get percent(): number | null {
		return progressShare(this.loaded, this.total);
	}

	get loadedText(): string {
		return this.percent === null
			? `${kb(this.loaded)} KB`
			: `${kb(this.loaded)} / ${kb(this.total)} KB`;
	}

	get counts() {
		return this.found ? countByArea(this.found) : undefined;
	}

	progress = (loaded: number, total: number) => {
		if (this.isDestroying) return;
		this.loaded = loaded;
		this.total = total;
	};

	attach = modifier((video: HTMLVideoElement) => {
		this.video = video;
		// after render: state is read here and written by start
		queueMicrotask(() => {
			// a code found from an image in the no-camera state needs no camera
			if (this.video === video && this.state !== 'found')
				void this.start();
		});
		return () => {
			this.release();
			this.video = undefined;
		};
	});

	async start(): Promise<void> {
		this.release();
		this.state = 'starting';
		this.unreadable = false;
		const abort = new AbortController();
		this.abort = abort;
		const decoder = this.decoder;
		// a missing decoder rejects at scan time and shows as no camera
		decoder.catch(() => undefined);
		if (!this.args.detect && !zxingReady() && !(await nativeQR()))
			if (!abort.signal.aborted) this.state = 'loading';
		let stream: MediaStream;
		try {
			stream = await (this.args.camera ?? startCamera)();
		} catch (error) {
			if (abort.signal.aborted) return;
			this.denied =
				error instanceof DOMException &&
				error.name === 'NotAllowedError';
			this.state = 'error';
			return;
		}
		if (abort.signal.aborted || !this.video) {
			stopCamera(stream);
			return;
		}
		this.stream = stream;
		// the attribute alone leaves play() refused without a gesture (Chrome 159)
		this.video.muted = true;
		this.video.srcObject = stream;
		try {
			await this.video.play();
			await decoder;
		} catch {
			if (abort.signal.aborted) return;
			this.release();
			this.denied = false;
			this.state = 'error';
			return;
		}
		if (abort.signal.aborted) return;
		this.scan(abort);
	}

	scan(abort: AbortController): void {
		this.state = 'scanning';
		this.found = undefined;
		scanSettingsFromVideo(
			this.video!,
			abort.signal,
			this.decoder,
		).then(
			(json) => {
				if (abort.signal.aborted) return;
				this.found = json;
				this.state = 'found';
			},
			() => undefined,
		);
	}

	/** stops the scan loop and the camera; safe to call twice */
	release = () => {
		this.abort?.abort();
		this.abort = undefined;
		if (this.stream) stopCamera(this.stream);
		this.stream = undefined;
		if (this.video) this.video.srcObject = null;
	};

	visibility = () => {
		if (document.hidden) this.release();
		else if (
			this.state !== 'error' &&
			this.state !== 'found' &&
			this.video &&
			!this.stream
		)
			void this.start();
	};

	leave = () => {
		this.release();
		this.panes.close('scanner');
	};

	closed = () => {
		this.release();
		this.panes.close('scanner');
	};

	cancel = () => {
		if (!this.stream) return void this.start();
		const abort = new AbortController();
		this.abort?.abort();
		this.abort = abort;
		this.scan(abort);
	};

	import = (close: () => void) => {
		if (!this.found || this.#closing) return;
		this.settings.importJSON(this.found);
		this.#closing = true;
		this.release();
		close();
	};

	shut = (close: () => void) => {
		this.release();
		close();
	};

	// the video renders again and its modifier starts the camera
	retry = () => {
		this.state = 'starting';
	};

	foundText(json: string | null): void {
		if (json === null) {
			this.unreadable = true;
			return;
		}
		this.release();
		this.found = json;
		this.unreadable = false;
		this.state = 'found';
	}

	pickImage = async (event: Event) => {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		try {
			this.foundText(
				await decodeSettingsFromImage(
					file,
					this.decoder,
				),
			);
		} catch {
			this.unreadable = true;
		}
	};

	fileInput?: HTMLInputElement;

	keepInput = modifier((input: HTMLInputElement) => {
		this.fileInput = input;
	});

	openPicker = () => this.fileInput?.click();

	paste = async () => {
		try {
			for (const item of await navigator.clipboard.read()) {
				const type = item.types.find((t) =>
					t.startsWith('image/'),
				);
				if (type)
					return this.foundText(
						await decodeSettingsFromImage(
							await item.getType(
								type,
							),
							this.decoder,
						),
					);
				if (item.types.includes('text/plain'))
					return this.foundText(
						await decodeSettingsQR(
							await (
								await item.getType(
									'text/plain',
								)
							).text(),
						),
					);
			}
			this.unreadable = true;
		} catch {
			this.unreadable = true;
		}
	};

	<template>
		<CanonSheet
			@open={{true}}
			@onClose={{this.closed}}
			class="dt-scan"
			aria-label="Scan settings"
			data-state={{this.state}}
		>
			<:default as |close|>
				<div
					class="dt-scan-grabber"
					aria-hidden="true"
				></div>
				<CanonButton
					@kind="cell"
					@icon={{CloseIcon}}
					@label="Close"
					class="dt-scan-close"
					@onClick={{fn this.shut close}}
				/>
				<input
					type="file"
					accept="image/*"
					aria-label="From image"
					hidden
					{{this.keepInput}}
					{{on "change" this.pickImage}}
				/>
				{{#if this.isError}}
					<div
						class="dt-scan-view dt-scan-view--error"
					>
						<span
							class="dt-scan-error-icon"
						><IconSvg
								@name="circle-alert"
							/></span>
						<span class="dt-scan-title">No
							camera</span>
						{{#if this.denied}}
							<span
								class="dt-scan-muted"
							>{{COPY.denied}}</span>
						{{else}}
							<span
								class="dt-scan-muted"
							>{{COPY.noCamera}}</span>
						{{/if}}
					</div>
				{{else}}
					<div class="dt-scan-view">
						<video
							class="dt-scan-video"
							muted
							playsinline
							{{this.attach}}
						></video>
						<div
							class="dt-scan-frame"
						></div>
						{{#if this.isLive}}
							{{#unless this.isFound}}
								<div
									class="dt-scan-line"
									aria-hidden="true"
								></div>
							{{/unless}}
						{{/if}}
						{{#if this.isFound}}
							<div
								class="dt-scan-hit"
							>
								<span
									class="dt-scan-hit-badge"
								><IconSvg
										@name="check"
									/></span>
							</div>
						{{/if}}
						{{#if this.isLoading}}
							<span
								class="dt-scan-chip"
							>Loading decoder</span>
						{{/if}}
					</div>
				{{/if}}
				<div class="dt-scan-panel">
					{{#if this.isLoading}}
						<div class="dt-scan-line-row">
							<span>Decoder</span>
							<span
								class="dt-scan-muted"
							>{{this.loadedText}}</span>
						</div>
						{{#if (isNumber this.percent)}}
							<progress
								class="dt-scan-progress"
								aria-label="Decoder download"
								max="100"
								value={{this.percent}}
							></progress>
						{{else}}
							<progress
								class="dt-scan-progress"
								aria-label="Decoder download"
							></progress>
						{{/if}}
						<span
							class="dt-scan-muted dt-scan-small"
						>{{COPY.loadingHint}}</span>
					{{else if this.isFound}}
						<div class="dt-scan-line-row">
							<span
								class="dt-scan-title"
							>Settings found</span>
							<span
								class="dt-scan-muted"
							>{{this.counts.total}}
								values</span>
						</div>
						<div class="dt-scan-areas">
							{{#each
								this.counts.areas
								as |area|
							}}
								<div
									class="dt-scan-area"
								>
									<span
									>{{area.name}}</span>
									<span
										class="dt-scan-muted"
									>{{area.count}}</span>
								</div>
							{{/each}}
						</div>
						<span
							class="dt-scan-muted dt-scan-small"
						>{{COPY.foundNote}}</span>
						<div class="dt-scan-actions">
							<CanonButton
								@kind="cell"
								@text="Cancel"
								@onClick={{this.cancel}}
							/>
							<CanonButton
								@kind="primary"
								@text="Import"
								class="dt-scan-import"
								@onClick={{fn
									this.import
									close
								}}
							/>
						</div>
					{{else if this.isError}}
						<div class="dt-scan-actions">
							<CanonButton
								@kind="cell"
								@icon={{ImageIcon}}
								@text="From image"
								@onClick={{this.openPicker}}
							/>
							<CanonButton
								@kind="cell"
								@icon={{PasteIcon}}
								@text="Paste"
								@onClick={{this.paste}}
							/>
							<span
								class="dt-scan-spacer"
							></span>
							<CanonButton
								@kind="primary"
								@text="Retry"
								class="dt-scan-import"
								@onClick={{this.retry}}
							/>
						</div>
					{{else}}
						<div class="dt-scan-actions">
							<span
								class="dt-scan-hint"
							>{{COPY.liveHint}}</span>
							<CanonButton
								@kind="cell"
								@icon={{ImageIcon}}
								@label="From image"
								@onClick={{this.openPicker}}
							/>
							<CanonButton
								@kind="cell"
								@icon={{PasteIcon}}
								@label="Paste"
								@onClick={{this.paste}}
							/>
						</div>
					{{/if}}
					{{#if this.unreadable}}
						<span
							class="dt-scan-muted dt-scan-small"
							role="status"
						>{{COPY.unreadable}}</span>
					{{/if}}
				</div>
			</:default>
		</CanonSheet>
	</template>
}
