import { module, test } from 'qunit';
import fc from 'fast-check';
import { render } from '@ember/test-helpers';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import DownloadAll from 'delphitools-v2/components/tools/media/download-all';
import type { NamedBlob } from 'delphitools-v2/lib/zip-files';
import { holdsAsync } from '../../helpers/property';

class Probe extends DownloadAll {
	static last: Probe;
	constructor(...args: ConstructorParameters<typeof DownloadAll>) {
		super(...args);
		Probe.last = this;
	}
}

let files: NamedBlob[] = [];
const slides = () => files;

module('Property | fix scroll-generator', function (hooks) {
	setupRenderingTest(hooks);

	test('8e1cf65e download all saves every slide, in order, spaced apart', async function (assert) {
		await render(
			<template>
				<Probe
					@files={{slides}}
					@zipName="slides.zip"
				/>
			</template>,
		);
		const tool = Probe.last;
		const timer = Object.getOwnPropertyDescriptor(
			window,
			'setTimeout',
		)!;
		const wait = window.setTimeout.bind(window);
		await holdsAsync(
			assert,
			fc.asyncProperty(
				fc.uniqueArray(
					fc.stringMatching(
						/^[a-z0-9-]{1,12}\.png$/,
					),
					{
						minLength: 1,
						maxLength: 8,
					},
				),
				async (names) => {
					files = names.map((name) => ({
						name,
						blob: new Blob([name]),
					}));
					const saved: string[] = [];
					const gaps: number[] = [];
					HTMLAnchorElement.prototype.click =
						function () {
							saved.push(
								this.download,
							);
						};
					// record gaps, don't wait
					window.setTimeout = ((
						fn: () => void,
						ms = 0,
					) => {
						if (ms > 0) gaps.push(ms);
						return wait(fn, 0);
					}) as typeof window.setTimeout;
					try {
						tool.all();
						while (tool.busy)
							await new Promise((r) =>
								wait(r, 0),
							);
					} finally {
						Reflect.deleteProperty(
							HTMLAnchorElement.prototype,
							'click',
						);
						Object.defineProperty(
							window,
							'setTimeout',
							timer,
						);
					}
					return (
						saved.join('/') ===
							names.join('/') &&
						gaps.length ===
							names.length - 1 &&
						gaps.every((ms) => ms >= 100)
					);
				},
			),
			40,
		);
	});
});
