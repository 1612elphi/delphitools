import Component from '@glimmer/component';
import { service } from '@ember/service';
import { requestJobNotifications } from 'delphitools-v2/lib/job-notify';
import type PanesService from 'delphitools-v2/services/panes';
import { GoRow, StepperRow, SwitchRow, type SectionSignature } from '../rows';

export default class SystemSection extends Component<SectionSignature> {
	@service declare panes: PanesService;

	// the permission prompt needs the switch's own user gesture
	notifications = async (on: boolean) => {
		if (on && !(await requestJobNotifications()))
			this.args.draft.set('system.jobNotifications', false);
	};

	shortcuts = () => this.panes.open('shortcuts');

	<template>
		<SwitchRow
			@draft={{@draft}}
			@id="system.jobNotifications"
			@title="Job notifications"
			@onFlip={{this.notifications}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="system.keepAwake"
			@title="Keep screen awake"
		/>
		<StepperRow
			@draft={{@draft}}
			@id="system.workerThreads"
			@title="Worker threads"
			@min={{0}}
			@max={{64}}
			@zeroLabel="Auto"
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="system.developerMode"
			@title="Developer mode"
		/>
		<GoRow @title="Shortcut sheet" @onClick={{this.shortcuts}} />
	</template>
}
