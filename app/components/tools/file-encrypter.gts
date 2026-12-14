import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import type Owner from '@ember/owner';
import CanonButton from 'delphicanon/components/canon-button';
import CanonCodeBlock from 'delphicanon/components/canon-code-block';
import CanonGrid from 'delphicanon/components/canon-grid';
import CanonHeading from 'delphicanon/components/canon-heading';
import CanonRow from 'delphicanon/components/canon-row';
import CanonRows from 'delphicanon/components/canon-rows';
import CanonSegmented from 'delphicanon/components/canon-segmented';
import CanonSplit from 'delphicanon/components/canon-split';
import CanonStatus from 'delphicanon/components/canon-status';
import CanonSwitch from 'delphicanon/components/canon-switch';
import CanonTextArea from 'delphicanon/components/canon-text-area';
import CanonTextCell from 'delphicanon/components/canon-text-cell';
import type CanonToastService from 'delphicanon/services/canon-toast';
import { IconSvg } from 'delphitools-v2/components/icon';
import InfoButton from 'delphitools-v2/components/info-button';
import { downloadBlob } from 'delphitools-v2/lib/download';
import { downloadIcon, passAlong } from 'delphitools-v2/lib/flow-hooks';
import { formatBytes } from 'delphitools-v2/lib/image-compress';
import { generatePassword, strengthBand } from 'delphitools-v2/lib/password';
import { generateX25519Identity, identityToRecipient } from 'age-encryption';
import filePaste from 'delphitools-v2/modifiers/file-paste';
import { JobProgress } from 'delphitools-v2/components/tools/media/job';
import type { JobOutcome } from 'delphitools-v2/lib/job-notify';
import Slot from 'delphitools-v2/components/tools/media/slot';
import Result from 'delphitools-v2/components/tools/text-tool/result';
import type {
	AgeReply,
	AgeRequest,
} from 'delphitools-v2/components/tools/file-encrypter/age.worker';
import {
	HEAD_BYTES,
	detectMode,
	encryptedWith,
	isIdentityFile,
	keyFile,
	outputName,
	parseIdentities,
	parseRecipients,
	passphraseBits,
	type Failure,
	type Method,
	type Mode,
} from 'delphitools-v2/components/tools/file-encrypter/logic';
import './media/media.css';
import './file-encrypter/file-encrypter.css';

const MODES = ['Encrypt', 'Decrypt'];
const METHODS = ['Passphrase', 'Key'];
const KEY_NAME = 'key.txt';
// key files are a few lines; anything past this is not one
const KEY_LIMIT = 1 << 16;
const TEXT_NAME = 'message.txt';
// larger outputs download without a text view
const TEXT_LIMIT = 1 << 20;
const GENERATED = {
	length: 16,
	lowercase: true,
	uppercase: true,
	digits: true,
	symbols: true,
	excludeAmbiguous: true,
};

const FAILURES: Record<Failure, string> = {
	passphrase: 'Wrong passphrase. Try again?',
	recipients: 'This file was encryptet with a key, not a passphrase',
	key: 'Wrong key. Try another?',
	scrypt: 'This file was encrypted with a passphrase, not a key',
	unreadable: 'This is not a readable agefile',
	read: "Couldn't read this file.",
};

const INFO_STANDARD =
	'This tool uses Age V1: Scrypt is used with passphrases, X25519 for encryption keys, ChaCha20-Poly1305 are being used for the content of files.';
const INFO_ELSEWHERE =
	'To decrypt elsewhere, run "age" on Linux, macOS or any POSIX system';
const INFO_INSTALL = 'age can be found in most package managers;';
const INFO_RAGE =
	"If you prefer Rust, you're wrong, but the rage utility reads the same files and responds to the same commands:";
const ARMOUR_INFO =
	'Armour writes the encrypted file as plain text to copy into an email or chat. This makes the file about 33% larger.';
// each paragraph with its commands; the labels are shell comments, so a copied block runs
const INFO_GROUPS = [
	{ text: INFO_STANDARD },
	{
		text: INFO_ELSEWHERE,
		code: [
			'# passphrase',
			'age -d -o out file.age',
			'# key',
			'age -d -i key.txt -o out file.age',
		].join('\n'),
	},
	{
		text: INFO_INSTALL,
		code: [
			'# macOS',
			'brew install age',
			'# Debian, Ubuntu',
			'sudo apt install age',
			'# Fedora',
			'sudo dnf install age',
			'# Arch',
			'sudo pacman -S age',
		].join('\n'),
	},
	{
		text: INFO_RAGE,
		code: [
			'cargo install rage',
			'rage -d -i key.txt -o out file.age',
		].join('\n'),
	},
];

const Lock = <template><IconSvg @name="lock" /></template>;
const Unlock = <template><IconSvg @name="lock-open" /></template>;
const Eye = <template><IconSvg @name="eye" /></template>;
const EyeOff = <template><IconSvg @name="eye-off" /></template>;
const Refresh = <template><IconSvg @name="refresh-cw" /></template>;
const Copy = <template><IconSvg @name="copy" /></template>;
const Trash = <template><IconSvg @name="trash-2" /></template>;
const KeyIcon = <template><IconSvg @name="key-round" /></template>;
const Save = <template><IconSvg @name={{(downloadIcon)}} /></template>;

interface Output {
	name: string;
	blob?: Blob;
	text?: string;
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export default class FileEncrypter extends Component {
	@service('canon-toast') declare toast: CanonToastService;

	@tracked mode: Mode = 'encrypt';
	@tracked text = '';
	@tracked file: File | null = null;
	@tracked passphrase = '';
	@tracked method: Method = 'passphrase';
	@tracked recipients = '';
	@tracked identities = '';
	@tracked newKey: string | null = null;
	@tracked reveal = false;
	@tracked revealKeys = false;
	@tracked armour = true;
	@tracked busy = false;
	@tracked progress?: number;
	@tracked failure?: Failure;
	@tracked output: Output | null = null;
	@tracked outcome: JobOutcome = 'cancelled';
	@tracked over = false;

	#worker?: Worker;
	#detected?: Mode;
	#detectedMethod?: Method;
	#load = 0;

	constructor(owner: Owner, args: object) {
		super(owner, args);
		const query = new URLSearchParams(window.location.search);
		this.passphrase = query.get('fePass') ?? '';
		this.setText(query.get('feText') ?? '');
	}

	willDestroy() {
		super.willDestroy();
		this.#worker?.terminate();
	}

	get modes() {
		return MODES;
	}

	get methods() {
		return METHODS;
	}

	get methodIndex() {
		return this.keying ? 1 : 0;
	}

	get keying() {
		return this.method === 'key';
	}

	get modeIndex() {
		return this.mode === 'decrypt' ? 1 : 0;
	}

	get encrypting() {
		return this.mode === 'encrypt';
	}

	get armouring() {
		return this.encrypting && !this.file && this.armour;
	}

	get fileDetail() {
		return this.file ? formatBytes(this.file.size) : '';
	}

	get strength() {
		if (!this.passphrase) return '';
		const bits = passphraseBits(this.passphrase);
		return `${strengthBand(bits)} · ${Math.round(bits)} bits`;
	}

	@cached
	get keys() {
		return this.encrypting
			? parseRecipients(this.recipients)
			: parseIdentities(this.identities);
	}

	get invalidText() {
		const { invalid } = this.keys;
		if (!invalid.length) return '';
		return `Invalid ${invalid.length > 1 ? 'lines' : 'line'} ${invalid.join(', ')}`;
	}

	get ready() {
		const keyed = this.keying
			? this.keys.keys.length > 0 && !this.keys.invalid.length
			: !!this.passphrase;
		return keyed && (!!this.file || !!this.text);
	}

	get failureText() {
		return this.failure ? FAILURES[this.failure] : '';
	}

	get outputDetail() {
		return this.output?.blob
			? formatBytes(this.output.blob.size)
			: '';
	}

	get downloadText() {
		return passAlong('Download');
	}

	get sourceName() {
		if (this.file) return this.file.name;
		return this.encrypting ? TEXT_NAME : `${TEXT_NAME}.age`;
	}

	#reset() {
		this.cancel();
		this.failure = undefined;
		this.output = null;
	}

	// a new detection wins; the same one again keeps a manual switch
	#detect(head: Uint8Array) {
		const mode = detectMode(head);
		if (mode !== this.#detected) {
			this.#detected = mode;
			this.mode = mode;
		}
		const method = encryptedWith(head);
		if (method && method !== this.#detectedMethod) {
			this.#detectedMethod = method;
			this.method = method;
		}
	}

	setText = (text: string) => {
		this.#reset();
		this.text = text;
		this.#detect(
			new TextEncoder().encode(text.slice(0, HEAD_BYTES)),
		);
	};

	load = (file: File) => void this.#loadFile(file);

	async #loadFile(file: File) {
		const load = ++this.#load;
		let head: Uint8Array;
		try {
			head = new Uint8Array(
				// room for the comment lines above a secret key
				await file
					.slice(0, HEAD_BYTES * 8)
					.arrayBuffer(),
			);
		} catch {
			if (load !== this.#load || this.isDestroying) return;
			this.#reset();
			this.file = null;
			this.failure = 'read';
			return;
		}
		if (load !== this.#load || this.isDestroying) return;
		if (this.keying && !this.encrypting && isIdentityFile(head)) {
			this.loadKey(file);
			return;
		}
		this.#reset();
		this.file = file;
		this.#detected = undefined;
		this.#detectedMethod = undefined;
		this.#detect(head);
	}

	loadKey = (file: File) =>
		void file
			.slice(0, KEY_LIMIT)
			.text()
			.then(
				(text) =>
					!this.isDestroying &&
					this.setIdentities(text),
				() => {
					if (this.isDestroying) return;
					this.#reset();
					this.failure = 'read';
				},
			);

	clearFile = () => {
		this.#load++;
		this.#reset();
		this.file = null;
		this.#detected = undefined;
		this.#detectedMethod = undefined;
		this.setText(this.text);
	};

	setMode = (index: number) => {
		this.#reset();
		this.mode = index === 1 ? 'decrypt' : 'encrypt';
	};

	setMethod = (index: number) => {
		this.#reset();
		this.method = index === 1 ? 'key' : 'passphrase';
	};

	setPassphrase = (value: string) => {
		this.#reset();
		this.passphrase = value;
	};

	setRecipients = (value: string) => {
		this.#reset();
		this.recipients = value;
	};

	setIdentities = (value: string) => {
		this.#reset();
		this.identities = value;
	};

	generateKey = async () => {
		const identity = await generateX25519Identity();
		const recipient = await identityToRecipient(identity);
		if (this.isDestroying) return;
		const file = keyFile(identity, recipient, new Date());
		this.newKey = file;
		const list = this.recipients.trimEnd();
		this.setRecipients(list ? `${list}\n${recipient}` : recipient);
		// ready to decrypt what this key opens
		this.identities = file;
	};

	saveKey = () => {
		if (this.newKey)
			downloadBlob(
				new Blob([this.newKey], { type: 'text/plain' }),
				KEY_NAME,
			);
	};

	copyKey = () => void this.toast.copy(this.newKey ?? '');

	toggleReveal = () => (this.reveal = !this.reveal);

	toggleRevealKeys = () => (this.revealKeys = !this.revealKeys);

	generate = () => {
		this.setPassphrase(generatePassword(GENERATED));
		this.reveal = true;
	};

	copyPassphrase = () => void this.toast.copy(this.passphrase);

	setArmour = (on: boolean) => {
		this.#reset();
		this.armour = on;
	};

	enter = (event: DragEvent) => {
		if (!event.dataTransfer?.types.includes('Files')) return;
		event.preventDefault();
		this.over = true;
	};

	leave = (event: DragEvent) => {
		const root = event.currentTarget as Element;
		if (!root.contains(event.relatedTarget as Node | null))
			this.over = false;
	};

	drop = (event: DragEvent) => {
		this.over = false;
		const file = event.dataTransfer?.files[0];
		if (!file) return;
		event.preventDefault();
		this.load(file);
	};

	run = () => {
		this.#reset();
		const mode = this.mode;
		const name = outputName(this.sourceName, mode);
		const worker = (this.#worker ??= new Worker(
			new URL(
				'./file-encrypter/age.worker.ts',
				import.meta.url,
			),
			{ type: 'module' },
		));
		worker.onmessage = ({ data }: MessageEvent<AgeReply>) => {
			if (data.kind === 'progress') {
				this.progress = data.share;
				return;
			}
			this.outcome =
				data.kind === 'failed' ? 'failed' : 'done';
			this.busy = false;
			this.progress = undefined;
			if (data.kind === 'failed') this.failure = data.failure;
			else if (data.kind === 'text')
				this.output = { name, text: data.text };
			else void this.#show(data.blob, name, mode);
		};
		worker.onerror = (event) => {
			event.preventDefault();
			this.cancel();
			this.failure = 'read';
			this.outcome = 'failed';
		};
		this.outcome = 'cancelled';
		this.busy = true;
		const request: AgeRequest = {
			mode,
			method: this.method,
			input: this.file ?? new Blob([this.text]),
			passphrase: this.passphrase,
			keys: this.keys.keys,
			armour: this.armouring,
		};
		worker.postMessage(request);
	};

	async #show(blob: Blob, name: string, mode: Mode) {
		let text: string | undefined;
		if (mode === 'decrypt' && blob.size <= TEXT_LIMIT) {
			try {
				text = utf8.decode(await blob.arrayBuffer());
			} catch {}
		}
		if (!this.isDestroying) this.output = { name, blob, text };
	}

	cancel = () => {
		if (!this.busy) return;
		this.#worker?.terminate();
		this.#worker = undefined;
		this.busy = false;
		this.progress = undefined;
	};

	save = () => {
		if (this.output?.blob)
			downloadBlob(this.output.blob, this.output.name);
	};

	<template>
		<CanonSplit
			class="file-encrypter"
			{{filePaste this.load}}
			{{on "dragover" this.enter}}
			{{on "dragleave" this.leave}}
			{{on "drop" this.drop}}
		>
			<:sidebar>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Mode" />
					<CanonSegmented
						class="fe-mode"
						aria-label="Mode"
						@items={{this.modes}}
						@selected={{this.modeIndex}}
						@onChange={{this.setMode}}
					/>
					<CanonSegmented
						class="fe-method"
						aria-label="Method"
						@items={{this.methods}}
						@selected={{this.methodIndex}}
						@onChange={{this.setMethod}}
					/>
					{{#if this.keying}}
						{{#if this.encrypting}}
							<CanonHeading
								@text="Recipients"
							/>
							<CanonTextArea
								class="fe-keys fe-recipients"
								aria-label="Recipients"
								spellcheck="false"
								@height={{96}}
								@value={{this.recipients}}
								@placeholder="age1…"
								@onChange={{this.setRecipients}}
							/>
							<CanonGrid>
								<CanonButton
									class="fe-new-key"
									@text="New key"
									@icon={{KeyIcon}}
									@onClick={{this.generateKey}}
								/>
								{{#if
									this.newKey
								}}
									<CanonButton
										class="fe-save-key"
										@text="Save key"
										@icon={{Save}}
										@onClick={{this.saveKey}}
									/>
									<CanonButton
										class="fe-copy-key"
										@text="Copy key"
										@icon={{Copy}}
										@onClick={{this.copyKey}}
									/>
								{{/if}}
							</CanonGrid>
						{{else}}
							<CanonHeading
								@text="Secret keys"
							/>
							<CanonTextArea
								class="fe-keys fe-identities
									{{unless
										this.revealKeys
										'fe-masked'
									}}"
								aria-label="Secret keys"
								spellcheck="false"
								@height={{96}}
								@value={{this.identities}}
								@placeholder="AGE-SECRET-KEY-1…"
								@onChange={{this.setIdentities}}
							/>
							<CanonGrid>
								<CanonButton
									class="fe-reveal-keys"
									@text={{if
										this.revealKeys
										"Hide"
										"Show"
									}}
									@icon={{if
										this.revealKeys
										EyeOff
										Eye
									}}
									@onClick={{this.toggleRevealKeys}}
								/>
							</CanonGrid>
							<Slot
								class="fe-key-slot"
								@row={{true}}
								@prompt="Key file"
								@icon="key-round"
								@accept="*/*"
								@onFile={{this.loadKey}}
							/>
						{{/if}}
						{{#if this.invalidText}}
							<CanonStatus
								class="fe-invalid"
								@text={{this.invalidText}}
								@tone="warn"
								@row={{true}}
							/>
						{{/if}}
					{{else}}
						<CanonRow
							@title="Passphrase"
							@form="flush"
							as |titleId|
						>
							<CanonTextCell
								class="fe-pass"
								type={{if
									this.reveal
									"text"
									"password"
								}}
								autocomplete="off"
								autocapitalize="off"
								spellcheck="false"
								aria-labelledby={{titleId}}
								@value={{this.passphrase}}
								@onChange={{this.setPassphrase}}
							/>
						</CanonRow>
						<CanonGrid>
							<CanonButton
								class="fe-reveal"
								@text={{if
									this.reveal
									"Hide"
									"Show"
								}}
								@icon={{if
									this.reveal
									EyeOff
									Eye
								}}
								@onClick={{this.toggleReveal}}
							/>
							{{#if this.encrypting}}
								<CanonButton
									class="fe-generate"
									@text="Generate"
									@icon={{Refresh}}
									@onClick={{this.generate}}
								/>
								<CanonButton
									class="fe-copy-pass"
									@text="Copy"
									@icon={{Copy}}
									@disabled={{if
										this.passphrase
										false
										true
									}}
									@onClick={{this.copyPassphrase}}
								/>
							{{/if}}
						</CanonGrid>
						{{#if this.encrypting}}
							{{#if this.strength}}
								<CanonRow
									class="fe-strength"
									@title="Strength"
									@detail={{this.strength}}
								/>
							{{/if}}
						{{/if}}
					{{/if}}
					{{#if this.encrypting}}
						{{#unless this.file}}
							<CanonRow
								class="fe-armour-row"
								@title="ASCII armour"
								as |titleId|
							>
								<InfoButton
									class="fe-armour-info"
									@title="ASCII armour"
									@text={{ARMOUR_INFO}}
								/>
								<CanonSwitch
									class="fe-armour"
									@on={{this.armour}}
									@onChange={{this.setArmour}}
									aria-labelledby={{titleId}}
								/>
							</CanonRow>
						{{/unless}}
					{{/if}}
					{{#if this.busy}}
						<JobProgress
							@progress={{this.progress}}
							@outcome={{this.outcome}}
							@onCancel={{this.cancel}}
						/>
					{{else}}
						<CanonButton
							class="fe-run"
							@kind="primary"
							@text={{if
								this.encrypting
								"Encrypt"
								"Decrypt"
							}}
							@icon={{if
								this.encrypting
								Lock
								Unlock
							}}
							@iconStyle="oversized"
							@disabled={{if
								this.ready
								false
								true
							}}
							@onClick={{this.run}}
						/>
					{{/if}}
					{{#if this.failure}}
						<CanonStatus
							class="fe-error"
							@text={{this.failureText}}
							@tone="warn"
							@row={{true}}
							role="alert"
						/>
					{{/if}}
				</CanonRows>
			</:sidebar>
			<:main>
				<CanonRows @framed={{true}}>
					<CanonHeading @text="Input" />
					{{#if this.file}}
						<CanonRow
							class="fe-file"
							@title={{this.file.name}}
							@detail={{this.fileDetail}}
							@form="flush"
						>
							<CanonButton
								@kind="cell"
								@text="Clear"
								@icon={{Trash}}
								@onClick={{this.clearFile}}
							/>
						</CanonRow>
					{{else}}
						<CanonTextArea
							class="fe-text"
							aria-label="Text"
							@value={{this.text}}
							@placeholder="Type or paste"
							@onChange={{this.setText}}
						/>
						<Slot
							class="fe-slot"
							@row={{true}}
							@prompt="Drop a file"
							@icon="upload"
							@accept="*/*"
							@over={{this.over}}
							@onFile={{this.load}}
						/>
					{{/if}}
				</CanonRows>
				{{#if this.output.text}}
					<Result
						class="fe-result"
						@heading="Output"
						@text={{this.output.text}}
						@fileName={{this.output.name}}
					/>
				{{else if this.output}}
					<CanonRows @framed={{true}}>
						<CanonHeading @text="Output" />
						<CanonRow
							class="fe-output"
							@title={{this.output.name}}
							@detail={{this.outputDetail}}
						/>
						<CanonButton
							class="fe-save"
							@kind="primary"
							@text={{this.downloadText}}
							@icon={{Save}}
							@iconStyle="oversized"
							@onClick={{this.save}}
						/>
					</CanonRows>
				{{/if}}
				<CanonRows class="fe-info" @framed={{true}}>
					<CanonHeading @text="About" />
					{{#each INFO_GROUPS as |group|}}
						<div class="fe-info-group">
							<p
								class="fe-info-text"
							>{{group.text}}</p>
							{{#if group.code}}
								<CanonCodeBlock
									class="fe-info-code"
									@code={{group.code}}
								/>
							{{/if}}
						</div>
					{{/each}}
				</CanonRows>
			</:main>
		</CanonSplit>
	</template>
}
