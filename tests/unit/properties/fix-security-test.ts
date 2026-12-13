import { module, test } from 'qunit';
import fc from 'fast-check';
import { printHtmlInIframe } from 'delphitools-v2/lib/pandoc/print-pdf';
import { holds } from '../../helpers/property';

module('Property | fix security', function () {
	test('ec08ec3b the print frame never allows scripts', function (assert) {
		const framed: HTMLIFrameElement[] = [];
		// unattached: no print dialog
		document.body.appendChild = <T extends Node>(node: T) => {
			framed.push(node as unknown as HTMLIFrameElement);
			return node;
		};
		try {
			holds(
				assert,
				fc.property(
					fc.oneof(
						fc.string(),
						fc.constant(
							'<script>parent.document.title = "x"</script>',
						),
						fc.constant(
							'<img src=x onerror="alert(1)">',
						),
					),
					(html) => {
						framed.length = 0;
						printHtmlInIframe(html);
						const [frame] = framed;
						return (
							framed.length === 1 &&
							frame!.srcdoc ===
								html &&
							frame!.hasAttribute(
								'sandbox',
							) &&
							!frame!.sandbox.contains(
								'allow-scripts',
							)
						);
					},
				),
				100,
			);
		} finally {
			Reflect.deleteProperty(document.body, 'appendChild');
		}
	});
});
