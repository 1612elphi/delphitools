// missing css fails silently

import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

// children carry the styling
const UNSTYLED_CONTAINERS = new Set([
	'dt-bc-rows',
	'dt-cl-close', // CanonButton carries styling
	'dt-cl-tab', // CanonButton carries styling
	'dt-cl-tabs', // CanonGrid carries styling
	'dt-docconv-option-text',
	'dt-tc-table',
	'err-edge', // write-view CHROME selector
	'dt-wn-btn', // CanonButton carries styling
	'sub-csm-section',
	'sub-ed-panel-keys', // Cells groups, styled by .sub-cells
	'sub-ed-stack',
	'sub-ed-tools',
	'sub-ct-types', // CanonSegmented carries styling
	'sub-pg-credit', // substrata-assets.mjs reads it
	'sub-pg-zoom', // CanonGrid carries styling
	'sub-ring-band', // focus targets over the ring canvas
	'sub-ring-keys',
	'sub-topbar-seg-hook', // span[title] rigs read
]);

function* walk(dir) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) yield* walk(path);
		else yield path;
	}
}

let css = '';
// canon surfaces keep a plain .css beside their component
for (const dir of ['app/styles', 'app/components'])
	for (const path of walk(join(root, dir)))
		if (/\.(scss|css)$/.test(path)) css += readFileSync(path, 'utf8');

const failures = [];
let checked = 0;

for (const path of walk(join(root, 'app/components'))) {
	if (!path.endsWith('.gts')) continue;
	const source = readFileSync(path, 'utf8');
	const used = new Set();
	// else dt-sub-frame reads sub-; err- is errata
	for (const attr of source.matchAll(/class="([^"]*)"/g))
		for (const cls of attr[1].matchAll(
			/(?<![\w-])(?:dt|sub|err)-[a-z0-9-]+\b/g,
		))
			used.add(cls[0]);

	for (const cls of used) {
		checked++;
		if (UNSTYLED_CONTAINERS.has(cls)) continue;
		if (!css.includes(`.${cls}`))
			failures.push(
				`${path.slice(root.length + 1)}: .${cls} is used but defined in no stylesheet`,
			);
	}
}

if (failures.length) {
	for (const failure of failures) console.log(` FAIL  ${failure}`);
	console.log(`\nFAILURES: ${failures.length} of ${checked}`);
	process.exitCode = 1;
} else {
	console.log(`ALL PASS (${checked} class uses checked)`);
}
