import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { LinkTo } from '@ember/routing';
import type RouterService from '@ember/routing/router-service';
import { service } from '@ember/service';
import { registerDestructor } from '@ember/destroyable';
import type Owner from '@ember/owner';
import { modifier } from 'ember-modifier';
import gsap from 'gsap';
import CanonButton from 'delphicanon/components/canon-button';
import CanonDropZone from 'delphicanon/components/canon-drop-zone';
import CanonGrid from 'delphicanon/components/canon-grid';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonNumberField from 'delphicanon/components/canon-number-field';
import CanonRow from 'delphicanon/components/canon-row';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSlider from 'delphicanon/components/canon-slider';
import CanonStatus from 'delphicanon/components/canon-status';
import CanonSwitch from 'delphicanon/components/canon-switch';
import Backdrop from 'delphitools-v2/components/errata/backdrop';
import { IconSvg } from 'delphitools-v2/components/icon';
import { saveBlob } from 'delphitools-v2/lib/download';
import { reducedMotion } from 'delphitools-v2/lib/flow-hooks';
import { formatBytes } from 'delphitools-v2/lib/image-compress';
import {
	conversionsFor,
	digestHex,
	initialValues,
	outputName,
	type Conversion,
	type Values,
} from 'delphitools-v2/lib/schemata/convert';
import {
	identify,
	kindOf,
	type Identity,
	type Kind,
} from 'delphitools-v2/lib/schemata/identify';
import { toolsForFile } from 'delphitools-v2/lib/omni';
import type { Tool } from 'delphitools-v2/lib/tools';
import type FlowService from 'delphitools-v2/services/flow';
import './schemata.css';

// long enough to read
const PREP_MS = 700;
const FILL_MS = 300;
// receipt printer cadence
const FEED_S = 0.1;
const FEEDS: [share: number, pause: number][] = [
	[0.19, 0.42],
	[0.4, 0.3],
	[0.58, 0.45],
	[0.81, 0.26],
	[1, 0],
];
const SHIFT_PX = 520;
const PREVIEW_BYTES = 2048;
const RECENT = 4;

const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));
const is = (a: unknown, b: unknown) => a === b;
const whole = (value: number) => String(Math.round(value));

interface SettingRow {
	id: string;
	label: string;
	type: 'slider' | 'number' | 'choice' | 'switch';
	min: number;
	max: number;
	step: number;
	unit?: string;
	items: string[];
	number: number;
	on: boolean;
	readout: (value: number) => string;
}

interface Output {
	file: File;
	url: string;
	preview: Kind;
	text: string;
}

interface ReportRow {
	label: string;
	value: string;
}

const AnyFile = <template><IconSvg @name="file" /></template>;
const Home = <template><IconSvg @name="home" /></template>;
const Clear = <template><IconSvg @name="x" /></template>;
const Save = <template><IconSvg @name="download" /></template>;

export default class SchemataShell extends Component {
	@service declare router: RouterService;
	@service declare flow: FlowService;

	@tracked file: File | null = null;
	@tracked identity: Identity | null = null;
	@tracked conversions: Conversion[] = [];
	@tracked selected = 0;
	@tracked values: Values = {};
	@tracked nerd = false;
	@tracked phase: 'idle' | 'prep' | 'run' = 'idle';
	@tracked progress = 0;
	@tracked output: Output | null = null;
	@tracked recent: File[] = [];
	@tracked report: ReportRow[] | null = null;
	@tracked sending = false;
	@tracked error = '';

	#ticket?: HTMLElement;
	#sending = false;
	#fromOutput = false;
	#loads = 0;

	constructor(owner: Owner, args: object) {
		super(owner, args);
		registerDestructor(this, () => {
			if (this.output) URL.revokeObjectURL(this.output.url);
		});
	}

	get conversion(): Conversion | undefined {
		return this.conversions[this.selected];
	}

	get targetLabels() {
		return this.conversions.map((c) => c.label);
	}

	get details() {
		const description = this.identity?.description ?? '';
		const comma = description.indexOf(',');
		return comma < 0 ? '' : description.slice(comma + 1).trim();
	}

	get extension() {
		return this.identity?.extension
			? `.${this.identity.extension}`
			: '—';
	}

	get size() {
		return this.file ? formatBytes(this.file.size) : '';
	}

	get rows(): SettingRow[] {
		const settings = this.conversion?.settings ?? [];
		return settings
			.filter((s) => this.nerd || !s.nerd)
			.map((s) => {
				const value = this.values[s.id];
				const ranged =
					s.type === 'slider' ||
					s.type === 'number';
				const unit = ranged ? s.unit : undefined;
				return {
					id: s.id,
					label: s.label,
					type: s.type,
					min: ranged ? s.min : 0,
					max: ranged ? s.max : 0,
					step: ranged ? s.step : 1,
					unit,
					items:
						s.type === 'choice'
							? s.items
							: [],
					number:
						typeof value === 'number'
							? value
							: 0,
					on: value === true,
					readout: (v: number) =>
						unit
							? `${whole(v)} ${unit}`
							: whole(v),
				};
			});
	}

	get idle() {
		return this.phase === 'idle';
	}

	get runDisabled() {
		return !this.conversion || !this.idle;
	}

	get route() {
		const { identity, conversion } = this;
		if (!identity || !conversion) return '';
		const from = identity.mime.split('/')[1]!.replace(/^x-/, '');
		return `${from.toUpperCase()} → ${conversion.label}`;
	}

	get percent() {
		return `${Math.round(this.progress * 100)} %`;
	}

	get outputSize() {
		return this.output ? formatBytes(this.output.file.size) : '—';
	}

	get tools(): Tool[] {
		const file = this.output?.file;
		// suites lack hand-off
		return file
			? toolsForFile(file).filter((tool) => !tool.route)
			: [];
	}

	load = async (file: File) => {
		const load = ++this.#loads;
		this.tear();
		this.error = '';
		// unchanged write reruns shift
		if (this.sending) this.sending = false;
		this.file = file;
		this.identity = null;
		this.conversions = [];
		try {
			const identity = await identify(file);
			if (load !== this.#loads) return;
			this.identity = identity;
			this.conversions = conversionsFor(identity);
			this.pick(0);
		} catch (error) {
			if (load !== this.#loads) return;
			this.file = null;
			this.error =
				error instanceof Error
					? error.message
					: String(error);
		}
	};

	files = (files: File[]) => {
		if (files[0]) void this.load(files[0]);
	};

	dragOver = (event: DragEvent) => event.preventDefault();

	dropped = (event: DragEvent) => {
		event.preventDefault();
		this.files(Array.from(event.dataTransfer?.files ?? []));
	};

	clear = () => {
		this.#loads++;
		this.file = null;
		this.identity = null;
		this.conversions = [];
	};

	pick = (index: number) => {
		this.selected = index;
		this.values = initialValues(this.conversion?.settings ?? []);
	};

	setValue = (id: string, value: number | boolean) => {
		this.values = { ...this.values, [id]: value };
	};

	setChoice = (id: string, index: number) => this.setValue(id, index);

	setNerd = (on: boolean) => {
		this.nerd = on;
	};

	run = async () => {
		const { file, identity, conversion } = this;
		if (!file || !identity || !conversion || !this.idle) return;
		const started = performance.now();
		this.error = '';
		this.progress = 0;
		this.phase = 'prep';
		try {
			const work = conversion.run(
				file,
				identity,
				this.values,
				(f) => {
					this.progress = f;
				},
			);
			// avoid unhandled early rejection
			work.catch(() => undefined);
			await wait(PREP_MS);
			this.phase = 'run';
			const blob = await work;
			const seconds = (performance.now() - started) / 1000;
			this.progress = 1;
			await wait(FILL_MS);
			const name = outputName(file.name, conversion.ext);
			const codecs = /codecs="([^"]*)"/.exec(blob.type)?.[1];
			const made = new File([blob], name, {
				type: blob.type,
			});
			await this.deliver(made);
			this.recent = [made, ...this.recent].slice(0, RECENT);
			const sha = await digestHex(
				'SHA-256',
				await blob.arrayBuffer(),
			);
			this.report = [
				{ label: 'Input', value: file.name },
				{ label: 'Detected', value: identity.label },
				{ label: 'Target', value: conversion.label },
				{ label: 'Output', value: name },
				// encoder can differ
				...(codecs
					? [{ label: 'Codecs', value: codecs }]
					: []),
				{
					label: 'Size in',
					value: formatBytes(file.size),
				},
				{
					label: 'Size out',
					value: formatBytes(blob.size),
				},
				{
					label: 'Time',
					value: `${seconds.toFixed(1)} s`,
				},
				{
					label: 'SHA-256',
					value: `${sha.slice(0, 4)}…${sha.slice(-4)}`,
				},
			];
			// later drop stays
			if (this.file === file) this.clear();
		} catch (error) {
			this.error =
				error instanceof Error
					? error.message
					: String(error);
		} finally {
			this.phase = 'idle';
		}
	};

	deliver = async (file: File) => {
		if (this.output) URL.revokeObjectURL(this.output.url);
		const preview = kindOf(file.type);
		this.output = {
			file,
			url: URL.createObjectURL(file),
			preview,
			text:
				preview === 'text'
					? await file
							.slice(0, PREVIEW_BYTES)
							.text()
					: '',
		};
	};

	// tiff, jxl cannot show
	unshown = (event: Event) => {
		const { src } = event.target as HTMLImageElement;
		// stale elements still report
		if (this.output?.url === src)
			this.output = { ...this.output, preview: 'binary' };
	};

	get outputExtension(): string {
		return (
			this.output?.file.name
				.split('.')
				.pop()
				?.toUpperCase() ?? ''
		);
	}

	download = () => {
		if (this.output)
			saveBlob(this.output.file, this.output.file.name);
	};

	reuse = () => {
		if (!this.output) return;
		// layout slides back
		this.#fromOutput = !this.sending;
		void this.load(this.output.file);
	};

	send = () => {
		this.tear();
		this.sending = true;
	};

	back = () => {
		this.sending = false;
	};

	handOff = (tool: Tool) => {
		if (!this.output) return;
		this.flow.handoff = { toolId: tool.id, file: this.output.file };
		this.router.transitionTo('tools.tool', tool.id);
	};

	tear = () => {
		const ticket = this.#ticket;
		if (!this.report) return;
		if (!ticket || reducedMotion()) {
			this.report = null;
			return;
		}
		gsap.to(ticket, {
			x: 16,
			y: -48,
			rotation: 7,
			opacity: 0,
			duration: 0.35,
			ease: 'power2.in',
			onComplete: () => {
				this.report = null;
			},
		});
	};

	print = modifier((ticket: HTMLElement) => {
		this.#ticket = ticket;
		if (reducedMotion()) return;
		const full = ticket.scrollHeight;
		const timeline = gsap.timeline();
		timeline.set(ticket, { height: 0 });
		let pause = 0;
		for (const [share, next] of FEEDS) {
			timeline.to(
				ticket,
				{
					height: full * share,
					duration: FEED_S,
					ease: 'none',
				},
				`+=${pause}`,
			);
			pause = next;
		}
		timeline.set(ticket, { height: 'auto' });
		return () => {
			timeline.kill();
			this.#ticket = undefined;
		};
	});

	arrive = modifier((input: HTMLElement, [file]: [File | null]) => {
		const fromOutput = this.#fromOutput;
		this.#fromOutput = false;
		if (!file || reducedMotion()) return;
		const output =
			input.parentElement?.querySelector('.sch-output');
		if (!fromOutput || !output) {
			gsap.from(input, {
				y: -32,
				opacity: 0,
				duration: 0.3,
				ease: 'power2.out',
				clearProps: 'transform,opacity',
			});
			return;
		}
		const from = output.getBoundingClientRect();
		const to = input.getBoundingClientRect();
		gsap.from(input, {
			x: from.left - to.left,
			y: from.top - to.top,
			opacity: 0.3,
			duration: 0.5,
			ease: 'power2.inOut',
			clearProps: 'transform,opacity',
		});
	});

	appear = modifier((module: HTMLElement) => {
		if (reducedMotion()) return;
		gsap.from(module, {
			y: 12,
			opacity: 0,
			duration: 0.25,
			ease: 'power2.out',
			clearProps: 'transform,opacity',
		});
	});

	shift = modifier((flow: HTMLElement, [sending]: [boolean]) => {
		if (sending === this.#sending) return;
		this.#sending = sending;
		if (reducedMotion()) return;
		gsap.from(flow, {
			x: sending ? SHIFT_PX : -SHIFT_PX,
			duration: 0.4,
			ease: 'power2.out',
			clearProps: 'transform',
		});
	});

	fill = modifier((bar: HTMLElement, [progress]: [number]) => {
		bar.style.width = `${progress * 100}%`;
	});

	<template>
		<div
			class="sch-shell"
			{{on "dragover" this.dragOver}}
			{{on "drop" this.dropped}}
		>
			<Backdrop
				class="sch-backdrop"
				@name="Schemata"
				@kind="FILE CONVERTER"
			/>

			<header class="sch-top">
				<LinkTo
					class="sch-home"
					@route="index"
					aria-label="Home"
				><Home /></LinkTo>
				<label class="sch-nerd">
					<span
						class={{unless
							this.nerd
							"is-on"
						}}
					>Normal</span>
					<CanonSwitch
						aria-label="Turbo nerd mode"
						@on={{this.nerd}}
						@onChange={{this.setNerd}}
					/>
					<span
						class={{if this.nerd "is-on"}}
					>Turbo nerd mode</span>
				</label>
				<span class="sch-top-end"></span>
			</header>

			<main
				class="sch-flow
					{{if this.sending 'is-sending'}}"
				{{this.shift this.sending}}
			>
				{{#unless this.sending}}
					<section
						class="sch-module sch-input"
						aria-label="Input"
						{{this.arrive this.file}}
					>
						<CanonRows @framed={{true}}>
							<CanonHeading
								@text="Input"
							/>
							{{#if this.file}}
								<div
									class="sch-identity"
								>
									<strong
										class="sch-type"
									>{{if
											this.identity
											this.identity.label
											"Identifying"
										}}</strong>
									<code
										class="sch-mime"
									>{{this.identity.mime}}</code>
								</div>
								<CanonRow
									@title="Name"
									@detail={{this.file.name}}
								/>
								<CanonRow
									class="sch-extension"
									@title="Extension"
									@detail={{this.extension}}
								>
									{{#if
										this.identity.mismatch
									}}
										<span
											class="sch-mismatch"
										>Mismatch</span>
									{{/if}}
								</CanonRow>
								<CanonRow
									@title="Size"
									@detail={{this.size}}
								/>
								{{#if
									this.details
								}}
									<CanonRow
										class="sch-details"
										@title="Details"
										@detail={{this.details}}
									/>
								{{/if}}
								<CanonGrid>
									<CanonButton
										class="sch-clear"
										@kind="cell"
										@text="Clear"
										@icon={{Clear}}
										@onClick={{this.clear}}
									/>
								</CanonGrid>
							{{else}}
								<CanonDropZone
									class="sch-drop"
									@prompt="Drop any file"
									@icon={{AnyFile}}
									@accept=""
									@paste={{false}}
									@onFiles={{this.files}}
								/>
							{{/if}}
							{{#if this.error}}
								<CanonStatus
									class="sch-error"
									@text={{this.error}}
									@tone="warn"
									@row={{true}}
								/>
							{{/if}}
						</CanonRows>
					</section>

					<div
						class="sch-line
							{{unless
								this.conversion
								'is-dim'
							}}"
						aria-hidden="true"
					></div>

					<div
						class="sch-middle
							{{unless
								this.conversion
								'is-dim'
							}}"
					>
						{{#if this.conversion}}
							<section
								class="sch-module sch-targets"
								{{this.appear}}
							>
								<CanonRows
									@framed={{true}}
								>
									<CanonHeading
										@text="Convert to"
									/>
									<CanonSegmented
										@items={{this.targetLabels}}
										@columns={{4}}
										@selected={{this.selected}}
										@onChange={{this.pick}}
									/>
								</CanonRows>
							</section>
							{{#if this.rows.length}}
								<div
									class="sch-link"
									aria-hidden="true"
								></div>
								<section
									class="sch-module sch-settings"
									{{this.appear}}
								>
									<CanonRows
										@framed={{true}}
									>
										<CanonHeading
											@text="Settings"
										/>
										{{#each
											this.rows
											key="id"
											as |row|
										}}
											<CanonRow
												class="sch-setting"
												data-setting={{row.id}}
												@title={{row.label}}
												@form="flush"
												as |titleId|
											>
												{{#if
													(is
														row.type
														"slider"
													)
												}}
													<CanonSlider
														@value={{row.number}}
														@min={{row.min}}
														@max={{row.max}}
														@step={{row.step}}
														@readout={{row.readout}}
														@labelledBy={{titleId}}
														@onChange={{fn
															this.setValue
															row.id
														}}
													/>
												{{else if
													(is
														row.type
														"number"
													)
												}}
													<CanonNumberField
														@value={{row.number}}
														@min={{row.min}}
														@max={{row.max}}
														@step={{row.step}}
														@unit={{row.unit}}
														@labelledBy={{titleId}}
														@onChange={{fn
															this.setValue
															row.id
														}}
													/>
												{{else if
													(is
														row.type
														"choice"
													)
												}}
													<CanonSegmented
														aria-labelledby={{titleId}}
														@items={{row.items}}
														@selected={{row.number}}
														@onChange={{fn
															this.setChoice
															row.id
														}}
													/>
												{{else}}
													<CanonSwitch
														aria-labelledby={{titleId}}
														@on={{row.on}}
														@onChange={{fn
															this.setValue
															row.id
														}}
													/>
												{{/if}}
											</CanonRow>
										{{/each}}
									</CanonRows>
								</section>
							{{/if}}
						{{else}}
							<section
								class="sch-module sch-skeleton"
							>
								<CanonRows
									@framed={{true}}
								>
									<CanonHeading
										@text="Convert to"
									/>
									<div
										class="sch-ghost-grid"
										aria-hidden="true"
									>
										<span
										></span><span
										></span><span
										></span><span
										></span>
										<span
										></span><span
										></span><span
										></span><span
										></span>
									</div>
								</CanonRows>
							</section>
							<div
								class="sch-link is-dim"
								aria-hidden="true"
							></div>
							<section
								class="sch-module sch-skeleton"
							>
								<CanonRows
									@framed={{true}}
								>
									<CanonHeading
										@text="Settings"
									/>
									<div
										class="sch-ghost-rows"
										aria-hidden="true"
									>
										<span
										></span><span
										></span><span
										></span>
									</div>
								</CanonRows>
							</section>
						{{/if}}
					</div>

					<div
						class="sch-line
							{{unless
								this.conversion
								'is-dim'
							}}"
						aria-hidden="true"
					></div>
				{{/unless}}

				<div class="sch-out">
					<section
						class="sch-output
							{{if
								this.output
								'is-ready'
							}}"
						aria-label="Output"
					>
						<div class="sch-module">
							<CanonRows
								@framed={{true}}
							>
								<CanonHeading
									@text="Output"
								/>
								<div
									class="sch-preview"
								>
									{{#if
										this.output
									}}
										{{#if
											(is
												this.output.preview
												"image"
											)
										}}
											<img
												src={{this.output.url}}
												alt={{this.output.file.name}}
												{{on
													"error"
													this.unshown
												}}
											/>
										{{else if
											(is
												this.output.preview
												"audio"
											)
										}}
											{{! template-lint-disable require-media-caption }}
											<audio
												controls
												src={{this.output.url}}
												{{on
													"error"
													this.unshown
												}}
											></audio>
										{{else if
											(is
												this.output.preview
												"video"
											)
										}}
											{{! template-lint-disable require-media-caption }}
											<video
												controls
												src={{this.output.url}}
												{{on
													"error"
													this.unshown
												}}
											></video>
										{{else if
											(is
												this.output.preview
												"text"
											)
										}}
											<pre
											>{{this.output.text}}</pre>
										{{else}}
											<span
												class="sch-filetype"
											>{{this.outputExtension}}</span>
										{{/if}}
									{{else}}
										<span
											class="sch-vacant"
										>Empty</span>
									{{/if}}
								</div>
								<CanonRow
									class="sch-out-name"
									@title="Name"
									@detail={{if
										this.output
										this.output.file.name
										"—"
									}}
								/>
								<CanonRow
									class="sch-out-size"
									@title="Size"
									@detail={{this.outputSize}}
								/>
								<CanonGrid
									@columns={{2}}
								>
									<CanonButton
										class="sch-reuse"
										@kind="cell"
										@text="Use as input"
										@disabled={{unless
											this.output
											true
										}}
										@onClick={{this.reuse}}
									/>
									{{#if
										this.sending
									}}
										<CanonButton
											class="sch-back"
											@kind="cell"
											@text="Back"
											@onClick={{this.back}}
										/>
									{{else}}
										<CanonButton
											class="sch-send"
											@kind="cell"
											@text="Send to tool"
											@disabled={{unless
												this.output
												true
											}}
											@onClick={{this.send}}
										/>
									{{/if}}
								</CanonGrid>
								<CanonButton
									class="sch-download"
									@kind="primary"
									@text="Download"
									@icon={{Save}}
									@disabled={{unless
										this.output
										true
									}}
									@onClick={{this.download}}
								/>
							</CanonRows>
						</div>
					</section>
					{{#if this.recent.length}}
						<section
							class="sch-recent"
							aria-label="Recent"
							{{this.appear}}
						>
							<div
								class="sch-link"
								aria-hidden="true"
							></div>
							<div class="sch-module">
								<CanonRows
									@framed={{true}}
								>
									<CanonHeading
										@text="Recent"
									/>
									<CanonGrid
										@columns={{1}}
									>
										{{#each
											this.recent
											as |file|
										}}
											<CanonButton
												class="sch-recent-file"
												@kind="cell"
												@text={{file.name}}
												@onClick={{fn
													this.deliver
													file
												}}
											/>
										{{/each}}
									</CanonGrid>
								</CanonRows>
							</div>
						</section>
					{{/if}}
				</div>

				{{#if this.sending}}
					<div
						class="sch-line"
						aria-hidden="true"
					></div>
					<section
						class="sch-module sch-tools"
						aria-label="Send to"
					>
						<CanonRows @framed={{true}}>
							<CanonHeading
								@text="Send to"
							/>
							<CanonGrid
								@columns={{3}}
							>
								{{#each
									this.tools
									key="id"
									as |tool|
								}}
									<CanonButton
										class="sch-tool"
										data-tool={{tool.id}}
										@kind="cell"
										@text={{tool.name}}
										@onClick={{fn
											this.handOff
											tool
										}}
									/>
								{{/each}}
							</CanonGrid>
						</CanonRows>
					</section>
				{{/if}}
			</main>

			{{#unless this.sending}}
				<div class="sch-dock">
					{{#if this.report}}
						<div
							class="sch-ticket"
							{{this.print}}
						>
							<div
								class="sch-teeth"
								aria-hidden="true"
							></div>
							<div class="sch-paper">
								<strong
								>Report</strong>
								<dl>
									{{#each
										this.report
										as |row|
									}}
										<div
										>
											<dt
											>{{row.label}}</dt>
											<dd
											>{{row.value}}</dd>
										</div>
									{{/each}}
								</dl>
								<button
									class="sch-tear"
									type="button"
									{{on
										"click"
										this.tear
									}}
								>
									<span
									></span>Close<span
									></span>
								</button>
							</div>
						</div>
					{{/if}}
					<button
						class="sch-run is-{{this.phase}}"
						type="button"
						disabled={{this.runDisabled}}
						{{on "click" this.run}}
					>
						{{#if this.idle}}
							<span
								class="sch-verb"
							>Convert</span>
							<span
								class="sch-route"
							>{{this.route}}</span>
						{{else if
							(is this.phase "prep")
						}}
							<span
								class="sch-chip"
							>Preparing</span>
						{{else}}
							<span
								class="sch-fill"
								{{this.fill
									this.progress
								}}
							></span>
							<span
								class="sch-chip"
							>{{this.percent}}</span>
						{{/if}}
					</button>
				</div>
			{{/unless}}
		</div>
	</template>
}
