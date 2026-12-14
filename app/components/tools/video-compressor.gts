import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import CanonButton from 'delphicanon/components/canon-button';
import CanonCanvas from 'delphicanon/components/canon-canvas';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonDecimalField from 'delphicanon/components/canon-decimal-field';
import CanonReadoutBand from 'delphicanon/components/canon-readout-band';
import CanonRow from 'delphicanon/components/canon-row';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSplit from 'delphicanon/components/canon-split';
import CanonStatus from 'delphicanon/components/canon-status';
import CanonTiles from 'delphicanon/components/canon-tiles';
import { IconSvg } from 'delphitools-v2/components/icon';
import filePaste from 'delphitools-v2/modifiers/file-paste';
import { downloadBlob } from 'delphitools-v2/lib/download';
import { outputFileName } from 'delphitools-v2/lib/output-prefs';
import { VideoIntake } from 'delphitools-v2/lib/video';
import { VIDEO_ACCEPT, acceptAttr } from 'delphitools-v2/lib/tools';
import { type VideoProbe } from 'delphitools-v2/lib/media-probe';
import { formatTimestamp } from 'delphitools-v2/lib/subtitles';
import Drop from 'delphitools-v2/components/tools/media/drop';
import Job from 'delphitools-v2/components/tools/media/job';
import Playback from 'delphitools-v2/components/tools/media/playback';
import Slot from 'delphitools-v2/components/tools/media/slot';
import Strips, {
	bandHeight,
} from 'delphitools-v2/components/tools/media/strips';
import Transport from 'delphitools-v2/components/tools/media/transport';
import {
	release,
	thumbnails,
} from 'delphitools-v2/components/tools/media/frames';
import {
	MB,
	MIN_VIDEO_BITRATE,
	autoSize,
	capSize,
	formatMB,
	planBitrate,
	retryBitrate,
	sourceVideoBitrate,
	type Source,
} from 'delphitools-v2/components/tools/video-compressor/plan';
import {
	CODECS,
	compressVideo,
	encodable,
	sourceRates,
	type Codec,
	type QualityLevel,
} from 'delphitools-v2/components/tools/video-compressor/encode';
import './media/media.css';
import './video-compressor/video-compressor.css';

const ACCEPT = acceptAttr(VIDEO_ACCEPT);
const DROP_PROMPT = 'Drop a video here';
const READ_ERROR = "Couldn't read that file's container";
const ENCODE_ERROR = "Couldn't re-encode. Try H264 or a lower resolution.";
const UNREACHABLE =
	"That's not a lot of space. Raise it or maybe remove the audio track?";
const NO_ENCODER =
	'This feature requires a recent browser. Maybe try Chrome? Sorry';
const OVER_TARGET =
	'Encoded over the file limit. Maybe retry at a lower bit rate?';
const STILL_OVER = 'Sorry chief, still over. Maybe a lower resolution?';

const TARGETS = [
	// https://support.discord.com/hc/en-us/articles/25444343291031-File-Attachments-FAQ
	{ name: 'Discord', mb: 20 },
	// https://support.discord.com/hc/en-us/articles/25444343291031-File-Attachments-FAQ
	{ name: 'Nitro Basic', mb: 50 },
	// https://support.discord.com/hc/en-us/articles/115000435108-What-are-Nitro-Nitro-Basic
	{ name: 'Nitro', mb: 1000 },
	// below Outlook.com's 20 MB and Gmail's 25 MB attachment limits (support.google.com/mail/answer/6584)
	{ name: 'Email', mb: 15 },
	// https://faq.whatsapp.com/453914586839706 (slower connections; 100 MB on faster ones)
	{ name: 'WhatsApp', mb: 64 },
	// https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/attaching-files (videos, free plan)
	{ name: 'GitHub', mb: 10 },
	// https://slack.com/help/articles/201330736-Add-files-to-Slack
	{ name: 'Slack', mb: 1000 },
	// https://telegram.org/faq (4 GB with Premium)
	{ name: 'Telegram', mb: 2000 },
	// https://help.x.com/en/using-x/x-videos (without Premium)
	{ name: 'X', mb: 512 },
];
const sizeLabel = (mb: number) => (mb >= 1000 ? `${mb / 1000} GB` : `${mb} MB`);
const targetLabels = [
	...TARGETS.map((t) => `${t.name} ${sizeLabel(t.mb)}`),
	'Custom',
];
// a cell: the platform, then its limit
const targetCells = TARGETS.map((t) => <template>
	<span class="vc-target">{{t.name}}<span
			class="vc-target-size"
		>{{sizeLabel t.mb}}</span></span>
</template>);
const MODES = ['Size', 'Quality'];
const PLANS = ['Auto', 'Manual'];
const QUALITIES: QualityLevel[] = ['low', 'medium', 'high'];
const qualityLabels = ['Low', 'Medium', 'High'];
const CAPS = [null, 1080, 720, 480];
const capLabels = ['Original', '1080p', '720p', '480p'];
const codecLabels = CODECS.map((c) => c.label);
const AUDIO_MODES = ['Keep', 'Drop'];
const AUDIO_RATES = [64_000, 96_000, 128_000, 160_000];
const audioLabels = AUDIO_RATES.map((r) => `${r / 1000} kbps`);
const kbps = (bits: number) => `${Math.round(bits / 1000)} kbps`;
const tallest = 1.25;
const tallestPreview = 340;

const Trash = <template><IconSvg @name="trash-2" /></template>;
const Shrink = <template><IconSvg @name="shrink" /></template>;
const Retry = <template><IconSvg @name="rotate-ccw" /></template>;

const KEPT_ORIGINAL =
	'This is awkward, um, this file actually came out larger. Keep your original instead.';

interface Outcome {
	/** What Download saves: the encode, or the source file when the encode came out larger. */
	blob: Blob;
	url: string;
	/** Bits per second the run asked for; null when no bitrate was set (quality mode, Auto). */
	bitrate: number | null;
	target: number | null;
	encoded: number;
	kept: boolean;
}

/** One encode: bits per second, or null for a quality level, at this size. */
interface Pass {
	bitrate: number | null;
	width: number;
	height: number;
}

export default class VideoCompressor extends Component {
	intake = new VideoIntake({
		onLoad: (file) => this.#load(file),
		probe: true,
		onProbe: (probe) => void this.#support(probe),
		canLoad: () => !this.busy,
	});
	drop = new Drop(ACCEPT, (file) => this.intake.load(file));
	playback = new Playback();

	@tracked mode = 0;
	@tracked preset = 0;
	@tracked custom = 20;
	@tracked auto = true;
	@tracked manualKbps: number | null = null;
	@tracked attempt = 0;
	/** Auto found no size that fits the target. */
	@tracked exhausted = false;
	@tracked quality = 1;
	@tracked cap = 0;
	@tracked codec: Codec = 'avc';
	@tracked keepAudio = true;
	@tracked audioRate = 2;
	@tracked codecs: Set<Codec> | null = null;
	@tracked aac = true;
	@tracked busy = false;
	@tracked progress = 0;
	@tracked failed = false;
	@tracked unreadable = false;
	@tracked retried = false;
	@tracked outcome: Outcome | null = null;
	@tracked frames: string[] = [];
	@tracked aspect = 16 / 9;
	@tracked rates: { video: number | null; audio: number } | null = null;

	#token = 0;
	#job = 0;
	#abort: AbortController | null = null;

	willDestroy() {
		super.willDestroy();
		this.#job++;
		this.#token++;
		this.#abort?.abort();
		this.intake.release();
		this.#releaseResult();
		release(this.frames);
	}

	get loaded() {
		return this.intake.url !== null;
	}

	get probe() {
		return this.intake.probe;
	}

	get hasAudio() {
		return (this.probe?.audioTracks ?? 0) > 0;
	}

	get audioKept() {
		return this.keepAudio && this.aac;
	}

	get audioBitrate() {
		return this.audioModeIndex === 0
			? AUDIO_RATES[this.audioRate]!
			: 0;
	}

	get sizeMode() {
		return this.mode === 0;
	}

	get customSize() {
		return this.preset === TARGETS.length;
	}

	get autoMode() {
		return this.sizeMode && this.auto;
	}

	get targetBytes() {
		if (!this.sizeMode) return null;
		return (TARGETS[this.preset]?.mb ?? this.custom) * MB;
	}

	get source() {
		const p = this.probe;
		return p
			? { width: p.width, height: p.height, fps: p.fps ?? 30 }
			: null;
	}

	get size() {
		const source = this.source;
		if (!source) return null;
		const planned = this.planned;
		return this.autoMode && planned
			? autoSize(source, planned.bitrate, this.codec)
			: capSize(
					source.width,
					source.height,
					this.autoMode ? null : CAPS[this.cap]!,
				);
	}

	get sourceBitrate() {
		const file = this.intake.file;
		if (!file) return Infinity;
		return (
			this.rates?.video ??
			sourceVideoBitrate(
				file.size,
				this.intake.duration,
				this.rates?.audio ?? 0,
			)
		);
	}

	get planned() {
		const target = this.targetBytes;
		if (target === null || !this.intake.duration) return null;
		return planBitrate(
			target,
			this.intake.duration,
			this.audioBitrate,
			this.sourceBitrate,
		);
	}

	get manual() {
		return this.sizeMode && !this.auto && this.manualKbps !== null;
	}

	get bitrate() {
		return this.manual
			? this.manualKbps! * 1000
			: (this.planned?.bitrate ?? null);
	}

	get manualValue() {
		return (
			this.manualKbps ??
			Math.max(
				0,
				Math.round((this.planned?.bitrate ?? 0) / 1000),
			)
		);
	}

	get bitrateOff() {
		return this.busy || !this.planned;
	}

	get attemptText() {
		return `Attempt ${this.attempt}`;
	}

	get retrying() {
		return this.attempt > 1;
	}

	get unreachable() {
		const p = this.planned;
		return (
			this.exhausted ||
			(!!p && !p.capped && p.bitrate < MIN_VIDEO_BITRATE)
		);
	}

	get noEncoder() {
		return this.codecs !== null && this.codecs.size === 0;
	}

	get ready() {
		return (
			!this.busy &&
			!!this.size &&
			!!this.intake.duration &&
			!!this.codecs?.has(this.codec) &&
			!this.unreachable
		);
	}

	get codecIndex() {
		return CODECS.findIndex((c) => c.id === this.codec);
	}

	get codecOff() {
		const found = this.codecs;
		if (!found) return [];
		return CODECS.flatMap((c, i) => (found.has(c.id) ? [] : [i]));
	}

	get capOff() {
		const p = this.probe;
		if (!p) return [];
		const short = Math.min(p.width, p.height);
		return CAPS.flatMap((c, i) => (c && c >= short ? [i] : []));
	}

	get silent() {
		return !!this.probe && !this.hasAudio;
	}

	get audioModeOff() {
		return this.aac && (this.hasAudio || !this.probe) ? [] : [0];
	}

	get audioRateOff() {
		return this.busy || this.silent || this.audioModeIndex === 1;
	}

	get audioModeIndex() {
		return this.audioKept && (this.hasAudio || !this.probe) ? 0 : 1;
	}

	get warning() {
		if (this.intake.error) return this.intake.error;
		if (this.unreadable) return READ_ERROR;
		if (this.noEncoder) return NO_ENCODER;
		return '';
	}

	get meta() {
		const p = this.probe;
		const file = this.intake.file;
		if (!p || !file) return '';
		const parts = [`${p.width} × ${p.height}`];
		if (p.codec) parts.push(p.codec);
		if (this.intake.duration)
			parts.push(
				formatTimestamp(
					this.intake.duration * 1000,
					'.',
				),
			);
		parts.push(formatMB(file.size));
		return parts.join(' · ');
	}

	get plan() {
		const size = this.size;
		return [
			{
				label: 'Size',
				value: size
					? `${size.width} × ${size.height}`
					: '—',
			},
			{
				label:
					this.planned?.capped && !this.manual
						? 'Video (capped)'
						: 'Video',
				value:
					this.bitrate === null
						? this.sizeMode
							? '—'
							: qualityLabels[
									this
										.quality
								]!
						: kbps(
								Math.max(
									0,
									this
										.bitrate,
								),
							),
			},
			{
				label: 'Audio',
				value: this.audioBitrate
					? kbps(this.audioBitrate)
					: 'None',
			},
		];
	}

	get fileName() {
		return this.outcome?.kept
			? this.intake.fileName
			: outputFileName(
					this.intake.baseName || 'video',
					'compressed',
					'mp4',
				);
	}

	get resultRow() {
		const o = this.outcome;
		if (!o) return null;
		const ext = this.fileName.split('.').pop()?.toLowerCase();
		return {
			name: this.fileName,
			detail: `${ext} · ${formatMB(o.blob.size)}`,
		};
	}

	get comparison() {
		const o = this.outcome;
		const before = this.intake.file?.size;
		if (!o || !before) return [];
		return [
			{ label: 'Original', value: formatMB(before) },
			{ label: 'Compressed', value: formatMB(o.encoded) },
			{
				label: 'Saved',
				value: `${Math.round((1 - o.blob.size / before) * 100)}%`,
			},
		];
	}

	get over() {
		const o = this.outcome;
		return !!o && o.target !== null && o.blob.size > o.target;
	}

	get met() {
		const o = this.outcome;
		return !!o && o.target !== null && o.blob.size <= o.target;
	}

	get playUrl() {
		return this.outcome?.url || this.intake.url || undefined;
	}

	get previewAspect() {
		return Math.max(this.aspect, 1 / tallest);
	}

	#load(file: File) {
		this.#reset();
		const token = this.#token;
		const live = () => token === this.#token;
		void thumbnails(file, live).then((urls) => {
			if (!live()) return release(urls);
			this.frames = urls;
		});
	}

	async #support(probe: VideoProbe | null) {
		if (!probe) {
			this.unreadable = true;
			return;
		}
		const token = this.#token;
		const file = this.intake.file!;
		void sourceRates(file)
			.then((rates) => {
				if (token === this.#token) this.rates = rates;
			})
			// the file-rate fallback covers a failed scan
			.catch(() => undefined);
		await this.#encoders();
	}

	async #encoders() {
		const size = this.size;
		if (!size) return;
		const token = this.#token;
		const found = await encodable(size.width, size.height);
		if (token !== this.#token) return;
		this.codecs = found.codecs;
		this.aac = found.aac;
		if (!found.codecs.has(this.codec))
			this.codec =
				CODECS.find((c) => found.codecs.has(c.id))
					?.id ?? 'avc';
	}

	metadata = (event: Event) => {
		if (!this.outcome) this.intake.ready(event);
		const video = event.target as HTMLVideoElement;
		if (video.videoWidth && video.videoHeight)
			this.aspect = video.videoWidth / video.videoHeight;
	};

	#changed() {
		this.failed = false;
		this.retried = false;
		this.exhausted = false;
		this.#releaseResult();
		void this.#encoders();
	}

	pickMode = (index: number) => {
		this.mode = index;
		this.#changed();
	};

	pickPreset = (index: number) => {
		this.preset = index;
		this.manualKbps = null;
		this.#changed();
	};

	setCustom = (value: number) => {
		this.custom = value;
		this.manualKbps = null;
		this.#changed();
	};

	pickPlan = (index: number) => {
		this.auto = index === 0;
		this.#changed();
	};

	setBitrate = (kbps: number) => {
		this.manualKbps = kbps;
		this.#changed();
	};

	pickQuality = (index: number) => {
		this.quality = index;
		this.#changed();
	};

	pickCap = (index: number) => {
		this.cap = index;
		this.#changed();
	};

	pickCodec = (index: number) => {
		this.codec = CODECS[index]!.id;
		this.#changed();
	};

	pickAudioMode = (index: number) => {
		this.keepAudio = index === 0;
		this.#changed();
	};

	pickAudioRate = (index: number) => {
		this.audioRate = index;
		this.#changed();
	};

	compress = () => {
		const size = this.size;
		if (size)
			void this.#compress(
				{ bitrate: this.bitrate, ...size },
				false,
			);
	};

	retry = () => {
		const o = this.outcome;
		const size = this.size;
		if (!o?.bitrate || !o.target || !size) return;
		void this.#compress(
			{
				bitrate: retryBitrate(
					o.bitrate,
					o.target,
					o.encoded,
				),
				...size,
			},
			true,
		);
	};

	async #compress(first: Pass, retrying: boolean) {
		const file = this.intake.file;
		const source = this.source;
		if (!file || !source || !this.ready) return;
		const job = ++this.#job;
		const target = this.targetBytes;
		const auto = this.autoMode && target !== null;
		const codec = this.codec;
		const audio = this.audioKept
			? AUDIO_RATES[this.audioRate]!
			: null;
		this.busy = true;
		this.progress = 0;
		this.attempt = 1;
		this.failed = false;
		this.#releaseResult();
		this.playback.pause();
		const abort = new AbortController();
		this.#abort = abort;
		const onProgress = (fraction: number) => {
			if (job === this.#job) this.progress = fraction;
		};
		try {
			const blob = auto
				? // a file larger than the source is never kept: aim no higher
					await this.#fit(
						file,
						source,
						first,
						Math.min(target, file.size),
						{
							codec,
							audio,
							signal: abort.signal,
							onProgress,
						},
					)
				: await compressVideo(file, {
						codec,
						width: first.width,
						height: first.height,
						video:
							first.bitrate ??
							QUALITIES[
								this.quality
							]!,
						audio,
						signal: abort.signal,
						onProgress,
					});
			if (job !== this.#job) return;
			if (!blob) {
				this.exhausted = true;
				return;
			}
			this.retried = retrying || auto;
			const kept = blob.size > file.size;
			this.outcome = {
				blob: kept ? file : blob,
				url: kept ? '' : URL.createObjectURL(blob),
				bitrate: auto ? null : first.bitrate,
				target,
				encoded: blob.size,
				kept,
			};
		} catch (error) {
			if (job !== this.#job) return;
			if ((error as Error).name === 'AbortError') return;
			console.error('Compress failed:', error);
			this.failed = true;
		} finally {
			if (this.#abort === abort) this.#abort = null;
			if (job === this.#job) this.busy = false;
		}
	}

	/** Auto: the app's fit-to-size encoder at the planned size, a rung smaller each time nothing fits; null when not even the smallest does. */
	async #fit(
		file: File,
		source: Source,
		first: Pass,
		bytes: number,
		run: {
			codec: Codec;
			audio: number | null;
			signal: AbortSignal;
			onProgress: (fraction: number) => void;
		},
	): Promise<Blob | null> {
		const { convertVideo, TOO_SMALL } =
			await import('delphitools-v2/lib/schemata/video');
		let short = Math.min(first.width, first.height);
		for (;;) {
			try {
				return await convertVideo(
					file,
					'mp4',
					[run.codec],
					// quality is unused with bytes
					{
						quality: 0,
						bytes,
						shortSide: short,
						audio: run.audio,
					},
					run.onProgress,
					run.signal,
				);
			} catch (error) {
				if ((error as Error).message !== TOO_SMALL)
					throw error;
			}
			const next = autoSize(
				source,
				first.bitrate ?? 0,
				run.codec,
				short,
			);
			const smaller = Math.min(next.width, next.height);
			if (smaller >= short) return null;
			short = smaller;
			this.attempt++;
			this.progress = 0;
		}
	}

	cancel = () => {
		this.#job++;
		this.#abort?.abort();
		this.#abort = null;
		this.busy = false;
		this.progress = 0;
	};

	save = () => {
		if (this.outcome)
			downloadBlob(this.outcome.blob, this.fileName);
	};

	#releaseResult() {
		const url = this.outcome?.url;
		this.outcome = null;
		if (url) setTimeout(() => URL.revokeObjectURL(url));
	}

	#reset() {
		this.#token++;
		this.#job++;
		this.#abort?.abort();
		this.#abort = null;
		this.#releaseResult();
		release(this.frames);
		this.frames = [];
		this.codecs = null;
		this.rates = null;
		this.manualKbps = null;
		this.busy = false;
		this.progress = 0;
		this.failed = false;
		this.retried = false;
		this.exhausted = false;
		this.unreadable = false;
	}

	clear = () => {
		this.playback.unload();
		this.#reset();
		this.aspect = 16 / 9;
		this.intake.clear();
	};

	<template>
		<CanonSplit
			class="video-compressor"
			@bannerSticks={{true}}
			@mainLeadsStacked={{true}}
			{{filePaste this.intake.load accept=ACCEPT}}
			{{on "dragover" this.drop.enter}}
			{{on "dragleave" this.drop.leave}}
			{{on "drop" this.drop.drop}}
		>
			<:banner>
				<CanonCanvas @height={{bandHeight}}>
					<CanonReadoutBand
						@transport={{this.playback.transport}}
						@idle={{if
							this.intake.duration
							this.intake.duration
							null
						}}
						@readout="below"
					>
						<Strips
							@thumbnails={{this.frames}}
							@aspect={{this.aspect}}
							@duration={{this.intake.duration}}
							@playhead={{this.playback.playhead}}
							@onScrub={{this.playback.scrub}}
							@blank={{if
								this.loaded
								false
								true
							}}
						/>
					</CanonReadoutBand>
				</CanonCanvas>
			</:banner>
			<:sidebar>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Target" />
					<CanonSegmented
						class="vc-mode"
						@items={{MODES}}
						@selected={{this.mode}}
						@disabled={{this.busy}}
						@onChange={{this.pickMode}}
					/>
					{{#if this.sizeMode}}
						<CanonSegmented
							class="vc-presets"
							@items={{targetLabels}}
							@icons={{targetCells}}
							@selected={{this.preset}}
							@columns={{2}}
							@disabled={{this.busy}}
							@onChange={{this.pickPreset}}
						/>
						{{#if this.customSize}}
							<CanonRow
								class="vc-custom"
								@title="Custom"
								@form="flush"
								as |titleId|
							>
								<CanonDecimalField
									@value={{this.custom}}
									@min={{0.1}}
									@max={{4000}}
									@step={{1}}
									@decimals={{1}}
									@unit="MB"
									@labelledBy={{titleId}}
									@disabled={{this.busy}}
									@onChange={{this.setCustom}}
								/>
							</CanonRow>
						{{/if}}
						<CanonSegmented
							class="vc-plans"
							@items={{PLANS}}
							@selected={{if
								this.auto
								0
								1
							}}
							@disabled={{this.busy}}
							@onChange={{this.pickPlan}}
						/>
						{{#unless this.auto}}
							<CanonRow
								class="vc-bitrate"
								@title="Video bitrate"
								@form="flush"
								as |titleId|
							>
								<CanonDecimalField
									@value={{this.manualValue}}
									@min={{64}}
									@max={{200000}}
									@step={{100}}
									@decimals={{0}}
									@unit="kbps"
									@labelledBy={{titleId}}
									@disabled={{this.bitrateOff}}
									@onChange={{this.setBitrate}}
								/>
							</CanonRow>
						{{/unless}}
					{{else}}
						<CanonSegmented
							class="vc-quality"
							@items={{qualityLabels}}
							@selected={{this.quality}}
							@disabled={{this.busy}}
							@onChange={{this.pickQuality}}
						/>
					{{/if}}
					<CanonTiles
						class="vc-plan"
						@items={{this.plan}}
					/>
					{{#if this.unreachable}}
						<CanonStatus
							class="vc-unreachable"
							@text={{UNREACHABLE}}
							@tone="warn"
							@row={{true}}
						/>
					{{/if}}
				</CanonRows>
				<CanonRows @framed={{true}}>
					{{#unless this.autoMode}}
						<CanonHeading
							@text="Resolution"
						/>
						<CanonSegmented
							class="vc-caps"
							@items={{capLabels}}
							@selected={{this.cap}}
							@disabledIndices={{this.capOff}}
							@disabled={{this.busy}}
							@onChange={{this.pickCap}}
						/>
					{{/unless}}
					<CanonHeading @text="Codec" />
					<CanonSegmented
						class="vc-codecs"
						@items={{codecLabels}}
						@selected={{this.codecIndex}}
						@disabledIndices={{this.codecOff}}
						@disabled={{this.busy}}
						@onChange={{this.pickCodec}}
					/>
					<CanonHeading @text="Audio" />
					<div
						class="vc-audio-box
							{{if
								this.silent
								'vc-audio-box--silent'
							}}"
					>
						<CanonSegmented
							class="vc-audio"
							@items={{AUDIO_MODES}}
							@selected={{this.audioModeIndex}}
							@disabledIndices={{this.audioModeOff}}
							@disabled={{if
								this.busy
								true
								this.silent
							}}
							@onChange={{this.pickAudioMode}}
						/>
						<CanonSegmented
							class="vc-audio-rate"
							@items={{audioLabels}}
							@selected={{this.audioRate}}
							@columns={{4}}
							@disabled={{this.audioRateOff}}
							@onChange={{this.pickAudioRate}}
						/>
						{{#if this.silent}}
							<span
								class="vc-no-audio"
							>No audio detected</span>
						{{/if}}
					</div>
				</CanonRows>
				<CanonRows @framed={{true}}>
					<Job
						@title="Compress"
						@icon={{Shrink}}
						@failure={{ENCODE_ERROR}}
						@disabled={{if
							this.ready
							false
							true
						}}
						@busy={{this.busy}}
						@progress={{this.progress}}
						@failed={{this.failed}}
						@result={{this.resultRow}}
						@onRun={{this.compress}}
						@onCancel={{this.cancel}}
						@onSave={{this.save}}
					/>
					{{#if this.busy}}
						{{#if this.retrying}}
							<CanonStatus
								class="vc-attempt"
								@text={{this.attemptText}}
								@tone="muted"
								@row={{true}}
							/>
						{{/if}}
					{{/if}}
					{{#if this.outcome}}
						<CanonTiles
							class="vc-compare"
							@items={{this.comparison}}
						/>
						{{#if this.outcome.kept}}
							<CanonStatus
								class="vc-kept"
								@text={{KEPT_ORIGINAL}}
								@tone="muted"
								@row={{true}}
							/>
						{{/if}}
						{{#if this.met}}
							<CanonStatus
								class="vc-met"
								@text="Under target"
								@tone="ok"
								@row={{true}}
							/>
						{{else if this.over}}
							{{#if this.retried}}
								<CanonStatus
									class="vc-over"
									@text={{STILL_OVER}}
									@tone="warn"
									@row={{true}}
								/>
							{{else}}
								<CanonStatus
									class="vc-over"
									@text={{OVER_TARGET}}
									@tone="warn"
									@row={{true}}
								/>
								<CanonButton
									class="vc-retry"
									@text="Retry"
									@icon={{Retry}}
									@onClick={{this.retry}}
								/>
							{{/if}}
						{{/if}}
					{{/if}}
				</CanonRows>
			</:sidebar>
			<:main>
				{{#if this.loaded}}
					<CanonRows @framed={{true}}>
						<CanonHeading @text="Source" />
						<CanonRow
							class="vc-source"
							@title={{this.intake.fileName}}
							@detail={{if
								this.warning
								this.warning
								this.meta
							}}
							@form="flush"
						>
							<CanonButton
								@kind="cell"
								@text="Clear"
								@icon={{Trash}}
								@disabled={{this.busy}}
								@onClick={{this.clear}}
							/>
						</CanonRow>
					</CanonRows>
				{{else if this.warning}}
					<CanonRows @framed={{true}}>
						<CanonStatus
							@text={{this.warning}}
							@tone="warn"
							@row={{true}}
						/>
					</CanonRows>
				{{/if}}
				<CanonCanvas
					class="vc-preview"
					@aspect={{this.previewAspect}}
					@maxHeight={{tallestPreview}}
					@boxing="unlessWide"
					@background={{if
						this.loaded
						"#000"
						"var(--canon-muted)"
					}}
				>
					{{#if this.loaded}}
						{{! template-lint-disable require-media-caption }}
						<video
							class="vc-video"
							src={{this.playUrl}}
							playsinline
							preload="metadata"
							aria-label="Preview"
							{{this.intake.register}}
							{{this.playback.register}}
							{{on
								"loadedmetadata"
								this.metadata
							}}
							{{on
								"error"
								this.intake.failed
							}}
						></video>
					{{else}}
						<Slot
							class="vc-slot"
							@prompt={{DROP_PROMPT}}
							@icon="shrink"
							@dashed={{true}}
							@fills={{true}}
							@accept={{ACCEPT}}
							@over={{this.drop.over}}
							@onFile={{this.intake.load}}
						/>
					{{/if}}
				</CanonCanvas>
			</:main>
			<:footer>
				<Transport
					@playback={{this.playback}}
					@ready={{if
						this.intake.duration
						true
						false
					}}
				/>
			</:footer>
		</CanonSplit>
	</template>
}
