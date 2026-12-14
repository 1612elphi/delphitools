import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { service } from '@ember/service';
import type RouterService from '@ember/routing/router-service';
import ChangelogPopup from 'delphitools-v2/components/changelog-popup';
import Thanks from '../thanks';
import { GoRow, InfoRow, VERSION_LINE, type SectionSignature } from '../rows';

const SUBTITLES = {
	// ∑CG: about version line subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it is the app version and build
	//   sample: "The version and build you are running"
	version: '∑CG',
	// ∑CG: about changelog row subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it opens the changelog
	//   sample: "Changes in each release"
	whatsNew: '∑CG',
	// ∑CG: about thanks row subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it lists people who gave on the app’s behalf
	//   sample: "People who donated on its behalf"
	thanks: '∑CG',
	// ∑CG: about privacy row subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it opens the privacy policy
	//   sample: "What delphitools does with your data"
	privacy: '∑CG',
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
