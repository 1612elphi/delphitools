import Component from '@glimmer/component';
import { service } from '@ember/service';
import { requestJobNotifications } from 'delphitools-v2/lib/job-notify';
import type PanesService from 'delphitools-v2/services/panes';
import { GoRow, StepperRow, SwitchRow, type SectionSignature } from '../rows';

const SUBTITLES = {
	// ∑CG: system.jobNotifications subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says a notification arrives when a long job ends
	//   sample: "Notifies you when a long job ends"
	jobNotifications: '∑CG',
	// ∑CG: system.keepAwake subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says the screen stays on while a job runs
	//   sample: "Keeps the screen on while a job runs"
	keepAwake: '∑CG',
	// ∑CG: system.workerThreads subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says how many threads heavy tools may use
	//   sample: "Threads heavy tools may use at once"
	workerThreads: '∑CG',
	// ∑CG: system.developerMode subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it shows debugging details in tools
	//   sample: "Shows debugging details in tools"
	developerMode: '∑CG',
	// ∑CG: panes.shortcuts (Shortcut sheet) subtitle
	//   spec: ≤ 60 chars, sentence case, no period, says it opens the list of keyboard shortcuts
	//   sample: "Every keyboard shortcut in one list"
	shortcutSheet: '∑CG',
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
