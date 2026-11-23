// Offline functional guard for the old/new @match lists.
//
// Applies match-pattern semantics (Chrome host matching plus the userscript
// `name.*` TLD wildcard) to every concrete host derived from either list.
// Fails if near-miss hosts break matching semantics in either variant:
//   - an uppercase host must behave like the lowercase host (URL parsing)
//   - a trailing-dot host must behave like the host without the dot
// `not<host>` matches and old/new coverage drift are reported, not failed:
// they describe list content rather than matching behaviour.
// Output: results/guard.json and a short console report. Exit 1 on failure.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUserscript } from './build-variants.mjs';

const BENCH_DIR = dirname(fileURLToPath(import.meta.url));

export function compile(matches) {
  const exact = new Set();
  const suffix = new Set();
  const tldExact = new Set();
  const tldSuffix = new Set();
  for (const pattern of matches) {
    const m = pattern.match(/^(\*|https?):\/\/([^/]+)\/\*$/);
    if (!m) throw new Error(`Unsupported @match: ${pattern}`);
    let host = m[2].toLowerCase();
    const sub = host.startsWith('*.');
    if (sub) host = host.slice(2);
    const tld = host.endsWith('.*');
    if (tld) host = host.slice(0, -2);
    (tld ? (sub ? tldSuffix : tldExact) : (sub ? suffix : exact)).add(host);
  }
  return { exact, suffix, tldExact, tldSuffix };
}

// Normalise the way the URL parser and Chrome's host matcher do.
export function normaliseHost(host) {
  let h = new URL(`https://${host}/`).hostname;
  if (h.endsWith('.')) h = h.slice(0, -1);
  return h;
}

export function matches(list, rawHost) {
  const host = normaliseHost(rawHost);
  if (list.exact.has(host)) return true;
  const labels = host.split('.');
  for (let i = 0; i < labels.length; i++) {
    const tail = labels.slice(i).join('.');
    if (list.suffix.has(tail)) return true;
    // `name.*` — `name` followed by one or more remaining (TLD) labels.
    for (let j = i + 1; j < labels.length; j++) {
      const name = labels.slice(i, j).join('.');
      if ((i === 0 && list.tldExact.has(name)) || list.tldSuffix.has(name)) return true;
    }
  }
  return false;
}

function hostsFrom(matchList) {
  const out = new Set();
  for (const p of matchList) {
    let host = p.replace(/^[^:]+:\/\//, '').replace(/\/\*$/, '').toLowerCase().replace(/^\*\./, '');
    if (host.endsWith('.*')) host = host.slice(0, -2) + '.com';
    out.add(host);
  }
  return out;
}

async function main() {
  const load = async name => parseUserscript(await readFile(join(BENCH_DIR, 'inputs', name), 'utf8'));
  const old = await load('tinyShield-4.0.16.user.js');
  const neu = await load('tinyShield-4.1.0.user.js');
  const lists = { old: compile(old.matches), new: compile(neu.matches) };
  const hosts = new Set([...hostsFrom(old.matches), ...hostsFrom(neu.matches)]);

  const cases = {
    host: h => h,
    www: h => `www.${h}`,
    not: h => `not${h}`,
    upper: h => h.toUpperCase(),
    trailingDot: h => `${h}.`,
  };
  const report = { hosts: hosts.size, cases: {}, failures: [] };
  for (const [kind, make] of Object.entries(cases)) {
    const c = { checked: 0, old: 0, new: 0, agree: 0, onlyOld: [], onlyNew: [] };
    for (const h of hosts) {
      const test = make(h);
      const o = matches(lists.old, test);
      const n = matches(lists.new, test);
      c.checked++;
      if (o) c.old++;
      if (n) c.new++;
      if (o === n) c.agree++;
      else (o ? c.onlyOld : c.onlyNew).push(test);
      for (const [v, r] of [['old', o], ['new', n]]) {
        const base = matches(lists[v], h);
        if ((kind === 'upper' || kind === 'trailingDot') && r !== base) {
          report.failures.push(`${v}: ${kind} ${test} -> ${r}, base ${base}`);
        }
      }
    }
    c.onlyOldSample = c.onlyOld.slice(0, 10);
    c.onlyNewSample = c.onlyNew.slice(0, 10);
    c.onlyOld = c.onlyOld.length;
    c.onlyNew = c.onlyNew.length;
    report.cases[kind] = c;
  }
  // Coverage drift is a list-content finding, not a matching-semantics failure.
  const lost = [...hosts].filter(h => matches(lists.old, h) && !matches(lists.new, h));
  const byName = {};
  for (const h of lost) byName[h.split('.')[0]] = (byName[h.split('.')[0]] || 0) + 1;
  report.coverage = {
    lostInNew: lost.length,
    lostNames: Object.keys(byName).length,
    lostByName: Object.fromEntries(Object.entries(byName).sort((a, b) => b[1] - a[1])),
    gainedInNew: report.cases.host.onlyNew,
    gainedSample: report.cases.host.onlyNewSample,
  };
  // `not<host>` must only match where some rule covers that exact host.
  report.notMatches = { old: report.cases.not.old, new: report.cases.not.new };

  await writeFile(join(BENCH_DIR, 'results', 'guard.json'), JSON.stringify(report, null, 2) + '\n');
  for (const [kind, c] of Object.entries(report.cases)) {
    console.log(`${kind.padEnd(12)} checked=${c.checked} old=${c.old} new=${c.new} agree=${c.agree} onlyOld=${c.onlyOld} onlyNew=${c.onlyNew}`);
  }
  console.log(`coverage: ${report.coverage.lostInNew} hosts (${report.coverage.lostNames} names) match old only; ${report.coverage.gainedInNew} match new only`);
  console.log(report.failures.length ? `FAIL\n${report.failures.slice(0, 20).join('\n')}` : 'PASS (matching semantics)');
  process.exitCode = report.failures.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
