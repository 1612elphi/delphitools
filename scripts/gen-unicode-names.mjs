// Writes public/data/unicode-names.txt for the Unicode Inspector card.
//
// Lines: `B<start>;<end>;<block>` for each block, `R<start>;<end>;<prefix>`
// for each run of names that are the prefix plus the hex code point, then
// `<delta>;<name>` for every other named code point, the delta (hex) from
// the one before, empty for 1. Hangul syllables are left to the reader's
// algorithm. Usage: node scripts/gen-unicode-names.mjs

import { writeFileSync } from 'node:fs';

// pinned: the card's names follow this UCD, not the runtime's Unicode
const version = '17.0.0';
const ucd = async (file) => {
	// eslint-disable-next-line n/no-unsupported-features/node-builtins
	const response = await fetch(
		`https://www.unicode.org/Public/${version}/ucd/${file}`,
	);
	if (!response.ok) throw new Error(`${file}: ${response.status}`);
	return response.text();
};
const [blocks, data] = await Promise.all([
	ucd('Blocks.txt'),
	ucd('UnicodeData.txt'),
]);

const out = [`#${version}`];
for (const line of blocks.split('\n')) {
	const m = /^([0-9A-F]+)\.\.([0-9A-F]+); (.+)$/.exec(line);
	if (m) out.push(`B${m[1].toLowerCase()};${m[2].toLowerCase()};${m[3]}`);
}

// ranges UnicodeData.txt gives as First/Last pairs whose names are derived;
// each family also covers its Extension and Supplement ranges
const derived = [
	['<CJK Ideograph', 'CJK UNIFIED IDEOGRAPH-'],
	['<Tangut Ideograph', 'TANGUT IDEOGRAPH-'],
];
const hex = (code) => code.toString(16).toUpperCase().padStart(4, '0');

/** Every named code point in order, as [code, name]. */
const named = [];
let first;
for (const line of data.split('\n')) {
	if (!line) continue;
	const [field, label] = line.split(';');
	const code = parseInt(field, 16);
	const range = /^<(.+), (First|Last)>$/.exec(label);
	if (range) {
		const prefix = derived.find(([family]) =>
			label.startsWith(family),
		)?.[1];
		if (range[2] === 'First') first = code;
		else if (prefix)
			for (let c = first; c <= code; c++)
				named.push([c, prefix + hex(c)]);
		continue;
	}
	if (label.startsWith('<')) continue;
	named.push([code, label]);
}

const hexed = /^(.*[- ])([0-9A-F]{4,6})$/;
const runs = [];
const names = [];
for (const [code, name] of named) {
	if (name.startsWith('HANGUL SYLLABLE ')) continue;
	const m = hexed.exec(name);
	if (m && parseInt(m[2], 16) === code) {
		const last = runs.at(-1);
		if (last && last[2] === m[1] && last[1] === code - 1)
			last[1] = code;
		else runs.push([code, code, m[1]]);
		continue;
	}
	names.push([code, name]);
}

for (const [a, b, prefix] of runs)
	out.push(`R${a.toString(16)};${b.toString(16)};${prefix}`);
let prev = -1;
for (const [code, name] of names) {
	const delta = code - prev;
	prev = code;
	out.push(`${delta === 1 ? '' : delta.toString(16)};${name}`);
}

const target = new URL('../public/data/unicode-names.txt', import.meta.url);
writeFileSync(target, `${out.join('\n')}\n`);
console.log(
	`${target.pathname}: ${names.length} names, ${runs.length} runs, Unicode ${version}`,
);
