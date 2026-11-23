// Turns results/runs/*.json into results/raw.csv and results/summary.md.
// No dependencies. Deterministic: bootstrap uses a fixed-seed PRNG.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runsDir = path.join(here, 'results', 'runs');
const outDir = path.join(here, 'results');

export const VARIANTS = ['off', 'empty', 'old', 'new'];
export const CPUS = [1, 6, 20];
export const SERIES = ['cold', 'warm'];
export const RESAMPLES = 1000;

// [csv column, label, unit]
export const METRICS = [
  ['dclEnd', 'DOMContentLoaded end', 'ms'],
  ['loadEnd', 'load end', 'ms'],
  ['fcp', 'FCP', 'ms'],
  ['lcp', 'LCP', 'ms'],
  ['tbt', 'TBT', 'ms'],
  ['longtaskSum', 'long task total', 'ms'],
  ['loafScriptMs', 'LoAF script time', 'ms'],
];

export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function describe(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return {
    n: sorted.length,
    median: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    iqr: quantile(sorted, 0.75) - quantile(sorted, 0.25),
  };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Percentile bootstrap CI of median(b) - median(a), resampling each group independently.
export function bootstrapMedianDiff(a, b, resamples = RESAMPLES, seed = 1) {
  const xs = a.filter(Number.isFinite);
  const ys = b.filter(Number.isFinite);
  if (!xs.length || !ys.length) return null;
  const rand = mulberry32(seed);
  const resampledMedian = arr => {
    const sample = Array.from({ length: arr.length }, () => arr[Math.floor(rand() * arr.length)]);
    return quantile(sample.sort((p, q) => p - q), 0.5);
  };
  const diffs = Array.from({ length: resamples }, () => resampledMedian(ys) - resampledMedian(xs)).sort((p, q) => p - q);
  return {
    diff: describe(ys).median - describe(xs).median,
    lo: quantile(diffs, 0.025),
    hi: quantile(diffs, 0.975),
  };
}

// "No measurable difference" when the CI crosses 0 or the effect is below the noise floor.
export function verdictOf(ci, noiseFloor) {
  if (!ci) return 'n/a';
  if (ci.lo <= 0 && ci.hi >= 0) return 'nmd';
  if (Math.abs(ci.diff) < noiseFloor) return 'nmd';
  return 'diff';
}

function loadRuns() {
  const rows = [];
  for (const file of fs.readdirSync(runsDir).sort()) {
    let m = file.match(/^(\d+)_(\d+)_(off|empty|old|new)_(cold|warm)\.json$/);
    let meta;
    if (m) meta = { page: 'heavy.html', cpu: +m[1], run: +m[2], variant: m[3], series: m[4], authoritative: true };
    else if ((m = file.match(/^real_(\d+)_(off|empty|old|new)\.json$/))) {
      meta = { page: 'www.inven.co.kr', cpu: 1, run: +m[1], variant: m[2], series: 'real', authoritative: false };
    } else continue;
    const d = JSON.parse(fs.readFileSync(path.join(runsDir, file), 'utf8'));
    const frames = d.frames ?? [];
    const f = i => frames[i] ?? {};
    // Largest LoAF script entry attributed to each frame's document (userscript evaluation lands here).
    const loafMax = i => {
      const p = f(i).path;
      if (!p || !d.loafScripts) return null;
      const durations = d.loafScripts.filter(s => s.source.endsWith(p)).map(s => s.duration);
      return durations.length ? Math.max(...durations) : 0;
    };
    rows.push({
      ...meta,
      warmup: meta.authoritative && meta.run === 1,
      file,
      dclEnd: d.dclEnd,
      loadEnd: d.loadEnd,
      fcp: d.fcp,
      lcp: d.lcp,
      tbt: d.tbt,
      longtaskCount: d.longtaskCount,
      longtaskSum: d.longtaskSum,
      longestTask: d.longestTask,
      loafScriptMs: d.loafScriptMs,
      loafNonHttpScriptMs: d.loafNonHttpScriptMs,
      calibMs: d.calibMs,
      resourceCount: d.resourceCount,
      resourcesFromCache: d.resourcesFromCache,
      framesInjected: frames.filter(x => x.injected).length,
      tsCountTotal: frames.reduce((s, x) => s + (x.tsCount ?? 0), 0),
      injectStartTop: f(0).injectStart,
      injectStartF1: f(1).injectStart,
      injectStartF2: f(2).injectStart,
      bodyTop: f(0).bodyDuration,
      bodyF1: f(1).bodyDuration,
      bodyF2: f(2).bodyDuration,
      loafMaxTop: loafMax(0),
      loafMaxF1: loafMax(1),
      loafMaxF2: loafMax(2),
      url: d.url,
    });
  }
  const order = r => [r.authoritative ? 0 : 1, r.cpu, SERIES.indexOf(r.series), VARIANTS.indexOf(r.variant), r.run];
  rows.sort((a, b) => {
    const x = order(a);
    const y = order(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  });
  // CSV line number (header is line 1) doubles as the citation id.
  rows.forEach((r, i) => { r.row = i + 2; });
  return rows;
}

const CSV_COLUMNS = ['row', 'page', 'authoritative', 'cpu', 'series', 'variant', 'run', 'warmup', 'file',
  'dclEnd', 'loadEnd', 'fcp', 'lcp', 'tbt', 'longtaskCount', 'longtaskSum', 'longestTask',
  'loafScriptMs', 'loafNonHttpScriptMs', 'calibMs', 'resourceCount', 'resourcesFromCache',
  'framesInjected', 'tsCountTotal', 'injectStartTop', 'injectStartF1', 'injectStartF2',
  'bodyTop', 'bodyF1', 'bodyF2', 'loafMaxTop', 'loafMaxF1', 'loafMaxF2', 'url'];

function toCsv(rows) {
  const cell = v => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [CSV_COLUMNS.join(','), ...rows.map(r => CSV_COLUMNS.map(c => cell(r[c])).join(','))].join('\n') + '\n';
}

const fmt = (v, digits = 1) => (Number.isFinite(v) ? v.toFixed(digits) : 'n/a');
const signed = (v, digits = 1) => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(digits)}` : 'n/a');
const pct = (d, base) => (Number.isFinite(d) && base ? `${signed((d / base) * 100)}%` : 'n/a');
const rangeOf = rs => {
  if (!rs.length) return '—';
  const ids = rs.map(r => r.row).sort((a, b) => a - b);
  return ids[ids.length - 1] - ids[0] + 1 === ids.length ? `${ids[0]}–${ids[ids.length - 1]}` : ids.join(',');
};

export function analyze(rows) {
  const used = rows.filter(r => !r.warmup);
  const cell = (page, cpu, series, variant) =>
    used.filter(r => r.page === page && r.cpu === cpu && r.series === series && r.variant === variant);
  const results = [];
  let seed = 1;
  const pages = [
    ...CPUS.flatMap(cpu => SERIES.map(series => ({ page: 'heavy.html', cpu, series }))),
    { page: 'www.inven.co.kr', cpu: 1, series: 'real' },
  ];
  for (const { page, cpu, series } of pages) {
    const groups = Object.fromEntries(VARIANTS.map(v => [v, cell(page, cpu, series, v)]));
    if (!groups.off.length) continue;
    for (const [key, label, unit] of [...METRICS, ['injectStartTop', 'top-frame inject start', 'ms']]) {
      const vals = Object.fromEntries(VARIANTS.map(v => [v, groups[v].map(r => r[key])]));
      const stats = Object.fromEntries(VARIANTS.map(v => [v, describe(vals[v])]));
      const noiseFloor = stats.off.iqr;
      const cmp = (a, b) => {
        const ci = bootstrapMedianDiff(vals[a], vals[b], RESAMPLES, seed++);
        return ci && { ...ci, verdict: verdictOf(ci, noiseFloor), base: stats[a].median };
      };
      results.push({
        page, cpu, series, key, label, unit, stats, noiseFloor,
        rows: Object.fromEntries(VARIANTS.map(v => [v, rangeOf(groups[v])])),
        oldOff: cmp('off', 'old'),
        newOff: cmp('off', 'new'),
        newOld: cmp('old', 'new'),
        oldEmpty: cmp('empty', 'old'),
        newEmpty: cmp('empty', 'new'),
      });
    }
  }
  return { used, results, cell };
}

const deltaCell = c => {
  if (!c) return 'n/a';
  const body = `${signed(c.diff)} ms / ${pct(c.diff, c.base)}`;
  return c.verdict === 'nmd' ? `no measurable difference (${body})` : `**${body}**`;
};
const ciCell = c => (c ? `[${signed(c.lo)}, ${signed(c.hi)}]` : 'n/a');

function mainTable(res, page, cpu, series) {
  const lines = [
    '| page | metric | cpu | off (median) | empty | old | new | old−off ms / % | new−off ms / % | new vs old ms / % | CI 95% (old−off; new−off; new−old) |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  const sel = res.filter(r => r.page === page && r.cpu === cpu && r.series === series);
  for (const r of sel) {
    const s = v => `${fmt(r.stats[v].median)} (p95 ${fmt(r.stats[v].p95)}, IQR ${fmt(r.stats[v].iqr)})`;
    lines.push(`| ${page} | ${r.label} | ${cpu}× | ${s('off')} | ${s('empty')} | ${s('old')} | ${s('new')} | ${deltaCell(r.oldOff)} | ${deltaCell(r.newOff)} | ${deltaCell(r.newOld)} | ${ciCell(r.oldOff)}; ${ciCell(r.newOff)}; ${ciCell(r.newOld)} |`);
  }
  const rows = sel[0]?.rows ?? {};
  lines.push('', `CSV rows (raw.csv line numbers): off ${rows.off}, empty ${rows.empty}, old ${rows.old}, new ${rows.new}. n = ${sel[0]?.stats.off.n ?? 0} per variant.`);
  return lines.join('\n');
}

function frameTable(used) {
  const lines = [
    '| cpu | series | variant | frames per page (injected) | largest script task per frame, top / if1 / if2 (median ms) | cost per frame vs empty (median ms) | script-task total per page vs empty (median ms) | inject start top / if1 / if2 (median ms) | body exec per frame top / if1 / if2 (median ms) | CSV rows |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  const loafSum = r => (r.loafMaxTop ?? 0) + (r.loafMaxF1 ?? 0) + (r.loafMaxF2 ?? 0);
  for (const cpu of CPUS) for (const series of SERIES) {
    const group = v => used.filter(r => r.page === 'heavy.html' && r.cpu === cpu && r.series === series && r.variant === v);
    const emptyTotal = describe(group('empty').map(loafSum)).median;
    for (const v of VARIANTS) {
      const g = group(v);
      const med = k => describe(g.map(r => r[k])).median;
      if (v === 'off') {
        lines.push(`| ${cpu}× | ${series} | off | 0 | ${fmt(med('loafMaxTop'))} / ${fmt(med('loafMaxF1'))} / ${fmt(med('loafMaxF2'))} | — | — | n/a | n/a | ${rangeOf(g)} |`);
        continue;
      }
      const total = describe(g.map(loafSum)).median;
      const perFrame = v === 'empty' ? '—' : signed((total - emptyTotal) / 3);
      const perPage = v === 'empty' ? '—' : signed(total - emptyTotal);
      lines.push(`| ${cpu}× | ${series} | ${v} | ${fmt(med('framesInjected'), 0)} of 3 | ${fmt(med('loafMaxTop'))} / ${fmt(med('loafMaxF1'))} / ${fmt(med('loafMaxF2'))} | ${perFrame} | ${perPage} | ${fmt(med('injectStartTop'))} / ${fmt(med('injectStartF1'))} / ${fmt(med('injectStartF2'))} | ${fmt(med('bodyTop'), 2)} / ${fmt(med('bodyF1'), 2)} / ${fmt(med('bodyF2'), 2)} | ${rangeOf(g)} |`);
    }
  }
  return lines.join('\n');
}

function breakdownTable(res, manifest, used) {
  const lines = [
    '| cpu | series | variant | `@match` entries | userscript bytes | inject: nav start → `ts:inject-start`, top frame (median ms) | Δ inject vs empty (CI 95%) | list parse proxy: script task per frame vs empty (median ms) | matcher init | body exec, top frame (median ms) |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  const loafSum = r => (r.loafMaxTop ?? 0) + (r.loafMaxF1 ?? 0) + (r.loafMaxF2 ?? 0);
  for (const cpu of CPUS) for (const series of SERIES) {
    const r = res.find(x => x.page === 'heavy.html' && x.cpu === cpu && x.series === series && x.key === 'injectStartTop');
    const group = v => used.filter(x => x.page === 'heavy.html' && x.cpu === cpu && x.series === series && x.variant === v);
    const emptyTotal = describe(group('empty').map(loafSum)).median;
    for (const v of ['empty', 'old', 'new']) {
      const m = manifest[v];
      const d = v === 'old' ? r.oldEmpty : v === 'new' ? r.newEmpty : null;
      const dcell = d ? `${d.verdict === 'nmd' ? 'no measurable difference ' : ''}${signed(d.diff)} ${ciCell(d)}` : '—';
      const parse = v === 'empty' ? '—' : signed((describe(group(v).map(loafSum)).median - emptyTotal) / 3);
      const body = describe(group(v).map(x => x.bodyTop)).median;
      lines.push(`| ${cpu}× | ${series} | ${v} | ${m.productMatchEntries + m.fixtureMatchEntries} | ${m.userscriptBytes} | ${fmt(r.stats[v].median)} | ${dcell} | ${parse} | not measurable in-page | ${fmt(body, 2)} |`);
    }
  }
  return lines.join('\n');
}

function realTable(res) {
  const lines = [
    '| page | metric | cpu | n | off | empty | old | new | old−off ms | new−off ms | new−old ms |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  const sel = res.filter(r => r.series === 'real');
  for (const r of sel) {
    lines.push(`| ${r.page} | ${r.label} | 1× | ${r.stats.off.n} | ${fmt(r.stats.off.median)} | ${fmt(r.stats.empty.median)} | ${fmt(r.stats.old.median)} | ${fmt(r.stats.new.median)} | ${signed(r.oldOff?.diff)} | ${signed(r.newOff?.diff)} | ${signed(r.newOld?.diff)} |`);
  }
  const rows = sel[0]?.rows ?? {};
  lines.push('', `CSV rows: off ${rows.off}, empty ${rows.empty}, old ${rows.old}, new ${rows.new}.`);
  return lines.join('\n');
}

export function render({ results, used }, manifest, env, extra = '') {
  const out = [];
  out.push('# TinyShield domain-list cost: summary', '');
  out.push('> Generated by `bench/analyze.mjs` from `results/raw.csv`. Every number cites raw.csv line numbers.',
    '> Run #1 of each cell is warm-up and excluded (rows kept in raw.csv with `warmup=true`).', '');
  out.push('## 1. Environment', '');
  for (const [k, v] of env) out.push(`- **${k}:** ${v}`);
  out.push('');
  out.push('## 2. Page-load metrics per CPU level', '');
  out.push('Cells: median (p95, IQR) over n = 11 runs. Deltas: difference of medians, bootstrap 95% CI with 1000 resamples.',
    '"no measurable difference" = CI crosses 0 or |Δ| is below the `off` IQR of that row (noise floor).',
    'Bold deltas are measurable. `old` = 4.0.16 list (32,210 `@match`), `new` = 4.1.0 list (20,196 `@match`).', '');
  for (const cpu of CPUS) for (const series of SERIES) {
    out.push(`### CPU ${cpu}× — ${series} series`, '', mainTable(results, 'heavy.html', cpu, series), '');
  }
  out.push('### Real-site sanity check (NON-AUTHORITATIVE)', '',
    'www.inven.co.kr (on both lists), CPU 1×, 3 interleaved repeats per variant, live network and HTTP cache warm.',
    'n = 3 is too few for confidence intervals; only medians are shown and no verdict is drawn from this table.', '',
    realTable(results), '');
  out.push('## 3. Cost per frame, frames per page, matcher total per page load', '',
    'Fixture: heavy.html with 2 same-origin iframes = 3 frames per page load. `inject start` is relative to each frame\'s own time origin.',
    '**Cost per frame** = the largest Long Animation Frame script entry attributed to that frame\'s document',
    '(where the userscript evaluation lands; the page\'s own scripts are ≤ ~35 ms at 20×), minus the `empty` variant.',
    '**Matcher total per page load: not measurable in-page.** The `@match` list is evaluated by Chrome (via Violentmonkey\'s',
    '`chrome.userScripts` registration) before the script runs, so there is no in-script lookup to time. The closest',
    'observable is "script-task total per page vs empty", which is the list-proportional cost summed over the 3 frames.', '',
    frameTable(used), '');
  out.push('## 4. Inject / parse / matcher-init breakdown', '',
    'This replaces AG-62228\'s "Build Set / Divide string / Lookup table". The shipped userscript has no runtime domain string:',
    'the list exists only as `@match` metadata. **Matcher init/lookup** happens in Chrome\'s URL matcher (registered by the',
    'manager) and cannot be timed from the page. **List parse** has no in-script counterpart either; the proxy shown is the',
    'per-frame script task above `empty`, which scales with userscript bytes (old/new ratio ≈ byte ratio 1.56) and is',
    'consistent with the whole source, metadata block included, being delivered and compiled in every frame.',
    'LoAF only reports frames ≥ 50 ms, so at 1× this proxy is mostly below detection (0 = not observed, not "free").',
    `The script body is byte-identical across empty/old/new (sha256 ${manifest.empty.bodySha256.slice(0, 12)}…), so any old/new difference comes from the list alone.`, '',
    breakdownTable(results, manifest, used), '');
  out.push(extra);
  return out.join('\n');
}

export function noiseFloorSection(results) {
  const lines = ['## 6. Noise floor', '',
    'Observed run-to-run IQR of the `off` cell (no userscript). Differences smaller than this are not meaningful.', '',
    '| cpu | series | DCL end | load end | FCP | LCP | TBT | top-frame inject start (empty) |', '|---|---|---|---|---|---|---|---|'];
  for (const cpu of CPUS) for (const series of SERIES) {
    const g = k => results.find(r => r.page === 'heavy.html' && r.cpu === cpu && r.series === series && r.key === k);
    const inj = g('injectStartTop').stats.empty.iqr;
    lines.push(`| ${cpu}× | ${series} | ${fmt(g('dclEnd').noiseFloor)} | ${fmt(g('loadEnd').noiseFloor)} | ${fmt(g('fcp').noiseFloor)} | ${fmt(g('lcp').noiseFloor)} | ${fmt(g('tbt').noiseFloor)} | ${fmt(inj)} |`);
  }
  return lines.join('\n');
}

function main() {
  const rows = loadRuns();
  fs.writeFileSync(path.join(outDir, 'raw.csv'), toCsv(rows));
  const analysis = analyze(rows);
  fs.writeFileSync(path.join(outDir, 'stats.json'), JSON.stringify(analysis.results, null, 2));
  const manifest = JSON.parse(fs.readFileSync(path.join(here, 'dist', 'manifest.json'), 'utf8'));
  const env = JSON.parse(fs.readFileSync(path.join(here, 'env.json'), 'utf8'));
  const verdictPath = path.join(outDir, 'verdict.md');
  const verdict = fs.existsSync(verdictPath) ? fs.readFileSync(verdictPath, 'utf8').trim() : '## 5. Verdict\n\n(pending)';
  const md = render(analysis, manifest, Object.entries(env), `${verdict}\n\n${noiseFloorSection(analysis.results)}\n`);
  fs.writeFileSync(path.join(outDir, 'summary.md'), md);
  console.log(`rows=${rows.length} used=${analysis.used.length} results=${analysis.results.length}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
