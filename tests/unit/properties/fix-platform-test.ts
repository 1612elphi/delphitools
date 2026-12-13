import { module, test } from 'qunit';
import fc from 'fast-check';
import { holds } from '../../helpers/property';
import { isIosWebKit } from 'delphitools-v2/lib/platform';

function as(userAgent: string, maxTouchPoints: number): boolean {
	const own = ['userAgent', 'maxTouchPoints'].map(
		(key) =>
			[
				key,
				Object.getOwnPropertyDescriptor(navigator, key),
			] as const,
	);
	Object.defineProperty(navigator, 'userAgent', {
		value: userAgent,
		configurable: true,
	});
	Object.defineProperty(navigator, 'maxTouchPoints', {
		value: maxTouchPoints,
		configurable: true,
	});
	try {
		return isIosWebKit();
	} finally {
		for (const [key, descriptor] of own) {
			delete (
				navigator as unknown as Record<string, unknown>
			)[key];
			if (descriptor)
				Object.defineProperty(
					navigator,
					key,
					descriptor,
				);
		}
	}
}

const tail = fc.constantFrom(
	'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/604.1',
	'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
	'Gecko/20100101 Firefox/133.0',
	'AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
);

module('Property | fix platform', function () {
	test('8adcdb23 iPhone, iPad and iPod are ios webkit in any browser', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(
					'iPhone; CPU iPhone OS 18_0 like Mac OS X',
					'iPad; CPU OS 17_5 like Mac OS X',
					'iPod touch; CPU iPhone OS 15_0 like Mac OS X',
				),
				tail,
				fc.nat(10),
				(device, rest, touch) =>
					as(
						`Mozilla/5.0 (${device}) ${rest}`,
						touch,
					),
			),
		);
	});

	test('8adcdb23 a mac user agent is ios only with a touch screen', function (assert) {
		holds(
			assert,
			fc.property(tail, fc.nat(10), (rest, touch) => {
				const agent = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${rest}`;
				return as(agent, touch) === touch > 1;
			}),
		);
	});

	test('8adcdb23 other platforms keep the cache, touch screen or not', function (assert) {
		holds(
			assert,
			fc.property(
				fc.constantFrom(
					'Windows NT 10.0; Win64; x64',
					'X11; Linux x86_64',
					'Linux; Android 14; Pixel 8',
					'X11; CrOS x86_64 14541.0.0',
				),
				tail.filter((rest) => !rest.includes('CriOS')),
				fc.nat(10),
				(platform, rest, touch) =>
					!as(
						`Mozilla/5.0 (${platform}) ${rest}`,
						touch,
					),
			),
		);
	});
});
