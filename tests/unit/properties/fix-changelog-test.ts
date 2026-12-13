import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { filledTabs } from 'delphitools-v2/components/changelog-popup';
import { RELEASES } from 'delphitools-v2/lib/changelog';

const lines = fc.array(fc.string(), { maxLength: 3 });

module('Property | fix changelog', function () {
	test('0bc7299a the tabs offered are the filled ones, in order', function (assert) {
		holds(
			assert,
			fc.property(
				lines,
				lines,
				lines,
				(features, fixes, technical) => {
					const release = {
						version: '0.0.0',
						since: '',
						features,
						fixes,
						technical,
					};
					const filled = filledTabs(release);
					return (
						filled.every(
							(id) =>
								release[id]
									.length >
								0,
						) &&
						filled.length ===
							[
								features,
								fixes,
								technical,
							].filter(
								(tab) =>
									tab.length,
							).length &&
						filled.join() ===
							[
								'features',
								'fixes',
								'technical',
							]
								.filter((id) =>
									filled.includes(
										id as (typeof filled)[number],
									),
								)
								.join()
					);
				},
			),
		);
	});

	test('0bc7299a every shipped release opens on a filled tab', function (assert) {
		for (const release of RELEASES) {
			const filled = filledTabs(release);
			assert.true(filled.length > 0, release.version);
			assert.true(
				filled.every((id) => release[id].length > 0),
				release.version,
			);
		}
	});
});
