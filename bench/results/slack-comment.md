**tinyShield `@match` list cost: benchmark results** (Chrome 157 + Violentmonkey 2.50, local fixture with 3 frames, n = 11/cell, medians, 95% bootstrap CI)

| CPU | series | load end: off → old (4.0.16, 32,210) | → new (4.1.0, 20,196) | new vs old |
|---|---|---|---|---|
| 1× | cold | 146 → 217 ms (+49%) | 192 ms (+31%) | −26 ms |
| 1× | warm | 97 → 150 ms (+55%) | 148 ms (+53%) | no measurable difference |
| 6× | warm | 501 → 974 ms (+94%) | 830 ms (+66%) | −144 ms |
| 20× | cold | 3359 → 4961 ms (+48%) | 4125 ms (+23%) | −836 ms |
| 20× | warm | 1925 → 3645 ms (+89%) | 3128 ms (+63%) | −516 ms |

- **The problem is real.** `load` regresses at every CPU level. DCL and FCP regress too from 6× warm (FCP +67%) and at 20× (FCP warm +105%). TBT doesn't show it.
- **Cost is per frame and scales with script size:** one long script task per frame of about 241 ms (old) / 150 ms (new) above `empty` at 20×. The old/new ratio matches the userscript byte ratio (1.56).
- **PR #116 reduces it by about 38% per frame** but doesn't remove it: new is still +63% `load` at 20× warm.
- Coverage note: 4.1.0 no longer matches 5,084 TLD-expanded hosts (44 names, e.g. `fourfourtwo.*`) that 4.0.16 did. That is a list change, not a matcher bug.

Full tables: `bench/results/summary.md`; method and deviations: `bench/README.md`.
