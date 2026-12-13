import { module, test } from 'qunit';
import fc from 'fast-check';
import { render } from '@ember/test-helpers';
import { setupRenderingTest } from 'delphitools-v2/tests/helpers';
import stripWheel from 'delphitools-v2/modifiers/strip-wheel';
import { holds } from '../../helpers/property';

const PAGES = [...Array(24).keys()];

module('Property | fix strip-wheel', function (hooks) {
	setupRenderingTest(hooks);

	// also 872cf535
	test('91a17871 a mostly vertical wheel scrolls the strip by its lines or pages and hands the ends to the page', async function (assert) {
		await render(
			<template>
				<div data-strip {{stripWheel}}>
					<ol>
						{{#each PAGES as |p|}}
							<li>{{p}}</li>
						{{/each}}
					</ol>
				</div>
			</template>,
		);
		const list =
			document.querySelector<HTMLOListElement>(
				'[data-strip] ol',
			)!;
		list.style.cssText =
			'display:flex;overflow-x:auto;width:200px;margin:0;padding:0;list-style:none';
		list.querySelectorAll('li').forEach((li) => {
			li.style.cssText = 'flex:0 0 50px;height:20px';
		});
		const page = list.querySelector('li')!;
		const max = list.scrollWidth - list.clientWidth;
		assert.true(max > 0);
		holds(
			assert,
			fc.property(
				fc.integer({ min: 0, max }),
				fc.integer({ min: -300, max: 300 }),
				fc.integer({ min: -300, max: 300 }),
				fc.constantFrom(0, 1, 2),
				fc.boolean(),
				(start, deltaX, deltaY, deltaMode, ctrlKey) => {
					list.scrollLeft = start;
					const before = list.scrollLeft;
					const wheel = new WheelEvent('wheel', {
						deltaX,
						deltaY,
						deltaMode,
						ctrlKey,
						bubbles: true,
						cancelable: true,
					});
					page.dispatchEvent(wheel);
					const unit = [1, 16, list.clientWidth][
						deltaMode
					]!;
					const vertical =
						!ctrlKey &&
						Math.abs(deltaY) >
							Math.abs(deltaX);
					const want = vertical
						? Math.min(
								max,
								Math.max(
									0,
									before +
										deltaY *
											unit,
								),
							)
						: before;
					return (
						Math.abs(
							list.scrollLeft - want,
						) <= 1 &&
						wheel.defaultPrevented ===
							(list.scrollLeft !==
								before)
					);
				},
			),
		);
	});
});
