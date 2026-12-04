// args: optional csv path
// bundesbank csv to json
import { readFileSync, writeFileSync } from 'node:fs';

const PAGE =
	'https://www.bundesbank.de/de/aufgaben/unbarer-zahlungsverkehr/serviceangebot/bankleitzahlen/download-bankleitzahlen-602592';
const out = new URL('../public/data/de-banks.json', import.meta.url);

// node 18 has fetch
/* eslint-disable n/no-unsupported-features/node-builtins */
async function get(url) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${response.status} for ${url}`);
	return response;
}

async function download() {
	const page = await (await get(PAGE)).text();
	const link = /href="([^"]*blz-aktuell-csv-data\.csv)"/.exec(page)?.[1];
	if (!link) throw new Error('no csv link on the bundesbank page');
	const response = await get(new URL(link, PAGE));
	return new Uint8Array(await response.arrayBuffer());
}
/* eslint-enable n/no-unsupported-features/node-builtins */

const bytes = process.argv[2]
	? readFileSync(process.argv[2])
	: await download();
const text = new TextDecoder('latin1').decode(bytes);
const [, ...lines] = text.split(/\r?\n/).filter(Boolean);
const cells = (line) =>
	line.split(';').map((cell) => cell.replace(/^"|"$/g, ''));

const banks = [];
for (const line of lines) {
	const [code, main, name, , city, , , bic] = cells(line);
	// branches repeat bank codes
	if (main !== '1') continue;
	banks.push([code, bic, name, city]);
}
if (!banks.length) throw new Error('no bank rows in the csv');
writeFileSync(
	out,
	JSON.stringify({
		source: 'Deutsche Bundesbank, Bankleitzahlendatei',
		fetched: new Date().toISOString().slice(0, 10),
		banks,
	}),
);
console.log(`${banks.length} bank codes written`);
