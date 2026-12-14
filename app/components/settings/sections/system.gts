import Component from '@glimmer/component';
import { service } from '@ember/service';
import { requestJobNotifications } from 'delphitools-v2/lib/job-notify';
import type PanesService from 'delphitools-v2/services/panes';
import { GoRow, StepperRow, SwitchRow, type SectionSignature } from '../rows';

const SUBTITLES = {
	jobNotifications: 'Notify when a long job finishes',
	keepAwake: 'Keep the screen on while a job runs',
	workerThreads: 'Set number of threads heavy tools may use',
	developerMode: 'Show debugging details in tools',
	shortcutSheet: 'View all keyboard shortcuts',
};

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
			@subtitle={{SUBTITLES.jobNotifications}}
			@onFlip={{this.notifications}}
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="system.keepAwake"
			@title="Keep screen awake"
			@subtitle={{SUBTITLES.keepAwake}}
		/>
		<StepperRow
			@draft={{@draft}}
			@id="system.workerThreads"
			@title="Worker threads"
			@subtitle={{SUBTITLES.workerThreads}}
			@min={{0}}
			@max={{64}}
			@zeroLabel="Auto"
		/>
		<SwitchRow
			@draft={{@draft}}
			@id="system.developerMode"
			@title="Developer mode"
			@subtitle={{SUBTITLES.developerMode}}
		/>
		<GoRow
			@title="Shortcut sheet"
			@subtitle={{SUBTITLES.shortcutSheet}}
			@onClick={{this.shortcuts}}
		/>
	</template>
}
