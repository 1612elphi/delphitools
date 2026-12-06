import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import type Owner from '@ember/owner';
import { modifier } from 'ember-modifier';
import CanonCanvas from 'delphicanon/components/canon-canvas';
import CanonEmptyRow from 'delphicanon/components/canon-empty-row';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSplit from 'delphicanon/components/canon-split';
import CanonStatus from 'delphicanon/components/canon-status';
import CanonTiles, { type CanonTile } from 'delphicanon/components/canon-tiles';
import CanonValueLine from 'delphicanon/components/canon-value-line';
import Drop from 'delphitools-v2/components/tools/media/drop';
import { STATE_WORDS } from 'delphitools-v2/components/tools/jwt-decoder/anatomy';
import { formatAbsolute } from 'delphitools-v2/lib/jwt';
import filePaste from 'delphitools-v2/modifiers/file-paste';
import { ACCEPT, ROLE_WORDS, cards } from './cert-decoder/card';
import Picture from './cert-decoder/picture';
import { marks, remaining } from './cert-decoder/view';
import {
	decodeDer,
	fileText,
	fingerprints,
	readInput,
	type X509,
} from './cert-decoder/x509';
import { fromBase64 } from './cert-decoder/der';
import './cert-decoder/cert-decoder.css';

interface Prints {
	sha1: string;
	sha256: string;
}

const TIMING_LABELS = {
	valid: 'Expires in',
	expired: 'Expired for',
	early: 'Starts in',
};

/** Sections rendered per frame, so a CA bundle never blocks. */
const STEP = 8;

const editable = (target: EventTarget | null) =>
	target instanceof HTMLElement &&
	(target.isContentEditable || target.matches('input, textarea, select'));

const date = (d?: Date) => (d ? formatAbsolute(d) : null);

interface Row {
	label: string;
	value?: string | null;
	mono?: boolean;
}

interface Detail {
	lines: Row[];
	names: Row[];
	extensions: Row[];
}

interface Section extends Detail {
	failed: false;
	heading: string;
	tiles?: CanonTile[];
	match?: { text: string; tone: 'ok' | 'warn' };
	prints: Row[];
}

function detailOf(cert: X509): Detail {
	return {
		lines: [
			{ label: 'Subject', value: cert.subject },
			...(cert.kind === 'certificate'
				? [
						{
							label: 'Issuer',
							value: cert.issuer,
						},
						{
							label: 'Serial',
							value: cert.serial,
							mono: true,
						},
						{
							label: 'Not before',
							value: date(
								cert.notBefore,
							),
						},
						{
							label: 'Not after',
							value: date(
								cert.notAfter,
							),
						},
					]
				: []),
			{ label: 'Public key', value: cert.key },
			{ label: 'Signature', value: cert.signature },
		],
		names: cert.names,
		extensions: cert.extensions.map((e) => ({
			label: e.critical ? `${e.name} · critical` : e.name,
			value: e.values.join(', '),
		})),
	};
}

export default class CertDecoderTool extends Component {
	@tracked text = '';
	@tracked now = new Date();
	@tracked prints = new Map<Uint8Array, Prints>();
	@tracked pictureHeight?: number;
	@tracked limit = STEP;

	drop = new Drop(ACCEPT, (file) => void this.readFile(file));
	#run = 0;
	#frame = 0;
	#clock = setInterval(() => (this.now = new Date()), 30_000);
	#decoded = new Map<string, X509>();
	#length = 0;
	// one object per certificate while nothing it shows changes, so a keystroke elsewhere leaves its rows alone
	#sections = new WeakMap<X509, { key: string; section: Section }>();

	constructor(owner: Owner, args: object) {
		super(owner, args);
		const pem = new URLSearchParams(window.location.search).get(
			'certPem',
		);
		if (pem) this.setText(pem);
	}

	willDestroy() {
		super.willDestroy();
		clearInterval(this.#clock);
		cancelAnimationFrame(this.#frame);
	}

	decode = (base64: string) => {
		let cert = this.#decoded.get(base64);
		if (!cert) {
			cert = decodeDer(fromBase64(base64));
			// shortcut: kept until 1000 entries, then dropped whole; an LRU if editing sessions get longer
			if (this.#decoded.size > 1000) this.#decoded.clear();
			this.#decoded.set(base64, cert);
		}
		return cert;
	};

	@cached
	get blocks() {
		return readInput(this.text, this.decode);
	}

	get runs() {
		return marks(this.text, this.blocks);
	}

	get cards() {
		return cards(this.blocks, this.now);
	}

	get sections() {
		return this.cards.slice(0, this.limit).map((card) => {
			const { block } = card;
			if (!block.cert)
				return {
					failed: true as const,
					error: block.error,
				};
			const { cert } = block;
			const timing = card.validity;
			const prints = this.prints.get(cert.der);
			const heading = `${ROLE_WORDS[card.role!]} · ${card.name}`;
			const left =
				timing && remaining(timing.seconds).join(' ');
			const key = `${heading}|${timing?.state}|${left}|${timing?.used.toFixed(3)}|${card.link}|${!!prints}`;
			const known = this.#sections.get(cert);
			if (known?.key === key) return known.section;
			const section: Section = {
				failed: false,
				heading,
				tiles: timing && [
					{
						label: 'Status',
						value: STATE_WORDS[
							timing.state
						],
					},
					{
						label: TIMING_LABELS[
							timing.state
						],
						value: left!,
						level: timing.used,
					},
				],
				match:
					card.link === undefined
						? undefined
						: card.link
							? {
									text: 'Issuer matches',
									tone: 'ok',
								}
							: {
									text: 'Issuer differs',
									tone: 'warn',
								},
				...detailOf(cert),
				prints: [
					{
						label: 'SHA-1',
						value: prints?.sha1 ?? null,
					},
					{
						label: 'SHA-256',
						value: prints?.sha256 ?? null,
					},
				],
			};
			// eslint-disable-next-line ember/no-side-effects -- a memo, not state
			this.#sections.set(cert, { key, section });
			return section;
		});
	}

	setText = (text: string) => {
		// a paste, a file or Clear starts the sections over; typing keeps them
		if (Math.abs(text.length - this.#length) > 1000)
			this.limit = STEP;
		this.#length = text.length;
		this.text = text;
		this.now = new Date();
		this.#reveal();
		void this.#digest();
	};

	#reveal() {
		cancelAnimationFrame(this.#frame);
		const grow = () => {
			if (this.limit >= this.blocks.length) return;
			this.limit += STEP;
			this.#frame = requestAnimationFrame(grow);
		};
		this.#frame = requestAnimationFrame(grow);
	}

	async #digest() {
		const run = ++this.#run;
		const ders = this.blocks.flatMap((b) =>
			b.cert ? [b.cert.der] : [],
		);
		const entries = await Promise.all(
			ders.map(
				async (der) =>
					[der, await fingerprints(der)] as const,
			),
		);
		if (run === this.#run && !this.isDestroying)
			this.prints = new Map(entries);
	}

	readFile = async (file: File) => {
		const bytes = new Uint8Array(await file.arrayBuffer());
		if (!this.isDestroying) this.setText(fileText(bytes));
	};

	pasteText = modifier(() => {
		const paste = (event: ClipboardEvent) => {
			if (
				editable(event.target) ||
				event.clipboardData?.files.length
			)
				return;
			const text =
				event.clipboardData?.getData('text/plain') ??
				'';
			if (!text.includes('-----BEGIN')) return;
			event.preventDefault();
			this.setText(text);
		};
		document.addEventListener('paste', paste);
		return () => document.removeEventListener('paste', paste);
	});

	measured = (height: number) => {
		if (height + 2 !== this.pictureHeight)
			this.pictureHeight = height + 2;
	};

	<template>
		<CanonSplit
			class="cert-decoder"
			@halves={{true}}
			@collapsesTo={{150}}
			{{filePaste this.readFile accept=ACCEPT}}
			{{this.pasteText}}
			{{on "dragover" this.drop.enter}}
			{{on "dragleave" this.drop.leave}}
			{{on "drop" this.drop.drop}}
		>
			<:sidebar>
				<CanonCanvas @height={{this.pictureHeight}}>
					<Picture
						@text={{this.text}}
						@runs={{this.runs}}
						@cards={{this.cards}}
						@over={{this.drop.over}}
						@onInput={{this.setText}}
						@onFile={{this.readFile}}
						@onHeight={{this.measured}}
					/>
				</CanonCanvas>
			</:sidebar>
			<:main>
				<CanonRows @framed={{true}}>
					{{#each
						this.sections key="@index"
						as |section|
					}}
						{{#if section.failed}}
							<CanonStatus
								@text={{section.error}}
								@tone="warn"
								@row={{true}}
							/>
						{{else}}
							<div
								class="cert-section"
							>
								<CanonHeading
									@text={{section.heading}}
								/>
								{{#if
									section.tiles
								}}
									<CanonTiles
										@items={{section.tiles}}
									/>
								{{/if}}
								{{#each
									section.lines
									key="@index"
									as |line|
								}}
									<CanonValueLine
										class={{if
											line.mono
											"cert-mono"
										}}
										@label={{line.label}}
										@value={{line.value}}
										@layout="above"
										@wraps={{true}}
									/>
								{{/each}}
								{{#if
									section.names.length
								}}
									<CanonHeading
										@text="Alternative names"
									/>
									{{#each
										section.names
										key="@index"
										as |line|
									}}
										<CanonValueLine
											@label={{line.label}}
											@value={{line.value}}
											@layout="wrapping"
										/>
									{{/each}}
								{{/if}}
								{{#if
									section.extensions.length
								}}
									<CanonHeading
										@text="Extensions"
									/>
									{{#each
										section.extensions
										key="@index"
										as |line|
									}}
										<CanonValueLine
											@label={{line.label}}
											@value={{line.value}}
											@layout="above"
											@wraps={{true}}
										/>
									{{/each}}
								{{/if}}
								<CanonHeading
									@text="Fingerprints"
								/>
								{{#each
									section.prints
									key="@index"
									as |line|
								}}
									<CanonValueLine
										class="cert-mono"
										@label={{line.label}}
										@value={{line.value}}
										@layout="above"
										@wraps={{true}}
									/>
								{{/each}}
								{{#if
									section.match
								}}
									<CanonStatus
										class="cert-match"
										@text={{section.match.text}}
										@tone={{section.match.tone}}
										@row={{true}}
									/>
								{{/if}}
							</div>
						{{/if}}
					{{else}}
						<CanonEmptyRow
							@text="Paste a certificate"
						/>
					{{/each}}
				</CanonRows>
			</:main>
		</CanonSplit>
	</template>
}
