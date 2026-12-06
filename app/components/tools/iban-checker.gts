import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import type Owner from '@ember/owner';
import { service } from '@ember/service';
import CanonButton from 'delphicanon/components/canon-button';
import CanonCanvas from 'delphicanon/components/canon-canvas';
import CanonEmptyRow from 'delphicanon/components/canon-empty-row';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonRow from 'delphicanon/components/canon-row';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSplit from 'delphicanon/components/canon-split';
import CanonStatus from 'delphicanon/components/canon-status';
import CanonTiles from 'delphicanon/components/canon-tiles';
import type CanonToastService from 'delphicanon/services/canon-toast';
import { IconSvg } from 'delphitools-v2/components/icon';
import {
	LOOKUP_COUNTRY,
	banks,
	bicReport,
	byBic,
	electronic,
	ibanReport,
	kindOf,
	search,
	type Bank,
	type PartKind,
} from 'delphitools-v2/components/tools/iban-checker/anatomy';
import Picture from 'delphitools-v2/components/tools/iban-checker/picture';
import './iban-checker/iban-checker.css';

const dash = '—';
const SHOWN = 50;
const CopyIcon = <template><IconSvg @name="copy" /></template>;

export default class IbanCheckerTool extends Component {
	@service('canon-toast') declare toast: CanonToastService;
	@tracked text = '';
	@tracked pictureHeight?: number;
	@tracked table: Bank[] | null = null;
	@tracked tableFailed = false;

	constructor(owner: Owner, args: object) {
		super(owner, args);
		this.text =
			new URLSearchParams(window.location.search).get(
				'ibText',
			) ?? '';
		this.want();
	}

	@cached
	get kind() {
		return kindOf(this.text);
	}

	@cached
	get iban() {
		return this.kind === 'iban' ? ibanReport(this.text) : undefined;
	}

	/** names parsing as BICs */
	@cached
	get named(): Bank[] {
		const { kind, lookup } = this;
		if (kind !== 'bic' || !lookup) return [];
		if (byBic(lookup, electronic(this.text)).length) return [];
		return search(lookup, this.text);
	}

	@cached
	get bic() {
		return this.kind === 'bic' && !this.named.length
			? bicReport(this.text)
			: undefined;
	}

	get wanted() {
		return (
			this.kind === 'search' ||
			this.kind === 'bic' ||
			this.iban?.country === LOOKUP_COUNTRY
		);
	}

	get lookup(): Bank[] | null {
		return this.wanted ? this.table : null;
	}

	want() {
		if (!this.wanted || this.table || this.tableFailed) return;
		void banks().then(
			(all) => (this.table = all),
			() => (this.tableFailed = true),
		);
	}

	get parts() {
		return this.iban?.parts ?? this.bic?.parts ?? [];
	}

	get failed(): PartKind[] {
		const { iban, bic } = this;
		if (bic && !bic.valid)
			return ['bank', 'country', 'other', 'branch'];
		if (!iban || iban.valid) return [];
		const kinds: PartKind[] = [];
		if (!iban.known) kinds.push('country');
		if (iban.check !== iban.expectedCheck) kinds.push('check');
		if (iban.length !== iban.expectedLength)
			kinds.push('bank', 'branch', 'account', 'other');
		return kinds;
	}

	get status() {
		const report = this.report;
		if (!report) return undefined;
		return report.valid
			? { text: 'Valid', ok: true }
			: { text: report.errors[0] ?? 'Invalid', ok: false };
	}

	get ibanTiles() {
		const iban = this.iban;
		if (!iban) return [];
		const check =
			iban.expectedCheck && iban.check !== iban.expectedCheck
				? `${iban.check} → ${iban.expectedCheck}`
				: iban.check || dash;
		return [
			{
				label: 'Country',
				value: iban.known
					? `${iban.countryName} · ${iban.country}`
					: iban.country,
			},
			{ label: 'Check digits', value: check },
			{
				label: 'Length',
				value: iban.expectedLength
					? `${iban.length} / ${iban.expectedLength}`
					: String(iban.length),
			},
			{ label: 'SEPA', value: iban.sepa ? 'Yes' : 'No' },
		];
	}

	get report() {
		return this.iban ?? this.bic;
	}

	get tiles() {
		return this.iban ? this.ibanTiles : this.bicTiles;
	}

	@cached
	get ibanFound() {
		const { iban, lookup } = this;
		return lookup?.find(([code]) => code === iban?.bank);
	}

	get ibanBic() {
		return this.ibanFound?.[1];
	}

	get ibanBicReport() {
		const bic = this.ibanBic;
		return this.iban?.valid && bic ? bicReport(bic) : undefined;
	}

	get ibanBank() {
		const { iban, lookup, ibanFound: found } = this;
		if (!iban || iban.country !== LOOKUP_COUNTRY || !iban.bank)
			return undefined;
		const value = (field?: string) =>
			lookup ? field || dash : '…';
		return [
			{ label: 'Bank code', value: iban.bank },
			{ label: 'BIC', value: value(found?.[1]) },
			{ label: 'Bank', value: value(found?.[2]) },
			{ label: 'Town', value: value(found?.[3]) },
		];
	}

	get formats() {
		const { iban, bic, ibanBic } = this;
		if (iban)
			return [
				{ title: 'Electronic', value: iban.iban },
				{ title: 'Print', value: iban.print },
				...(ibanBic
					? [{ title: 'BIC', value: ibanBic }]
					: []),
			];
		return bic?.valid ? [{ title: 'BIC', value: bic.bic }] : [];
	}

	get bicTiles() {
		const bic = this.bic;
		if (!bic) return [];
		return [
			{ label: 'Bank', value: bic.bank },
			{
				label: 'Country',
				value: `${bic.countryName} · ${bic.country}`,
			},
			{
				label: 'Location',
				value: bic.test
					? `${bic.location} · Test`
					: bic.location,
			},
			{
				label: 'Branch',
				value:
					bic.branch === 'XXX'
						? 'XXX · Head office'
						: bic.branch,
			},
		];
	}

	@cached
	get found(): Bank[] {
		const { lookup, bic } = this;
		if (!lookup) return [];
		return bic ? byBic(lookup, bic.bic) : search(lookup, this.text);
	}

	get rows() {
		return this.found
			.slice(0, SHOWN)
			.map(([code, b, name, city]) => ({
				code,
				title: name,
				detail: `${code} · ${b || dash} · ${city}`,
			}));
	}

	get more() {
		const more = this.found.length - SHOWN;
		return more > 0 ? `+${more}` : '';
	}

	get listed() {
		return (
			this.kind === 'search' ||
			this.named.length > 0 ||
			this.bic?.country === LOOKUP_COUNTRY
		);
	}

	setText = (text: string) => {
		this.text = text;
		this.want();
	};

	copy = (text: string) => void this.toast.copy(text);

	measured = (height: number) => {
		if (height + 2 !== this.pictureHeight)
			this.pictureHeight = height + 2;
	};

	<template>
		<CanonSplit
			class="iban-checker"
			@halves={{true}}
			@collapsesTo={{150}}
		>
			<:sidebar>
				<CanonCanvas @height={{this.pictureHeight}}>
					<Picture
						@text={{this.text}}
						@parts={{this.parts}}
						@failed={{this.failed}}
						@status={{this.status}}
						@bic={{this.ibanBicReport}}
						@onInput={{this.setText}}
						@onHeight={{this.measured}}
					/>
				</CanonCanvas>
			</:sidebar>
			<:main>
				<CanonRows @framed={{true}}>
					{{#if this.report}}
						<CanonTiles
							@items={{this.tiles}}
						/>
						{{#each
							this.report.errors
							as |error|
						}}
							<CanonStatus
								@text={{error}}
								@tone="warn"
								@row={{true}}
							/>
						{{/each}}
						{{#if this.ibanBank}}
							<CanonHeading
								@text="Bank"
							/>
							<CanonTiles
								@items={{this.ibanBank}}
							/>
						{{/if}}
						{{#if this.iban}}
							<CanonHeading
								@text="Formats"
							/>
						{{/if}}
						{{#each
							this.formats
							as |format|
						}}
							<CanonRow
								class="ib-format"
								@title={{format.title}}
								@detail={{format.value}}
							>
								<CanonButton
									@kind="cell"
									@label="Copy"
									@icon={{CopyIcon}}
									@onClick={{fn
										this.copy
										format.value
									}}
								/>
							</CanonRow>
						{{/each}}
					{{else}}{{#unless this.listed}}
							<CanonEmptyRow
								@text="Paste an IBAN"
							/>
						{{/unless}}{{/if}}
					{{#if this.listed}}
						{{#if this.lookup}}
							<CanonHeading
								@text="Banks"
							/>
							{{#each
								this.rows
								key="code"
								as |row|
							}}
								<CanonRow
									class="ib-bank"
									@title={{row.title}}
									@detail={{row.detail}}
								/>
							{{else}}
								<CanonStatus
									@text="No matches"
									@tone="muted"
									@row={{true}}
								/>
							{{/each}}
							{{#if this.more}}
								<CanonStatus
									@text={{this.more}}
									@tone="muted"
									@row={{true}}
								/>
							{{/if}}
						{{else if this.tableFailed}}
							<CanonStatus
								@text="Table unavailable"
								@tone="warn"
								@row={{true}}
							/>
						{{/if}}
					{{/if}}
				</CanonRows>
			</:main>
		</CanonSplit>
	</template>
}
