// usage: bun scripts/verify/proofs/calc-time.mjs
import { plugin } from 'bun';
import { existsSync, readFileSync } from 'node:fs';

// ember-modifier needs ember
plugin({
	name: 'stub-ember-modifier',
	setup(build) {
		build.module('ember-modifier', () => ({
			exports: { modifier: (f) => f },
			loader: 'object',
		}));
	},
});

process.env.TZ = 'UTC';
const smpte = await import('../../../app/components/tools/timecode-calc/smpte.ts');
const cron = await import('../../../app/lib/cron.ts');
const time = await import('../../../app/components/tools/time-calc/time.ts');
const tools = await import('../../../app/lib/tools.ts');
const workflows = await import('../../../app/lib/workflows.ts');
const password = await import('../../../app/lib/password.ts');
const recipe = await import('../../../app/lib/recipe-scale.ts');

const root = new URL('../../../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'utf8');

let failures = 0;
const show = (value) => JSON.stringify(value);

function claim(name, run) {
	const started = performance.now();
	try {
		const count = run();
		console.log(
			`ok ${name} [${count}] ${Math.round(performance.now() - started)} ms`,
		);
	} catch (error) {
		failures++;
		console.log(`FAIL ${name}: ${error.message}`);
	}
}

// passes while bug persists
function counterexample(name, run, expected) {
	const started = performance.now();
	const found = [];
	const count = run(found);
	const ms = Math.round(performance.now() - started);
	if (show(found) === show(expected)) {
		console.log(
			`ok counterexample ${name} [${count}, fails on ${found.length}: ${show(found.slice(0, 3))}] ${ms} ms`,
		);
	} else {
		failures++;
		console.log(
			`FAIL counterexample ${name}: expected ${show(expected)}, found ${show(found.slice(0, 8))} (${found.length})`,
		);
	}
}

function check(condition, ...detail) {
	if (!condition) throw new Error(detail.map(show).join(' '));
}

const DAY_FRAMES = (rate) => smpte.frames({ h: 24, m: 0, s: 0, f: 0 }, rate);

claim('smpte frames(parts(n)) = n for every frame of 24 h at every rate', () => {
	let count = 0;
	for (const rate of smpte.rates) {
		const total = DAY_FRAMES(rate);
		for (let n = 0; n < total; n++) {
			const back = smpte.frames(smpte.parts(n, rate), rate);
			if (back !== n) check(false, rate.id, n, back);
			if (smpte.frames(smpte.parts(-n - 1, rate), rate) !== -n - 1)
				check(false, rate.id, -n - 1);
		}
		count += total;
	}
	return `${count} frames x2 signs over ${smpte.rates.length} rates`;
});

claim('smpte parse(format(parts(n))) = n with no snap, every frame of 24 h at every rate', () => {
	let count = 0;
	for (const rate of smpte.rates) {
		const total = DAY_FRAMES(rate);
		for (let n = 0; n < total; n++) {
			const label = smpte.format(smpte.parts(n, rate), rate);
			const r = smpte.parse(label, rate);
			if (!r.ok || r.frames !== n || r.snappedFrom !== undefined)
				check(false, rate.id, n, label, r);
		}
		count += total;
	}
	return `${count} frames`;
});

claim('smpte parse of every hh:mm:ss:ff below 24 h is ok and lands on a label format prints; only dropped labels snap', () => {
	let count = 0;
	let snapped = 0;
	for (const rate of smpte.rates) {
		const sep = rate.drop ? ';' : ':';
		const pad = (v) => String(v).padStart(2, '0');
		const dpm = rate.nominal >= 60 ? 4 : 2;
		for (let h = 0; h < 24; h++)
			for (let m = 0; m < 60; m++)
				for (let s = 0; s < 60; s++)
					for (let f = 0; f < rate.nominal; f++) {
						const label = `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(f)}`;
						const r = smpte.parse(label, rate);
						const dropped =
							rate.drop && m % 10 !== 0 && s === 0 && f < dpm;
						if (!r.ok) check(false, rate.id, label, r);
						const printed = smpte.format(
							smpte.parts(r.frames, rate),
							rate,
						);
						const want = dropped
							? `${pad(h)}:${pad(m)}:00${sep}${pad(dpm)}`
							: label;
						if (
							printed !== want ||
							(r.snappedFrom === label) !== dropped
						)
							check(false, rate.id, label, printed, r);
						if (dropped) snapped++;
						count++;
					}
	}
	return `${count} labels, ${snapped} dropped labels snapped`;
});

const REF_FIELDS = cron.FIELD_RULES;
const range = (lo, hi, step) => {
	const out = [];
	for (let v = lo; v <= hi; v += step) out.push(v);
	return out;
};

function eachItem(rule, visit) {
	const norm = (v) => (rule.kind === 'dow' && v === 7 ? 0 : v);
	const set = (vs) => [...new Set(vs.map(norm))].sort((a, b) => a - b);
	const steps = range(1, rule.rangeMax - rule.min + 2, 1);
	visit('*', set(range(rule.min, rule.rangeMax, 1)));
	for (const s of steps)
		visit(`*/${s}`, set(range(rule.min, rule.rangeMax, s)));
	for (let v = rule.min; v <= rule.max; v++) {
		visit(String(v), set([v]));
		for (const s of steps)
			visit(
				`${v}/${s}`,
				set(s > 1 ? range(v, Math.max(rule.rangeMax, v), s) : [v]),
			);
		for (let b = rule.min; b <= rule.max; b++) {
			const values = v > b ? null : set(range(v, b, 1));
			visit(`${v}-${b}`, values);
			for (const s of steps)
				visit(`${v}-${b}/${s}`, v > b ? null : set(range(v, b, s)));
		}
	}
}

function describeAlone(index, source) {
	const p = cron.parseCron(
		REF_FIELDS.map((_, i) => (i === index ? source : '*')).join(' '),
	);
	return p.ok ? cron.describeCron(p.fields) : '';
}

claim('cron parseField: every single item of every field gives the vixie value set; canon reparses to it and is a fixed point; any iff star; describe has no undefined or NaN', () => {
	let count = 0;
	REF_FIELDS.forEach((rule, index) => {
		const full = show(
			[...new Set(range(rule.min, rule.rangeMax, 1))].sort((a, b) => a - b),
		);
		eachItem(rule, (source, want) => {
			count++;
			const r = cron.parseField(source, rule);
			if (want === null) return check(!r.ok, rule.kind, source, r);
			check(r.ok && show(r.values) === show(want), rule.kind, source, r, want);
			const again = cron.parseField(r.canon, rule);
			check(
				again.ok &&
					show(again.values) === show(r.values) &&
					again.canon === r.canon &&
					again.any === r.any,
				rule.kind,
				source,
				r.canon,
				again,
			);
			check(r.any === (r.shape.kind === 'star'), rule.kind, source, r);
			check(!r.any || show(r.values) === full, rule.kind, source, r);
			const text = describeAlone(index, source);
			check(text && !/undefined|NaN/.test(text), rule.kind, source, text);
		});
	});
	return `${count} items over 5 fields`;
});

claim('cron parseField: every two-item weekday list gives the union; canon reparses to it and is a fixed point', () => {
	const rule = REF_FIELDS[4];
	const items = [];
	eachItem(rule, (source, want) => want && items.push([source, want]));
	let count = 0;
	for (const [a, wa] of items)
		for (const [b, wb] of items) {
			count++;
			const r = cron.parseField(`${a},${b}`, rule);
			const want = [...new Set([...wa, ...wb])].sort((x, y) => x - y);
			check(r.ok && show(r.values) === show(want), a, b, r);
			const again = cron.parseField(r.canon, rule);
			check(
				again.ok &&
					show(again.values) === show(want) &&
					again.canon === r.canon,
				a,
				b,
				r.canon,
				again,
			);
		}
	return `${count} lists`;
});

function dailyRuns(found) {
	let count = 0;
	const from = new Date(2026, 0, 1);
	for (let h = 0; h < 24; h++)
		for (let m = 0; m < 60; m++) {
			const runs = cron.nextRuns(cron.parseCron(`${m} ${h} * * *`), 365, from);
			count += runs.length;
			for (let i = 0; i < runs.length; i++) {
				const t = runs[i];
				const late = i > 0 && t.getTime() <= runs[i - 1].getTime();
				if (late || t.getHours() !== h || t.getMinutes() !== m) {
					found.push(`${m} ${h} * * * -> ${t.toISOString()}${late ? ' repeated' : ''}`);
				}
			}
		}
	return `${count} runs of 1440 daily schedules in 2026`;
}

claim('cron nextRuns in UTC: every daily schedule runs once a day, at its minute, in order, all of 2026', () => {
	const found = [];
	const count = dailyRuns(found);
	check(found.length === 0, found.slice(0, 5));
	return count;
});

process.env.TZ = 'Europe/Berlin';
counterexample(
	'cron nextRuns in Europe/Berlin: a run inside the spring-forward gap lands an hour late, repeating or reordering runs',
	dailyRuns,
	range(0, 59, 1).map(
		(m) =>
			`${m} 2 * * * -> 2026-03-29T01:${String(m).padStart(2, '0')}:00.000Z`,
	),
);
counterexample(
	'cron nextRuns in Europe/Berlin: `30 * * * *` lists 03:30 on 29 March 2026 twice',
	(found) => {
		const runs = cron.nextRuns(cron.parseCron('30 * * * *'), 6, new Date(2026, 2, 29));
		for (let i = 1; i < runs.length; i++)
			if (runs[i].getTime() <= runs[i - 1].getTime())
				found.push(runs[i].toISOString());
		return '6 runs';
	},
	['2026-03-29T01:30:00.000Z'],
);
process.env.TZ = 'UTC';

// 30-min and midnight shifts
const ZONES = ['UTC', 'Europe/Berlin', 'America/New_York', 'Australia/Lord_Howe', 'America/Santiago'];
const START_2026 = Date.UTC(2026, 0, 1);
const MINUTES_2026 = 365 * 1440;

claim(`time read(wallText(t, z), z) names the same wall clock, and is t except in a repeated hour, every minute of 2026 in ${ZONES.length} zones`, () => {
	let count = 0;
	let folded = 0;
	for (const zone of ZONES) {
		for (let i = 0; i < MINUTES_2026; i++) {
			const t = new Date(START_2026 + i * 60_000);
			const wall = time.wallText(t, zone);
			const r = time.read(wall, zone);
			check(r && time.wallText(r.date, zone) === wall, zone, t, wall, r);
			if (r.date.getTime() !== t.getTime()) {
				check(Math.abs(r.date.getTime() - t.getTime()) <= 3_600_000, zone, t);
				folded++;
			}
			count++;
		}
	}
	return `${count} instants, ${folded} in a repeated hour`;
});

claim('time wallInZone: every wall minute of 2026 is kept, or, inside a DST gap, moved forward by at most the gap', () => {
	let count = 0;
	let gap = 0;
	for (const zone of ZONES) {
		for (let i = 0; i < MINUTES_2026; i++) {
			const w = new Date(START_2026 + i * 60_000);
			const parts = [
				w.getUTCFullYear(),
				w.getUTCMonth(),
				w.getUTCDate(),
				w.getUTCHours(),
				w.getUTCMinutes(),
			];
			const want = `${w.toISOString().slice(0, 10)} ${w.toISOString().slice(11, 19)}`;
			const got = time.wallText(time.wallInZone(zone, ...parts), zone);
			if (got !== want) {
				const ahead = Date.parse(`${got.replace(' ', 'T')}Z`) - w.getTime();
				check(ahead > 0 && ahead <= 3_600_000, zone, want, got);
				gap++;
			}
			count++;
		}
	}
	return `${count} wall minutes, ${gap} in a gap`;
});

claim('time shift by whole months clamps to the month end and keeps the wall clock, every day of 2000-2003 by -36..36 months', () => {
	let count = 0;
	for (let d = new Date(2000, 0, 1, 12); d.getFullYear() < 2004; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) {
		for (let n = -36; n <= 36; n++) {
			const moved = time.shift(d, n, 'months');
			const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
			const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
			check(
				moved.getFullYear() === target.getFullYear() &&
					moved.getMonth() === target.getMonth() &&
					moved.getDate() === Math.min(d.getDate(), last) &&
					moved.getHours() === 12,
				d,
				n,
				moved,
			);
			const years = time.shift(d, n, 'years');
			check(years.getFullYear() === d.getFullYear() + n && years.getMonth() === d.getMonth(), d, n, years);
			count += 2;
		}
	}
	return `${count} shifts`;
});

claim('tools: every id unique, kebab-case, resolves to itself and to its category; every /tools/<id> page has a component file', () => {
	const ids = tools.allTools.map((t) => t.id);
	check(new Set(ids).size === ids.length, ids.filter((id, i) => ids.indexOf(id) !== i));
	let files = 0;
	for (const tool of tools.allTools) {
		check(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(tool.id), tool.id);
		check(tools.getToolById(tool.id) === tool, tool.id);
		check(tools.getCategoryByToolId(tool.id).tools.includes(tool), tool.id);
		if (tool.href === `/tools/${tool.id}` && !tool.route && !tool.external) {
			const file = `app/components/tools/${tool.component ?? tool.id}.gts`;
			check(existsSync(new URL(file, root)), file);
			files++;
		}
	}
	for (const t of [...tools.featuredTools, ...tools.suites.map((s) => s.tool)])
		check(tools.getToolById(t.id) === t, t.id);
	return `${ids.length} tools, ${files} component files`;
});

claim('omni: every literal tool id it answers with is registered', () => {
	const source = text('app/lib/omni.ts');
	const ids = [...source.matchAll(/push\(\s*\w+,\s*'([^']+)'/g)].map((m) => m[1]);
	check(ids.length > 10, ids.length);
	const missing = ids.filter((id) => !tools.getToolById(id));
	check(missing.length === 0, missing);
	return `${ids.length} ids`;
});

claim('workflows: no tool id holds "." or the custom prefix, every preset step resolves', () => {
	for (const t of tools.allTools)
		check(!t.id.includes('.') && !t.id.startsWith(workflows.CUSTOM_PREFIX), t.id);
	for (const w of workflows.WORKFLOWS) {
		check(!w.id.startsWith(workflows.CUSTOM_PREFIX), w.id);
		for (const step of w.steps) check(tools.getToolById(step), w.id, step);
		check(workflows.getWorkflowById(w.id) === w, w.id);
	}
	return `${tools.allTools.length} ids, ${workflows.WORKFLOWS.length} presets`;
});

claim('workflows: customWorkflow accepts a 2- or 3-tool list exactly when each step can follow the last and the last makes a file; its id round-trips', () => {
	const all = tools.allTools;
	const nexts = new Map(all.map((t) => [t, new Set(workflows.nextTools(t))]));
	const start = new Set(workflows.START_TOOLS);
	const finishes = (t) => t.produces.some((p) => p !== tools.COLOUR_OUTPUT);
	let count = 0;
	let accepted = 0;
	const visit = (chain) => {
		count++;
		const steps = chain.map((t) => t.id);
		const linked =
			start.has(chain[0]) &&
			chain.every((t, i) => i === 0 || nexts.get(chain[i - 1]).has(t));
		const want = linked && finishes(chain.at(-1));
		const w = workflows.customWorkflow(steps);
		check(!!w === want, steps, w);
		if (!w) return;
		accepted++;
		check(show(workflows.getWorkflowById(w.id).steps) === show(steps), steps);
		check(show(workflows.workflowFromPath(workflows.stepsPath(steps)).steps) === show(steps), steps);
	};
	for (const a of all)
		for (const b of all) {
			visit([a, b]);
			for (const c of all) visit([a, b, c]);
		}
	return `${count} lists, ${accepted} workflows`;
});

claim('workflows: every preset is a chain customWorkflow accepts', () => {
	const rejected = workflows.WORKFLOWS.filter((w) => !workflows.customWorkflow(w.steps)).map((w) => w.id);
	check(rejected.length === 0, rejected);
	return `${workflows.WORKFLOWS.length} presets`;
});

claim('password: the EFF list parses to unique words, each with one unique five-dice roll; only the 4 hyphenated words drop', () => {
	const raw = text('public/data/eff-large-wordlist.txt');
	const words = password.parseWordlist(raw);
	const rolls = password.parseRolls(raw);
	check(new Set(words).size === words.length, 'duplicate word');
	check(rolls.size === words.length, rolls.size, words.length);
	for (const w of words) check(/^[1-6]{5}$/.test(rolls.get(w) ?? ''), w);
	check(new Set(rolls.values()).size === rolls.size, 'duplicate roll');
	const lines = raw.split('\n').filter(Boolean).length;
	const dropped = raw.split('\n').filter((l) => /-/.test(l)).map((l) => l.split('\t')[1]);
	check(lines - words.length === 4 && show(dropped) === show(['drop-down', 'felt-tip', 't-shirt', 'yo-yo']), dropped);
	return `${lines} lines, ${words.length} words`;
});

claim('password: randomIndex is unbiased, each index from exactly floor(max/n) source values, every n <= max <= 256', () => {
	let count = 0;
	for (let max = 1; max <= 256; max++)
		for (let n = 1; n <= max; n++) {
			const hits = new Array(n).fill(0);
			const limit = password.unbiasedLimit(n, max);
			for (let v = 0; v < max; v++) {
				let calls = 0;
				const i = password.randomIndex(n, max, () => (calls++ === 0 ? v : 0));
				count++;
				if (v < limit) {
					check(calls === 1, n, max, v);
					hits[i]++;
				} else check(calls === 2 && i === 0, n, max, v);
			}
			check(hits.every((h) => h === Math.floor(max / n)), n, max, hits);
		}
	return `${count} draws`;
});

claim('recipe formatAmount: parseNumber reads its text back within 0.02 below 10 and 0.05 from 10, every multiple of 0.001 in (0, 100]', () => {
	let count = 0;
	for (let k = 1; k <= 100_000; k++) {
		const x = k / 1000;
		const back = recipe.parseNumber(recipe.formatAmount(x));
		check(Math.abs(back - x) <= (x < 10 ? 0.02 : 0.05) + 1e-9, x, recipe.formatAmount(x), back);
		count++;
	}
	return `${count} amounts`;
});

console.log(failures ? `FAILURES (${failures})` : 'ALL PASS');
process.exit(failures ? 1 : 0);
