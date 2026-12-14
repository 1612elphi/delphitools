import {
	setupApplicationTest as upstreamSetupApplicationTest,
	setupRenderingTest as upstreamSetupRenderingTest,
	setupTest as upstreamSetupTest,
	type SetupTestOptions,
} from 'ember-qunit';

function setupApplicationTest(hooks: NestedHooks, options?: SetupTestOptions) {
	upstreamSetupApplicationTest(hooks, options);
}

function setupRenderingTest(hooks: NestedHooks, options?: SetupTestOptions) {
	upstreamSetupRenderingTest(hooks, options);
}

function setupTest(hooks: NestedHooks, options?: SetupTestOptions) {
	upstreamSetupTest(hooks, options);
}

export { setupApplicationTest, setupRenderingTest, setupTest };

/** sets ls-allowed for the real localStorage; the prior value comes back after */
export function allowLocalStorage(hooks: NestedHooks) {
	let prior: string | null = null;
	hooks.beforeEach(() => {
		prior = localStorage.getItem('ls-allowed');
		localStorage.setItem('ls-allowed', 'true');
	});
	hooks.afterEach(() => {
		if (prior === null) localStorage.removeItem('ls-allowed');
		else localStorage.setItem('ls-allowed', prior);
	});
}
