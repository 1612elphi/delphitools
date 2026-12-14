import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import type Owner from '@ember/owner';
import { modifier } from 'ember-modifier';
import CanonButton from 'delphicanon/components/canon-button';
import CanonDialog from 'delphicanon/components/canon-dialog';
import CanonRow from 'delphicanon/components/canon-row';
import SettingsQR from 'delphitools-v2/components/settings-qr';
import { downloadText } from 'delphitools-v2/lib/download';
import { formatBytes } from 'delphitools-v2/lib/image-compress';
import {
	clearModelCaches,
	listModelCaches,
} from 'delphitools-v2/lib/model-caches';
import { forgetInputs } from 'delphitools-v2/lib/remember-inputs';
import type { StorageUsage } from 'delphitools-v2/lib/settings/storage';
import { subscribeSettings } from 'delphitools-v2/lib/settings/store';
import type PanesService from 'delphitools-v2/services/panes';
import type SettingsService from 'delphitools-v2/services/settings';
import { ActionRow, InfoRow, SwitchRow, type SectionSignature } from '../rows';
import './privacy.css';

export type Confirm = 'models' | 'favourites' | 'reset' | 'everything';

const TITLES: Record<Confirm, string> = {
	models: 'Clear model caches',
	favourites: 'Clear favourites',
	reset: 'Reset settings',
	everything: 'Clear everything',
};

const VERBS: Record<Confirm, string> = {
	models: 'Clear',
	favourites: 'Clear',
	reset: 'Reset',
	everything: 'Clear',
};

const MESSAGES: Record<Confirm, string> = {
	// ∑CG: message in the Clear model caches confirmation, above the list of cached models and sizes
	//   spec: ≤ 110 chars, says the downloaded AI models are deleted from this browser and download again the next time a tool needs them
	//   sample: "These models are deleted from this browser. Tools download them again when needed."
	models: '∑CG',
	// ∑CG: message in the Clear favourites confirmation
	//   spec: ≤ 80 chars, says every starred tool leaves the drawer, tools themselves stay
	//   sample: "Every starred tool leaves the drawer. The tools stay."
	favourites: '∑CG',
	// ∑CG: message in the Reset settings confirmation
	//   spec: ≤ 100 chars, says every setting returns to its default, documents, files and favourites data aside from settings stay untouched
	//   sample: "Every setting returns to its default. Your documents stay."
	reset: '∑CG',
	// ∑CG: message in the Clear everything confirmation
	//   spec: ≤ 120 chars, says settings, saved inputs, documents and stored projects in this browser are deleted and this cannot be undone
	//   sample: "Settings, saved inputs and stored documents in this browser are deleted. This cannot be undone."
	everything: '∑CG',
};

const COPY = {
	// ∑CG: status under Import settings when the picked file is not a settings export
	//   spec: ≤ 70 chars, one sentence, says the file holds no settings and nothing changed
	//   sample: "That file holds no settings. Nothing changed."
	notSettings: '∑CG',
};

interface CachedModel {
	model: string;
	bytes: number;
}

export default class PrivacySection extends Component<SectionSignature> {
	@service declare settings: SettingsService;
	@service declare panes: PanesService;

	@tracked usage?: StorageUsage;
	@tracked confirming?: Confirm;
	@tracked models: CachedModel[] = [];
	@tracked showQR = false;
	@tracked imported?: { ok: boolean; dropped: string[] };

	fileInput?: HTMLInputElement;
	#unsubscribe: () => void;

	constructor(owner: Owner, args: SectionSignature['Args']) {
		super(owner, args);
		void this.measure();
		this.#unsubscribe = subscribeSettings((ids) => {
			if (
				ids.includes('privacy.rememberInputs') &&
				!this.settings.get('privacy.rememberInputs')
			)
				forgetInputs();
		});
	}

	willDestroy() {
		super.willDestroy();
		this.#unsubscribe();
	}

	async measure(): Promise<void> {
		const usage = await this.settings.usage();
		if (!this.isDestroying) this.usage = usage;
	}

	get total(): string {
		const u = this.usage;
		if (!u) return '';
		return formatBytes(
			u.settings + u.documents + u.other + (u.databases ?? 0),
		);
	}

	get areas(): { name: string; size: string }[] {
		const u = this.usage;
		if (!u) return [];
		const areas = [
			{ name: 'Settings', bytes: u.settings },
			{ name: 'Documents', bytes: u.documents },
			{ name: 'Other', bytes: u.other },
		];
		if (u.databases !== null)
			areas.push({ name: 'Databases', bytes: u.databases });
		return areas.map((a) => ({
			name: a.name,
			size: formatBytes(a.bytes),
		}));
	}

	get confirmTitle(): string {
		return this.confirming ? TITLES[this.confirming] : '';
	}

	get confirmMessage(): string {
		return this.confirming ? MESSAGES[this.confirming] : '';
	}

	get confirmVerb(): string {
		return this.confirming ? VERBS[this.confirming] : '';
	}

	get isModels(): boolean {
		return this.confirming === 'models';
	}

	get confirmDisabled(): boolean {
		return this.isModels && this.models.length === 0;
	}

	get noFavourites(): boolean {
		return this.settings.get('drawer.favourites').length === 0;
	}

	keepInput = modifier((input: HTMLInputElement) => {
		this.fileInput = input;
	});

	export = () =>
		downloadText(
			this.settings.exportJSON(),
			'delphitools-settings.json',
			'application/json',
		);

	pickImport = () => this.fileInput?.click();

	import = async (event: Event) => {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		this.imported = this.settings.importJSON(await file.text());
		if (this.imported.ok) this.args.draft.discard();
		void this.measure();
	};

	openQR = () => (this.showQR = true);
	closeQR = () => (this.showQR = false);

	scan = () => this.panes.open('scanner');

	ask = async (what: Confirm) => {
		if (what === 'models') {
			const sizes = new Map<string, number>();
			for (const entry of await listModelCaches())
				sizes.set(
					entry.model,
					(sizes.get(entry.model) ?? 0) +
						entry.bytes,
				);
			this.models = [...sizes].map(([model, bytes]) => ({
				model,
				bytes,
			}));
		}
		this.confirming = what;
	};

	sized = (bytes: number) => formatBytes(bytes);

	dismiss = () => (this.confirming = undefined);

	confirm = async (close: () => void) => {
		const what = this.confirming;
		close();
		if (what === 'models') await clearModelCaches();
		if (what === 'favourites') {
			this.settings.set('drawer.favourites', []);
			this.args.draft.set('drawer.favourites', []);
		}
		if (what === 'reset') {
			this.settings.reset();
			this.args.draft.discard();
		}
		if (what === 'everything') {
			await this.settings.clearEverything();
			this.args.draft.discard();
		}
		void this.measure();
	};

	<template>
		<SwitchRow
			@draft={{@draft}}
			@id="privacy.rememberInputs"
			@title="Remember inputs"
		/>
		<InfoRow @title="Storage used" @value={{this.total}} />
		{{#each this.areas as |area|}}
			<div class="dt-set-usage">
				<span>{{area.name}}</span>
				<span
					class="dt-set-usage-size"
				>{{area.size}}</span>
			</div>
		{{/each}}
		<ActionRow @title="Export settings" @onClick={{this.export}} />
		<ActionRow
			@title="Import settings"
			@onClick={{this.pickImport}}
		/>
		<input
			type="file"
			accept="application/json,.json"
			aria-label="Import settings"
			hidden
			{{this.keepInput}}
			{{on "change" this.import}}
		/>
		{{#if this.imported}}
			<div class="dt-set-imported" role="status">
				{{#if this.imported.ok}}
					<span>Imported</span>
					{{#if this.imported.dropped.length}}
						<span
							class="dt-set-imported-dropped"
						>Dropped
							{{#each
								this.imported.dropped
								as |id|
							}}
								<code
								>{{id}}</code>
							{{/each}}
						</span>
					{{/if}}
				{{else}}
					<span>{{COPY.notSettings}}</span>
				{{/if}}
			</div>
		{{/if}}
		<ActionRow @title="Settings QR" @onClick={{this.openQR}} />
		<ActionRow @title="Scan settings" @onClick={{this.scan}} />
		<ActionRow
			@title="Clear model caches"
			@onClick={{fn this.ask "models"}}
		/>
		<ActionRow
			@title="Clear favourites"
			@danger={{true}}
			@disabled={{this.noFavourites}}
			@onClick={{fn this.ask "favourites"}}
		/>
		<ActionRow
			@title="Reset settings"
			@danger={{true}}
			@onClick={{fn this.ask "reset"}}
		/>
		<ActionRow
			@title="Clear everything"
			@danger={{true}}
			@onClick={{fn this.ask "everything"}}
		/>
		{{#if this.showQR}}
			<SettingsQR @onClose={{this.closeQR}} />
		{{/if}}
		<CanonDialog
			@open={{if this.confirming true false}}
			@alert={{true}}
			@title={{this.confirmTitle}}
			@message={{this.confirmMessage}}
			@onClose={{this.dismiss}}
			class="dt-set-confirm"
		>
			<:default>
				{{#if this.isModels}}
					{{#each this.models as |m|}}
						<CanonRow @title={{m.model}}>
							<span
								class="dt-set-usage-size"
							>{{this.sized
									m.bytes
								}}</span>
						</CanonRow>
					{{else}}
						<div
							class="dt-set-usage"
						>None</div>
					{{/each}}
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
					@text={{this.confirmVerb}}
					@disabled={{this.confirmDisabled}}
					@onClick={{fn
						this.confirm
						(fn close "confirm")
					}}
				/>
			</:footer>
		</CanonDialog>
	</template>
}
