import { module, test } from 'qunit';
import fc from 'fast-check';
import {
	maxDimension,
	placeholderSvg,
} from 'delphitools-v2/components/tools/placeholder-genny/placeholder';
import { holds } from '../../helpers/property';

const unescaped = (value: string) =>
	value
		.replaceAll('&quot;', '"')
		.replaceAll('&apos;', "'")
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&amp;', '&');

const dimension = fc.integer({ min: 1, max: maxDimension });

module('Property | fix placeholder-genny', function () {
	test('f99ef4bf the SVG label names the font stack it is given', function (assert) {
		holds(
			assert,
			fc.property(
				fc.oneof(
					fc.constantFrom(
						'Iosevka, monospace',
						'"Iosevka Web", ui-monospace, monospace',
					),
					fc.string(),
				),
				fc.string(),
				dimension,
				dimension,
				(font, text, width, height) => {
					const svg = placeholderSvg(
						{
							width,
							height,
							text,
							background: '#cccccc',
							foreground: '#333333',
						},
						font,
					);
					const named =
						/ font-family="([^"]*)"/.exec(
							svg,
						);
					return (
						named !== null &&
						unescaped(named[1]!) === font
					);
				},
			),
		);
	});
});
