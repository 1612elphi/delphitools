import EmberApp from 'ember-cli/lib/broccoli/ember-app.js';
import { compatBuild } from '@embroider/compat';

export default async function (defaults) {
	const { buildOnce } = await import('@embroider/vite');

	const app = new EmberApp(defaults, {});

	return compatBuild(app, buildOnce, {
		// keep lib modules lazy
		staticAppPaths: ['lib'],
		// lazy except index
		splitAtRoutes: [
			'tools',
			'editor',
			'substrata',
			'errata',
			'schemata',
			'workflows',
			'workflow',
			'experiments',
			'elsewhere',
			'canon',
			'privacy',
			'privacy-android',
			'not-found',
		],
	});
}
