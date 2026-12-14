import Component from '@glimmer/component';
import { service } from '@ember/service';
import type RouterService from '@ember/routing/router-service';
import { GoRow, InfoRow, VERSION_LINE, type SectionSignature } from '../rows';

export default class AboutSection extends Component<SectionSignature> {
	@service declare router: RouterService;

	privacy = () => {
		this.args.close?.();
		void this.router.transitionTo('privacy');
	};

	<template>
		<InfoRow @title="Version" @value={{VERSION_LINE}} />
		<GoRow @title="Privacy" @onClick={{this.privacy}} />
	</template>
}
