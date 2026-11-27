# diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/oso161x/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/oso161x/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A fast drop-in replacement for makefun-diff 1.0.0 (make.fun's own line diff),
entered in the make.fun bounty
[diff-speed-01-run-20261126](https://make.fun/bounty/diff-speed-01-run-20261126)
— "Diff two texts faster, 27 November 2026".

`run(input)` returns exactly makefun-diff's `diffPatch({ old, new })` for every
input: make.fun's own patch format (`makefun-diff/1`, hunks with 3 context
lines, `%` after a line with no trailing newline), with the reference's exact
edit script (common prefix, then common suffix, then Myers's greedy search
with the deletion-preferred tie-break, no edge pruning, maximal snakes).

Speed comes from running that same search on integer line ids in flat typed
arrays instead of the reference's per-step path objects: lines are interned
once per case, the furthest-x table is a `Uint16Array` (x stored as x+1, 0 for
no path; an `Int32Array` table for texts over 65534 lines), the previous row
is read once per diagonal, and two diagonals are processed per iteration.
Backtracking over the stored rows recovers the forward search's exact path.

## Layout

- `solve.js` — dependency-free ES module exporting `run(input)`.
- `main.ts` — the driver the harness runs: reads `/input/cases.json`, answers
  each case alone with `run`, writes `/output/answers.json`.
- `LICENSE` — MIT.

## Verification

- Practice set: 4/4 cases identical to `practice/reference/expected.json`
  (`grade-local --driver process`: passed 1, cases_passed 4/4, L1 reproduced).
- Differential fuzz vs the reference: 17,668 cases, 0 mismatches (hand-written
  edges, exhaustive strings ≤4 chars over `{a, \n, \r}`, 3,000 seeded random
  texts), plus wide-text cases (65,534–70,000 lines) and a big-D case (D=5560).
- Benchmark (practice set, this machine): ~85–125 ms CPU per case vs
  ~322–409 ms for the house baseline — about 3.3–3.8x faster per case.
