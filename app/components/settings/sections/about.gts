import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { service } from '@ember/service';
import type RouterService from '@ember/routing/router-service';
import ChangelogPopup from 'delphitools-v2/components/changelog-popup';
import Thanks from '../thanks';
import { GoRow, InfoRow, VERSION_LINE, type SectionSignature } from '../rows';

const SUBTITLES = {
	version: 'Currently running version and build SHA',
	whatsNew: 'View changelog',
	thanks: "List of people who donated on delphitools' behalf",
	privacy: 'See the delphitools privacy policy',
};

export default class AboutSection extends Component<SectionSignature> {
	@service declare router: RouterService;
	@tracked whatsNewOpen = false;

	whatsNew = () => {
		this.whatsNewOpen = true;
	};

	whatsNewClosed = () => {
		this.whatsNewOpen = false;
	};

	thanks = () => this.args.push?.({ title: 'Thanks', component: Thanks });

	privacy = () => {
		this.args.close?.();
		void this.router.transitionTo('privacy');
	};

	<template>
		<InfoRow
			@title="Version"
			@subtitle={{SUBTITLES.version}}
			@value={{VERSION_LINE}}
		/>
		<GoRow
			@title="What's New"
			@subtitle={{SUBTITLES.whatsNew}}
			@onClick={{this.whatsNew}}
		/>
		<GoRow
			@title="Thanks"
			@subtitle={{SUBTITLES.thanks}}
			@onClick={{this.thanks}}
		/>
		<GoRow
			@title="Privacy"
			@subtitle={{SUBTITLES.privacy}}
			@onClick={{this.privacy}}
		/>
		{{#if this.whatsNewOpen}}
			<ChangelogPopup
				@open={{true}}
				@onClose={{this.whatsNewClosed}}
			/>
		{{/if}}
	</template>
}
