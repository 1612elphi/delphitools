import {
	readFileSync,
	writeFileSync,
	existsSync,
	readdirSync,
	statSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { allTools, toolCategories } = await import('../app/lib/tools.ts');
const { FX_ICONS, FX_ICON_FALLBACK } =
	await import('../app/lib/substrata/fx-icons.ts');
// read: imports break node
const errataIcons = [
	...readFileSync(join(root, 'app/lib/errata/tool.ts'), 'utf8').matchAll(
		/icon: '([a-z0-9-]+)'/g,
	),
].map((m) => m[1]);

// runtime icon names
const EXTRA = [
	'clipboard-x',
	'lock-open',
	'pin',
	'pin-off',
	// position picker icon
	'arrow-up-left',
	'arrow-up',
	'arrow-up-right',
	'arrow-left',
	'dot',
	'arrow-right',
	'arrow-down-left',
	'arrow-down',
	'arrow-down-right',
	// recipe table block palette
	'folder',
	'cooking-pot',
	'carrot',
	'list-checks',
	'settings-2',
	// runtime names outside templates
	'alert-circle',
	'arrow-right-left',
	'axis-3d',
	'circle-check-big',
	'map-pin',
	'triangle-alert',
	// canon-docs passes via variables
	'panel-bottom',
	'panel-left',
	'panel-right',
	'panel-top',
	// colour ring canvas names
	'clock',
	'droplet',
	'hash',
	'highlighter',
	'pipette',
	'sliders-horizontal',
	'star',
	'swatch-book',
	'waterfall',
	...Object.values(FX_ICONS),
	...errataIcons,
	FX_ICON_FALLBACK,
];

function walk(dir) {
	return readdirSync(dir).flatMap((entry) => {
		const p = join(dir, entry);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}

const fromTemplates = new Set();
const candidates = new Set();
for (const file of walk(join(root, 'app')).filter((f) => f.endsWith('.gts'))) {
	const src = readFileSync(file, 'utf8');
	for (const m of src.matchAll(/@name=["']([a-z0-9-]+)["']/g)) {
		fromTemplates.add(m[1]);
	}
	for (const m of src.matchAll(/@name=\{\{[^}]*\}\}/g)) {
		for (const s of m[0].matchAll(/["']([a-z0-9-]+)["']/g)) {
			candidates.add(s[1]);
		}
	}
	for (const m of src.matchAll(/\bicon:\s*["']([a-z0-9-]+)["']/g)) {
		candidates.add(m[1]);
	}
	for (const m of src.matchAll(/@icon=["']([a-z0-9-]+)["']/g)) {
		candidates.add(m[1]);
	}
	for (const m of src.matchAll(/IconSvg\s+name=["']([a-z0-9-]+)["']/g)) {
		candidates.add(m[1]);
	}
}

// lucide stand-ins until drawn
const STAND_IN = {
	substrata: 'brush',
	errata: 'signature',
	schemata: 'replace',
	'drag-handle': 'grip-horizontal',
	waterfall: 'droplets',
};
const lucideFile = (n) => STAND_IN[n] ?? n;
const lucide = (n) =>
	existsSync(
		join(
			root,
			'node_modules/lucide-static/icons',
			`${lucideFile(n)}.svg`,
		),
	);
const drawn = (n) => existsSync(join(root, 'app/icons', `${n}.svg`));
const isIcon = (n) => drawn(n) || lucide(n);

const names = [
	...new Set([
		...allTools.map((t) => t.icon),
		...toolCategories.map((c) => c.icon),
		// @name not always icon
		...[...fromTemplates].filter(isIcon),
		...[...candidates].filter(isIcon),
		...EXTRA,
	]),
]
	.filter(Boolean)
	.sort();

const missing = names.filter((n) => !isIcon(n));
if (missing.length) {
	throw new Error(
		`not in app/icons or lucide-static: ${missing.join(', ')}`,
	);
}
const undrawn = names.filter((n) => !drawn(n));
if (undrawn.length) {
	console.warn(`UNDRAWN (lucide fallback): ${undrawn.join(', ')}`);
}

const ident = (n) =>
	'i' +
	n
		.split('-')
		.map((w) => w[0].toUpperCase() + w.slice(1))
		.join('');

const key = (n) => (/^[a-z][a-z\d]*$/.test(n) ? n : `'${n}'`);

// icons-rest importers get rest
const REST_IMPORT = 'delphitools-v2/lib/icons-rest';
const app = join(root, 'app');
const isCode = (f) => /\.(ts|gts|js)$/.test(f) && !/\/lib\/icons/.test(f);
const source = new Map(
	walk(app)
		.filter(isCode)
		.map((f) => [f, readFileSync(f, 'utf8')]),
);
const resolve = (from, spec) => {
	const base = spec.startsWith('delphitools-v2/')
		? join(app, spec.slice('delphitools-v2/'.length))
		: spec.startsWith('.')
			? join(dirname(from), spec)
			: undefined;
	return (
		base &&
		[
			base,
			`${base}.ts`,
			`${base}.gts`,
			`${base}.js`,
			join(base, 'index.ts'),
			join(base, 'index.gts'),
		].find((p) => source.has(p))
	);
};
const home = new Set();
const queue = [...source.keys()].filter(
	(f) => !/^(components|lib)\//.test(f.slice(app.length + 1)),
);
while (queue.length) {
	const file = queue.pop();
	if (home.has(file) || source.get(file).includes(REST_IMPORT)) continue;
	home.add(file);
	for (const m of source
		.get(file)
		.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
		const next = resolve(file, m[1]);
		if (next) queue.push(next);
	}
}
const quoted = (files, n) => {
	const re = new RegExp(`["'\`]${n}["'\`]`);
	return files.some((f) => re.test(source.get(f)));
};
const toolIcons = new Set([
	...allTools.map((t) => t.icon),
	...toolCategories.map((c) => c.icon),
]);
// runtime-built names stay home
const isHome = (n) =>
	toolIcons.has(n) ||
	quoted([...home], n) ||
	!quoted([...source.keys()], n);
const core = names.filter(isHome);
const rest = names.filter((n) => !isHome(n));

const imports = (list) =>
	list
		.map(
			(n) =>
				`import ${ident(n)} from '${drawn(n) ? `../icons/${n}` : `lucide-static/icons/${lucideFile(n)}`}.svg?raw';`,
		)
		.join('\n');
const entries = (list) =>
	list.map((n) => `\t${key(n)}: ${ident(n)},`).join('\n');

writeFileSync(
	join(root, 'app/lib/icons.ts'),
	`${imports(core)}

export const icons: Record<string, string> = {
${entries(core)}
};
`,
);
writeFileSync(
	join(root, 'app/lib/icons-rest.ts'),
	`import { icons } from 'delphitools-v2/lib/icons';
${imports(rest)}

Object.assign(icons, {
${entries(rest)}
});
`,
);
console.log(
	`wrote app/lib/icons.ts — ${core.length} icons, app/lib/icons-rest.ts — ${rest.length} icons`,
);
