import EmberApp from 'ember-cli/lib/broccoli/ember-app.js';
import { compatBuild } from '@embroider/compat';

export default async function (defaults) {
	const { buildOnce } = await import('@embroider/vite');

	const app = new EmberApp(defaults, {});

	return compatBuild(app, buildOnce, {
		// keep lib modules lazy
		staticAppPaths: ['lib'],
		// split the suite routes
		splitAtRoutes: ['editor', 'substrata', 'schemata'],
	});
}
