import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { service } from '@ember/service';
import type Owner from '@ember/owner';
import CanonButton from 'delphicanon/components/canon-button';
import CanonDialog from 'delphicanon/components/canon-dialog';
import {
	encodeSettingsQR,
	type SettingsQR as Encoded,
} from 'delphitools-v2/lib/settings-qr';
import type SettingsService from 'delphitools-v2/services/settings';
import './settings-qr.css';

// ISO/IEC 18004 quiet zone: four modules
const QUIET = 4;

/** one path of unit squares, offset by the quiet zone */
export function modulePath(matrix: boolean[][]): string {
	let d = '';
	matrix.forEach((row, y) =>
		row.forEach((dark, x) => {
			if (dark) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
		}),
	);
	return d;
}

const COPY = {
	// ∑CG: shown in place of the settings QR when the settings do not fit in the largest QR code
	//   spec: ≤ 90 chars, says the settings are too large for a QR code and points at Export settings instead, plain
	//   sample: "These settings are too large for one QR code. Use Export settings instead."
	tooLarge: '∑CG',
};

export interface SettingsQRSignature {
	Args: { onClose: () => void };
}

export default class SettingsQR extends Component<SettingsQRSignature> {
	@service declare settings: SettingsService;
	@tracked encoded?: Encoded;

	constructor(owner: Owner, args: SettingsQRSignature['Args']) {
		super(owner, args);
		void encodeSettingsQR(this.settings.exportJSON()).then(
			(encoded) => {
				if (!this.isDestroying) this.encoded = encoded;
			},
		);
	}

	get path(): string {
		return this.encoded?.matrix
			? modulePath(this.encoded.matrix)
			: '';
	}

	get viewBox(): string {
		const side = (this.encoded?.matrix?.length ?? 0) + 2 * QUIET;
		return `0 0 ${side} ${side}`;
	}

	get version(): string {
		return `Version ${this.encoded?.version}`;
	}

	get tooLarge(): boolean {
		return !!this.encoded && !this.encoded.matrix;
	}

	<template>
		<CanonDialog
			@open={{true}}
			@title="Settings QR"
			@onClose={{@onClose}}
			class="dt-set-qr"
		>
			<:default>
				{{#if this.path}}
					<div class="dt-set-qr-code">
						<svg
							viewBox={{this.viewBox}}
							shape-rendering="crispEdges"
							role="img"
							aria-label="Settings QR"
						>
							<path d={{this.path}} />
						</svg>
					</div>
					<span
						class="dt-set-qr-version"
					>{{this.version}}</span>
				{{else if this.tooLarge}}
					<p
						class="dt-set-qr-note"
					>{{COPY.tooLarge}}</p>
				{{/if}}
			</:default>
			<:footer as |close|>
				<CanonButton
					@kind="primary"
					@text="Done"
					@onClick={{fn close ""}}
				/>
			</:footer>
		</CanonDialog>
	</template>
}
