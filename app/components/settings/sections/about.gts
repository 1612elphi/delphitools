import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { service } from '@ember/service';
import type RouterService from '@ember/routing/router-service';
import ChangelogPopup from 'delphitools-v2/components/changelog-popup';
import Thanks from '../thanks';
import { GoRow, InfoRow, VERSION_LINE, type SectionSignature } from '../rows';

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
		<InfoRow @title="Version" @value={{VERSION_LINE}} />
		<GoRow @title="What's New" @onClick={{this.whatsNew}} />
		<GoRow @title="Thanks" @onClick={{this.thanks}} />
		<GoRow @title="Privacy" @onClick={{this.privacy}} />
		{{#if this.whatsNewOpen}}
			<ChangelogPopup
				@open={{true}}
				@onClose={{this.whatsNewClosed}}
			/>
		{{/if}}
	</template>
}
