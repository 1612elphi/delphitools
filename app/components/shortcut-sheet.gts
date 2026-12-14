import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import CanonDialog from 'delphicanon/components/canon-dialog';
import { IconSvg } from 'delphitools-v2/components/icon';
import { searchShortcutKeys } from 'delphitools-v2/components/app-sidebar';
import { getSetting } from 'delphitools-v2/lib/settings/store';
import type PanesService from 'delphitools-v2/services/panes';
import './shortcut-sheet.css';

interface Shortcut {
	name: string;
	keys: string[];
}

export default class ShortcutSheet extends Component {
	@service declare panes: PanesService;

	get everywhere(): Shortcut[] {
		const search = searchShortcutKeys();
		return [
			...(search
				? [{ name: 'Search tools', keys: search }]
				: []),
			...(getSetting('drawer.favouriteShortcuts')
				? [
						{
							name: 'Open a favourite',
							keys: ['Alt', '1–9'],
						},
					]
				: []),
			{ name: 'Close', keys: ['Esc'] },
			{ name: 'This sheet', keys: ['?'] },
		];
	}

	onClose = () => this.panes.close('shortcuts');

	<template>
		<CanonDialog
			class="dt-shortcuts"
			aria-labelledby="dt-shortcuts-title"
			@open={{true}}
			@onClose={{this.onClose}}
		>
			<:header as |close|>
				<div class="dt-shortcuts-head">
					<h2
						id="dt-shortcuts-title"
					>Shortcuts</h2>
					<button
						type="button"
						class="dt-shortcuts-close"
						aria-label="Close"
						{{on "click" (fn close "")}}
					><IconSvg @name="x" /></button>
				</div>
			</:header>
			<:default>
				<h3 class="dt-shortcuts-group">Everywhere</h3>
				{{#each this.everywhere as |shortcut|}}
					<div class="dt-shortcuts-row">
						<span>{{shortcut.name}}</span>
						<span class="dt-shortcuts-keys">
							{{#each
								shortcut.keys
								as |key|
							}}
								<kbd
								>{{key}}</kbd>
							{{/each}}
						</span>
					</div>
				{{/each}}
				<h3 class="dt-shortcuts-group">This tool</h3>
				<p class="dt-shortcuts-empty">No shortcuts</p>
			</:default>
		</CanonDialog>
	</template>
}
