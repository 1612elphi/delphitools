import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import type RouterService from '@ember/routing/router-service';
import type ThemeService from 'delphitools-v2/services/theme';
import type FlowService from 'delphitools-v2/services/flow';
import { htmlSafe } from '@ember/template';
import type { SafeString } from '@ember/template';
import { LinkTo } from '@ember/routing';
import { modifier } from 'ember-modifier';
import CanonButton from 'delphicanon/components/canon-button';
import CanonGrid from 'delphicanon/components/canon-grid';
import CanonJumpHeading from 'delphicanon/components/canon-jump-heading';
import Icon, { IconSvg } from 'delphitools-v2/components/icon';
import ToolGrid from 'delphitools-v2/components/tool-grid';
import SuiteBox from 'delphitools-v2/components/suite-box';
import {
	featuredTools,
	getToolById,
	homeCategories,
	type Tool,
	allTools,
	suites,
} from 'delphitools-v2/lib/tools';
import {
	readInput,
	searchTools,
	toolsForFile,
	type OmniReading,
} from 'delphitools-v2/lib/omni';
import { HERO_ART, heroArtId, isHalloween } from 'delphitools-v2/lib/hero-art';
import { orderCategories } from 'delphitools-v2/lib/favourites';
import { getSetting } from 'delphitools-v2/lib/settings/store';
import { matchesSearchShortcut } from 'delphitools-v2/components/app-sidebar';
import { heroPatternStyle } from 'delphitools-v2/lib/icon-pattern';
import WhatsNew from 'delphitools-v2/components/whats-new';
import ChangelogPopup from 'delphitools-v2/components/changelog-popup';
import './omnibox.css';

const FileIcon = <template><IconSvg @name="file-up" /></template>;
const PasteIcon = <template><IconSvg @name="clipboard-paste" /></template>;
const DiceIcon = <template><IconSvg @name="dices" /></template>;

const PLACEHOLDER = 'Drop a file, search for a tool, paste in text';

const READ_DEFER_MS = 120;

interface AnswerRow {
	tool: Tool;
	value: string;
	swatches: { hex: string; style: SafeString }[];
	image?: string;
	query: Record<string, string>;
}

interface OmniboxSignature {
	Blocks: {
		default: [];
	};
}

/** a pinned art id, or a random piece; halloween art has no pinnable id */
function startArtIndex(): number {
	const pinned = getSetting('appearance.heroArt');
	const index = HERO_ART.findIndex((art) => heroArtId(art) === pinned);
	return index >= 0 ? index : Math.floor(Math.random() * HERO_ART.length);
}

function formatBytes(bytes: number): string {
	if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
	if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${bytes} B`;
}

export default class Omnibox extends Component<OmniboxSignature> {
	@service declare router: RouterService;
	@service declare theme: ThemeService;
	@service declare flow: FlowService;

	#picker: HTMLInputElement | null = null;

	@tracked raw = '';
	@tracked reading: OmniReading | null = null;
	@tracked file: File | null = null;
	@tracked fileTools: Tool[] = [];
	@tracked artIndex = startArtIndex();
	heroPattern = isHalloween()
		? undefined
		: heroPatternStyle(allTools.map((tool) => tool.icon));

	#readTimer?: ReturnType<typeof setTimeout>;
	#readToken = 0;

	willDestroy() {
		super.willDestroy();
		clearTimeout(this.#readTimer);
	}

	get greatestHits() {
		return getSetting('home.greatestHits');
	}

	get whatsNewPill() {
		return getSetting('home.whatsNewPill');
	}

	get categories() {
		return orderCategories(
			homeCategories,
			getSetting('drawer.categoryOrder'),
		);
	}

	get hideHeroArt() {
		return getSetting('appearance.hideHeroArt');
	}

	get showExperiments() {
		return getSetting('drawer.showExperiments');
	}

	get art() {
		return HERO_ART[this.artIndex] ?? HERO_ART[0]!;
	}

	get artSrc() {
		const art = this.art;
		return this.theme.dark && art.srcDark ? art.srcDark : art.src;
	}

	get canShuffle() {
		return HERO_ART.length > 1;
	}

	get showArtBar() {
		if (this.hideHeroArt) return false;
		return this.canShuffle || !!this.art.artist;
	}

	shuffle = () => {
		if (!this.canShuffle) return;
		let next = Math.floor(Math.random() * (HERO_ART.length - 1));
		if (next >= this.artIndex) next++;
		this.artIndex = next;
	};

	get isIdle() {
		return !this.raw.trim() && !this.file;
	}

	get isFiltering() {
		return !this.isIdle;
	}

	get answers(): AnswerRow[] {
		const rows: AnswerRow[] = [];
		for (const answer of this.reading?.answers ?? []) {
			const tool = getToolById(answer.toolId);
			if (!tool) continue;
			rows.push({
				tool,
				value: answer.value,
				swatches: (answer.swatches ?? []).map(
					(hex) => ({
						hex,
						style: htmlSafe(
							`background:${hex}`,
						),
					}),
				),
				image: answer.image,
				query: answer.query ?? {},
			});
		}
		return rows;
	}

	get carry(): Tool[] {
		return this.reading?.carry ?? [];
	}

	get carryQuery(): Record<string, string> {
		return this.reading?.carryQuery ?? {};
	}

	get carryLabel(): string {
		const colour = this.carryQuery['color'];
		return colour ? `→ #${colour}` : '';
	}

	get matches(): Tool[] {
		if (this.file) return this.fileTools;
		return searchTools(this.raw);
	}

	get showMatches() {
		if (this.file) return true;
		if (!this.raw.trim()) return false;
		return !this.reading || this.matches.length > 0;
	}

	get fileMeta() {
		const file = this.file;
		if (!file) return '';
		const ext = file.name.split('.').pop()?.toUpperCase() ?? 'FILE';
		return `${ext} · ${formatBytes(file.size)}`;
	}

	focusKey = modifier((element: HTMLInputElement) => {
		const onKeydown = (event: KeyboardEvent) => {
			if (matchesSearchShortcut(event)) {
				event.preventDefault();
				element.focus();
				element.select();
			}
		};
		document.addEventListener('keydown', onKeydown);
		element.focus();
		return () => document.removeEventListener('keydown', onKeydown);
	});

	setInput = (event: Event) => {
		this.raw = (event.target as HTMLInputElement).value;
		this.#scheduleRead();
	};

	#scheduleRead() {
		clearTimeout(this.#readTimer);
		if (!getSetting('home.pasteDetection')) {
			this.#readToken++;
			this.reading = null;
			return;
		}
		this.#readTimer = setTimeout(() => {
			void this.#read();
		}, READ_DEFER_MS);
	}

	async #read() {
		const token = ++this.#readToken;
		const reading = await readInput(this.raw);
		if (this.isDestroyed || token !== this.#readToken) return;
		this.reading = reading;
	}

	takeFile = (file: File) => {
		this.raw = '';
		this.reading = null;
		this.file = file;
		this.fileTools = toolsForFile(file);
	};

	handleDrop = (event: DragEvent) => {
		event.preventDefault();
		const file = event.dataTransfer?.files[0];
		if (file) this.takeFile(file);
	};

	allowDrop = (event: DragEvent) => {
		event.preventDefault();
	};

	handlePaste = (event: ClipboardEvent) => {
		const file = event.clipboardData?.files[0];
		if (file) {
			event.preventDefault();
			this.takeFile(file);
		}
	};

	clearFile = () => {
		this.file = null;
		this.fileTools = [];
	};

	pick = (id: string) => {
		if (this.file)
			this.flow.handoff = { toolId: id, file: this.file };
	};

	picker = modifier((element: HTMLInputElement) => {
		this.#picker = element;
		return () => {
			this.#picker = null;
		};
	});

	chooseFile = () => this.#picker?.click();

	pickFile = (event: Event) => {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		if (file) this.takeFile(file);
		input.value = '';
	};

	pasteClipboard = async () => {
		try {
			for (const item of await navigator.clipboard.read()) {
				const type = item.types.find(
					(t) => !t.startsWith('text/'),
				);
				if (!type) continue;
				const blob = await item.getType(type);
				const ext = type.split('/')[1] ?? 'bin';
				this.takeFile(
					new File([blob], `clipboard.${ext}`, {
						type,
					}),
				);
				return;
			}
			const text = await navigator.clipboard.readText();
			if (!text) return;
			this.clearFile();
			this.raw = text;
			this.#scheduleRead();
		} catch {}
	};

	feelingLucky = () => {
		const pool = allTools.filter((tool) => !tool.external);
		const tool = pool[Math.floor(Math.random() * pool.length)];
		if (!tool) return;
		if (tool.route) void this.router.transitionTo(tool.route);
		else void this.router.transitionTo('tools.tool', tool.id);
	};

	<template>
		<header class="dt-hero">
			{{#unless this.hideHeroArt}}
				<div class="dt-hero-pattern" aria-hidden="true">
					<div style={{this.heroPattern}}></div>
				</div>
				<div class="dt-hero-pills">
					<ChangelogPopup />
					{{#if this.whatsNewPill}}
						<WhatsNew />
					{{/if}}
				</div>
				<img
					src={{this.artSrc}}
					alt=""
					class="dt-hero-art"
				/>
			{{/unless}}
			<h1 class="dt-sr-only">delphitools</h1>
		</header>

		<div class="dt-omni-zone">
			<div
				class="dt-omni"
				{{on "drop" this.handleDrop}}
				{{on "dragover" this.allowDrop}}
			>
				{{#if this.file}}
					<div class="dt-omni-file">
						<div class="dt-omni-file-body">
							<Icon @name="file-up" />
							<span
								class="dt-omni-file-name"
							>{{this.file.name}}</span>
							<span
								class="dt-omni-file-meta"
							>{{this.fileMeta}}</span>
						</div>
						<CanonButton
							@kind="cell"
							@text="Clear"
							@onClick={{this.clearFile}}
							class="dt-omni-clear"
						/>
					</div>
				{{else}}
					<div class="dt-omni-field">
						<input
							class="dt-omni-input"
							type="text"
							aria-label="Search tools"
							placeholder={{PLACEHOLDER}}
							value={{this.raw}}
							{{on
								"input"
								this.setInput
							}}
							{{on
								"paste"
								this.handlePaste
							}}
							{{this.focusKey}}
						/>
					</div>
					{{#if this.isIdle}}
						<CanonGrid
							@columns={{3}}
							class="dt-omni-legend"
						>
							<CanonButton
								@kind="cell"
								@text="Choose a file"
								@icon={{FileIcon}}
								@onClick={{this.chooseFile}}
							/>
							<CanonButton
								@kind="cell"
								@text="Paste from clipboard"
								@icon={{PasteIcon}}
								@onClick={{this.pasteClipboard}}
							/>
							<CanonButton
								@kind="cell"
								@text="I'm feeling lucky"
								@icon={{DiceIcon}}
								@onClick={{this.feelingLucky}}
							/>
						</CanonGrid>
						<input
							type="file"
							class="dt-omni-pick"
							aria-label="Choose a file"
							tabindex="-1"
							{{this.picker}}
							{{on
								"change"
								this.pickFile
							}}
						/>
					{{/if}}
				{{/if}}
			</div>

			{{#if this.answers.length}}
				<div class="dt-omni-answers">
					{{#each
						this.answers key="tool.id"
						as |row|
					}}
						<div class="dt-omni-row">
							<Icon
								@name={{row.tool.icon}}
							/>
							<span
								class="dt-omni-row-name"
							>{{row.tool.name}}</span>
							{{#if
								row.swatches.length
							}}
								<span
									class="dt-omni-swatches"
								>
									{{#each
										row.swatches
										key="hex"
										as |swatch|
									}}
										<i
											style={{swatch.style}}
										></i>
									{{/each}}
								</span>
							{{else if row.image}}
								<img
									src={{row.image}}
									alt=""
									class="dt-omni-thumb"
								/>
							{{else}}
								<span
									class="dt-omni-row-val"
								>{{row.value}}</span>
							{{/if}}
							<LinkTo
								@route="tools.tool"
								@model={{row.tool.id}}
								@query={{row.query}}
								class="dt-omni-open"
								aria-label={{row.tool.name}}
							>
								<Icon
									@name="arrow-right"
								/>
							</LinkTo>
						</div>
					{{/each}}
				</div>
			{{/if}}

			{{#if this.showArtBar}}
				<div class="dt-omni-artbar">
					{{#if this.art.artist}}
						{{#if this.art.url}}
							<a
								href={{this.art.url}}
								target="_blank"
								rel="noopener noreferrer"
								class="dt-omni-artist"
							>art by
								{{this.art.artist}}</a>
						{{else}}
							<span
								class="dt-omni-artist"
							>art by
								{{this.art.artist}}</span>
						{{/if}}
					{{else}}
						<span></span>
					{{/if}}
					{{#if this.canShuffle}}
						<button
							type="button"
							class="dt-omni-shuffle"
							{{on
								"click"
								this.shuffle
							}}
						>
							<Icon @name="shuffle" />
							shuffle
						</button>
					{{/if}}
				</div>
			{{/if}}

			{{#if this.isIdle}}
				<nav
					class="dt-omni-shortcuts"
					aria-label="More"
				>
					<LinkTo @route="workflows">
						<Icon @name="workflow" />
						Workflows
					</LinkTo>
					{{#if this.showExperiments}}
						<LinkTo @route="experiments">
							<Icon
								@name="flask-conical"
							/>
							Experiments
						</LinkTo>
					{{/if}}
				</nav>
			{{/if}}

			{{yield}}
		</div>

		{{#if this.carry.length}}
			<section class="dt-section">
				<h3 class="canon-heading dt-section-title">
					Takes a colour
					<span
						class="dt-section-count"
					>{{this.carry.length}}</span>
				</h3>
				<ToolGrid
					@tools={{this.carry}}
					@query={{this.carryQuery}}
					@carryLabel={{this.carryLabel}}
				/>
			</section>
		{{/if}}

		{{#if this.showMatches}}
			<section class="dt-section">
				<h3 class="canon-heading dt-section-title">
					Matches
					<span
						class="dt-section-count"
					>{{this.matches.length}}</span>
				</h3>
				<ToolGrid
					@tools={{this.matches}}
					@onPick={{this.pick}}
				/>
			</section>
		{{/if}}

		<div
			class="dt-omni-catalogue
				{{if this.isFiltering 'is-dimmed'}}"
		>

			{{#if this.greatestHits}}
				<section class="dt-section">
					<CanonJumpHeading
						@text="Greatest Hits"
						@detail={{String
							featuredTools.length
						}}
					/>
					<ToolGrid
						@tools={{featuredTools}}
						class="is-featured"
					/>
				</section>
			{{/if}}

			<section class="dt-section">
				<CanonJumpHeading
					@text="Suites"
					@detail={{String suites.length}}
				/>
				<div class="dt-suites">
					{{#each suites as |suite|}}
						<SuiteBox @suite={{suite}} />
					{{/each}}
				</div>
			</section>

			{{#each this.categories as |category|}}
				<section class="dt-section">
					<CanonJumpHeading
						@text={{category.name}}
						@detail={{String
							category.tools.length
						}}
					/>
					<ToolGrid @tools={{category.tools}} />
				</section>
			{{/each}}
		</div>
	</template>
}
