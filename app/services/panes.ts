import Service from '@ember/service';
import { tracked } from '@glimmer/tracking';

export type PaneName = 'settings' | 'shortcuts' | 'scanner';

export default class PanesService extends Service {
	@tracked settings = false;
	@tracked shortcuts = false;
	@tracked scanner = false;

	open = (name: PaneName) => {
		// the scanner opens from the settings sheet, over it
		if (name !== 'scanner' || !this.settings) {
			this.settings = false;
			this.shortcuts = false;
			this.scanner = false;
		}
		this[name] = true;
	};

	close = (name: PaneName) => {
		this[name] = false;
	};
}

declare module '@ember/service' {
	interface Registry {
		panes: PanesService;
	}
}
