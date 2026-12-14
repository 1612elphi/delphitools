import type { TOC } from '@ember/component/template-only';
import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import type Owner from '@ember/owner';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { guidFor } from '@ember/object/internals';
import { service } from '@ember/service';
import type { ComponentLike } from '@glint/template';
import { modifier } from 'ember-modifier';
import CanonButton from 'delphicanon/components/canon-button';
import CanonDialog, {
	type CanonDialogClose,
} from 'delphicanon/components/canon-dialog';
import CanonSheet from 'delphicanon/components/canon-sheet';
import Icon from 'delphitools-v2/components/icon';
import type BreakpointService from 'delphitools-v2/services/breakpoint';
import type PanesService from 'delphitools-v2/services/panes';
import type SettingsService from 'delphitools-v2/services/settings';
import { VERSION_LINE } from './rows';
import { SettingsDraft } from './draft';
import type { SectionSignature, SubView } from './rows';
import A11y from './sections/a11y';
import About from './sections/about';
import Appearance from './sections/appearance';
import Colour from './sections/colour';
import Drawer from './sections/drawer';
import Output from './sections/output';
import System from './sections/system';
import './settings.css';

interface Section {
	id: string;
	name: string;
	icon: string;
	component: ComponentLike<SectionSignature>;
}

// ponytail: scanner-ui's sections load by glob until committed; a missing one renders empty
const LATER = import.meta.glob<{
	default: ComponentLike<SectionSignature>;
}>(['./sections/tools.gts', './sections/privacy.gts'], { eager: true });

const EMPTY: TOC<SectionSignature> = <template></template>;

const later = (id: string) => LATER[`./sections/${id}.gts`]?.default ?? EMPTY;

const sectionOf = (
	id: string,
	name: string,
	icon: string,
	component: ComponentLike<SectionSignature>,
): Section => ({ id, name, icon, component });

const SECTIONS: Section[] = [
	sectionOf('appearance', 'Appearance', 'contrast', Appearance),
	sectionOf('drawer', 'Drawer & home', 'star', Drawer),
	sectionOf('colour', 'Colour', 'palette', Colour),
	sectionOf('output', 'Output', 'download', Output),
	sectionOf('tools', 'Tools', 'wrench', later('tools')),
	sectionOf(
		'privacy',
		'Privacy & data',
		'shield-check',
		later('privacy'),
	),
	sectionOf('a11y', 'Accessibility', 'eye', A11y),
	sectionOf('system', 'System', 'settings', System),
	sectionOf('about', 'About', 'info', About),
];

// the first row of tabs; the rest form the second
const FIRST_ROW = 5;

const STORAGE_TITLE = 'LocalStorage is off';
// Ruby's wording (wheelybin/settings/PLAN.md, "Ruby's notes")
const STORAGE_TEXT =
	'To save your settings, you have to turn on LocalStorage in your browser. As the name implies, this is entirely local and only applies to this browser, but you may export your settings as a file.';

const focusOnInsert = modifier((element: HTMLElement) => element.focus());

const Panel: TOC<{
	Args: {
		sheet: SettingsSheet;
		close: CanonDialogClose;
		showsBack?: boolean;
	};
}> = <template>
	<div class="dt-set-body" inert={{@sheet.storageOff}}>
		{{#if @sheet.view}}
			{{#if @showsBack}}
				<button
					type="button"
					class="dt-set-back"
					{{focusOnInsert}}
					{{on "click" @sheet.back}}
				>
					<Icon @name="chevron-left" />
					{{@sheet.section.name}}
				</button>
			{{/if}}
			<div class="dt-set-rows">
				<@sheet.view.component
					@draft={{@sheet.draft}}
				/>
			</div>
		{{else}}
			<div class="dt-set-rows">
				<@sheet.section.component
					@draft={{@sheet.draft}}
					@push={{@sheet.push}}
					@close={{@close}}
				/>
			</div>
		{{/if}}
	</div>
	{{#if @sheet.storageOff}}
		<div class="dt-set-off">
			<section
				class="dt-set-off-card"
				aria-labelledby="{{@sheet.uid}}-off-title"
				aria-describedby="{{@sheet.uid}}-off-text"
			>
				<Icon
					@name="hard-drive"
					class="dt-set-off-icon"
				/>
				<h3
					id="{{@sheet.uid}}-off-title"
					class="dt-set-title"
				>{{STORAGE_TITLE}}</h3>
				<p
					id="{{@sheet.uid}}-off-text"
				>{{STORAGE_TEXT}}</p>
				<CanonButton
					@kind="primary"
					@text="Enable LocalStorage"
					@onClick={{@sheet.enable}}
				/>
			</section>
		</div>
	{{/if}}
</template>;

export default class SettingsSheet extends Component {
	@service declare settings: SettingsService;
	@service declare panes: PanesService;
	@service declare breakpoint: BreakpointService;

	draft: SettingsDraft;
	uid = guidFor(this);
	@tracked tab = SECTIONS[0]!.id;
	@tracked view: SubView | null = null;
	/** phone: the pushed section, null for the list of sections */
	@tracked opened: string | null = null;

	constructor(owner: Owner, args: object) {
		super(owner, args);
		this.draft = new SettingsDraft(this.settings);
	}

	get phone(): boolean {
		return this.breakpoint.current === 'mobile';
	}

	get section(): Section {
		const id = this.phone ? this.opened : this.tab;
		return SECTIONS.find((s) => s.id === id) ?? SECTIONS[0]!;
	}

	get tabs() {
		return SECTIONS.map((s) => ({
			...s,
			tabId: `${this.uid}-tab-${s.id}`,
			selected: s.id === this.tab,
		}));
	}

	/** the row holding the chosen tab sits next to the panel */
	get tabRows() {
		const tabs = this.tabs;
		const secondFront =
			SECTIONS.findIndex((s) => s.id === this.tab) >=
			FIRST_ROW;
		return [
			{ tabs: tabs.slice(0, FIRST_ROW), back: secondFront },
			{ tabs: tabs.slice(FIRST_ROW), back: !secondFront },
		];
	}

	get sections() {
		return SECTIONS;
	}

	get panelId() {
		return `${this.uid}-panel`;
	}

	get titleId() {
		return `${this.uid}-title`;
	}

	get activeTabId() {
		return `${this.uid}-tab-${this.tab}`;
	}

	get storageOff(): boolean {
		return !this.settings.allowed;
	}

	get applyDisabled(): boolean {
		return !this.draft.dirty;
	}

	pick = (id: string) => {
		this.tab = id;
		this.view = null;
	};

	tabKey = (event: KeyboardEvent) => {
		const at = SECTIONS.findIndex((s) => s.id === this.tab);
		const last = SECTIONS.length - 1;
		const next = {
			ArrowRight: at === last ? 0 : at + 1,
			ArrowDown: at === last ? 0 : at + 1,
			ArrowLeft: at === 0 ? last : at - 1,
			ArrowUp: at === 0 ? last : at - 1,
			Home: 0,
			End: last,
		}[event.key];
		if (next === undefined) return;
		event.preventDefault();
		this.pick(SECTIONS[next]!.id);
		document.getElementById(this.activeTabId)?.focus();
	};

	push = (view: SubView) => {
		this.view = view;
	};

	back = () => {
		if (this.view) this.view = null;
		else this.opened = null;
	};

	openSection = (id: string) => {
		this.opened = id;
		this.view = null;
	};

	enable = () => {
		this.settings.enable();
	};

	apply = () => this.draft.apply();

	ok = (close: CanonDialogClose) => {
		this.draft.apply();
		close();
	};

	/** Cancel, Escape and a backdrop click all end here; OK applied already */
	closed = () => {
		this.draft.discard();
		this.panes.close('settings');
	};

	<template>
		{{#if this.phone}}
			<CanonSheet
				class="dt-set dt-set--phone"
				@open={{true}}
				@edge="bottom"
				@onClose={{this.closed}}
				aria-labelledby={{this.titleId}}
				as |close|
			>
				<div
					class="dt-set-grab"
					aria-hidden="true"
				><span></span></div>
				<header class="dt-set-phone-head">
					<h2
						id={{this.titleId}}
						class="dt-set-title"
					>Settings</h2>
					<CanonButton
						@kind="primary"
						@text="Done"
						@onClick={{fn this.ok close}}
					/>
				</header>
				{{#if this.opened}}
					<button
						type="button"
						class="dt-set-back"
						{{focusOnInsert}}
						{{on "click" this.back}}
					>
						<Icon @name="chevron-left" />
						{{if
							this.view
							this.section.name
							"Settings"
						}}
					</button>
					<div class="dt-set-panel">
						<Panel
							@sheet={{this}}
							@close={{close}}
						/>
					</div>
				{{else}}
					<nav
						class="dt-set-nav"
						aria-label="Sections"
					>
						{{#each
							this.sections key="id"
							as |s|
						}}
							<button
								type="button"
								class="dt-set-nav-row"
								{{on
									"click"
									(fn
										this.openSection
										s.id
									)
								}}
							>
								<Icon
									@name={{s.icon}}
								/>
								<span
									class="dt-set-go-title"
								>{{s.name}}</span>
								<Icon
									@name="chevron-right"
									class="dt-set-go-chevron"
								/>
							</button>
						{{/each}}
					</nav>
					<p
						class="dt-set-version"
					>{{VERSION_LINE}}</p>
				{{/if}}
			</CanonSheet>
		{{else}}
			<CanonDialog
				class="dt-set"
				@open={{true}}
				@onClose={{this.closed}}
				aria-labelledby={{this.titleId}}
				as |close|
			>
				<header class="dt-set-head">
					<h2
						id={{this.titleId}}
						class="dt-set-title"
					>Settings</h2>
					<span
						class="dt-set-subtitle"
					>{{this.section.name}}</span>
				</header>
				{{! template-lint-disable no-invalid-interactive }}
				<div
					class="dt-set-tabs"
					role="tablist"
					aria-label="Settings sections"
					{{on "keydown" this.tabKey}}
				>
					{{#each
						this.tabRows key="@index"
						as |row|
					}}
						<div
							class="dt-set-tabrow
								{{if
									row.back
									'is-back'
								}}"
							role="none"
						>
							{{#each
								row.tabs
								key="id"
								as |t|
							}}
								<button
									type="button"
									role="tab"
									id={{t.tabId}}
									class="dt-set-tab"
									aria-selected={{if
										t.selected
										"true"
										"false"
									}}
									aria-controls={{this.panelId}}
									tabindex={{if
										t.selected
										"0"
										"-1"
									}}
									{{on
										"click"
										(fn
											this.pick
											t.id
										)
									}}
								>{{t.name}}</button>
							{{/each}}
						</div>
					{{/each}}
				</div>
				<div
					class="dt-set-panel"
					id={{this.panelId}}
					role="tabpanel"
					aria-labelledby={{this.activeTabId}}
				>
					<Panel
						@sheet={{this}}
						@close={{close}}
						@showsBack={{true}}
					/>
				</div>
				<footer class="dt-set-foot">
					<CanonButton
						@kind="secondary"
						@text="Cancel"
						@onClick={{close}}
					/>
					<CanonButton
						@kind="secondary"
						@text="Apply"
						@disabled={{this.applyDisabled}}
						@onClick={{this.apply}}
					/>
					<CanonButton
						@kind="primary"
						@text="OK"
						@onClick={{fn this.ok close}}
					/>
				</footer>
			</CanonDialog>
		{{/if}}
	</template>
}
