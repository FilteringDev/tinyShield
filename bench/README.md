# tinyShield `@match` list cost benchmark

Measures what the userscript's `@match` domain list costs a page load. It compares
4.0.16 (32,210 rules) with 4.1.0 / PR #116 (20,196 rules), against two controls:
no script (`off`) and the same script with no list (`empty`).

**Results:** [`results/summary.md`](results/summary.md). The verdict is section 5; the raw data is `results/raw.csv`.

## Layout

| path | what |
|---|---|
| `inputs/` | Pinned published userscripts, sha256-checked by the builder (from npm `@filteringdev/tinyshield@4.0.16` / `@4.1.0`) |
| `build-variants.mjs` | Writes `dist/{off,empty,old,new}/` and `dist/manifest.json`. The body is identical in all variants; only `@match` differs. Adds `http://localhost/*` and the `ts:inject-start` / `ts:body` instrumentation |
| `server.mjs` | Local fixture on `:8765`: `pages/heavy.html` (~208 KB HTML, 40 SVGs, 2 same-origin iframes, `app.js`), no external requests |
| `harvest.js` | Runs in the page after load and collects nav timing, paint, LCP, TBT, LoAF and `__ts` per frame |
| `guard.mjs` | Offline check that old and new matching agree semantically, using a Chrome-style `@match` implementation |
| `analyze.mjs` | `results/runs/*.json` → `raw.csv`, `stats.json`, `summary.md` (verdict text comes from `results/verdict.md`) |
| `results/runs/` | 300 raw runs: 288 matrix runs plus 12 inven.co.kr sanity runs |

`dist/` is git-ignored (root `.gitignore`). Recreate it with `npm run build`.

## Reproduce

1. `npm run build && npm test && npm run serve`.
2. Create 4 Chrome profiles. Install Violentmonkey 2.50.0 in each, enable **Allow user scripts** on its
   extension page, then **reload Violentmonkey**. Without the reload it injects nothing.
3. In the `empty` / `old` / `new` profiles, install
   `http://localhost:8765/dist/<variant>/tinyShield.user.js`. Leave `off` with no script.
4. Open one tab per profile and connect `chrome-devtools-mcp --autoConnect`.
5. For each CPU rate (1×, 6×, 20×; set with `emulate` on every tab) and run r = 1…12, go through the
   variants in interleaved order:
   - navigate to `/pages/heavy.html?r=c<cpu>-r<r>-<variant>` (cold: a never-seen URL, so nothing is cached);
   - evaluate `harvest.js`;
   - navigate to the same URL again (warm: fixture responses are cacheable for 1 h), then harvest again;
   - save each result as `results/runs/<cpu>_<r>_<variant>_<cold|warm>.json`.
   Run 1 of each cell is warm-up: it is kept in raw.csv and excluded from the stats.
   **Issue MCP calls strictly one at a time.** Parallel `navigate_page` / `evaluate_script` calls run out
   of order and mix up results between tabs.
6. `npm run analyze`.

## Environment

Apple M3 Pro (11 cores), 18 GiB, macOS 27.2.1. Chrome 157.0.8103.80, Violentmonkey 2.50.0,
chrome-devtools-mcp 1.13.0, Node v26.13.1. Full details are in `env.json` and section 1 of the summary.
Wall time: matrix measurement plus guards plus real-site runs took about 1 h (10:50–11:52 KST).

## Deviations from the original spec

- **Violentmonkey instead of CDP script injection.** The list exists only as `@match` metadata, so a
  real manager is needed to exercise it.
- **Reused profiles.** "Cold" means a unique URL (empty HTTP cache for that URL), not a fresh profile.
  Extension and V8 code caches may persist between runs.
- **No in-script list parse, matcher init or lookup metric.** The shipped script has no runtime list.
  Matching happens in Chrome/Violentmonkey and is reported as not measurable. LoAF per-frame script
  time is used as a proxy, and DevTools traces were skipped in favour of LoAF. Manager-internal timing
  is N/A.
- **Inputs.** old is the published 4.0.16 artifact (tag commit 9b9be1e), not a build of the PR base 46ddbaf.
  new is 4.1.0 = HEAD 3c8fd00, which has 20,196 rules rather than 20,180 because of the wildcard suffix fix.
  `@updateURL` and `@downloadURL` were stripped so the manager can't auto-update the variants.
- AG-62228 was inaccessible, so section 4 uses this repo's actual structure instead of its
  "Build Set / Divide string / Lookup table" breakdown.
- The branch name differs from the spec.

## Guards

- **(a) Live injection:** www.inven.co.kr injects in old and new, and not in off or empty.
  `*://woxikon.*/*` (new-only wildcard form) injects on www.woxikon.at, so Violentmonkey honours `name.*`.
- **(b) Offline semantics (`guard.mjs`, `results/guard.json`): PASS.** Uppercase and trailing-dot hosts
  behave like the base host in both lists.
- **Coverage drift (reported, not a failure):** of 16,201 probe hosts, 5,084 hosts across 44 names
  (e.g. `fourfourtwo.*` TLD expansions) match old only, and 48 hosts (e.g. androidauthority.com, UK regional news)
  match new only. This is a list-content change in 4.1.0, not a matcher bug.
- **Real site:** inven.co.kr runs (n = 3, CPU 1×) are reported but are too noisy to draw conclusions from.
