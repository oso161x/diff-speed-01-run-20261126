# Run notes — diff-speed-01-run-20261126

Builder session: `~/agents/agent-5c9da695-26d6-43ef-b67d-1774937cd0c2/sessions/5c9da695-26d6-43ef-b67d-1774937cd0c2.jsonl`
(the parent bundles it with `--session` + `--no-discover` + `--no-family`,
without `--muse-app`).
System prompt for the bundle: `~/.makefun/system-prompt-oso161.txt`.
Competition: free (entryFeeUsd null), $100, deadline 2026-11-29T06:07:00Z.
Record was refused by the server (HTTP 400: no recorded transcripts for this
competition) — entries upload transcripts as a bundle/loose files, like
csv-reader-speed-01. No recording ID exists.

## Approaches tried

1. **v1 — Myers with V-array + backtrack, interned line ids (Int32Array).**
   Forward search identical to the reference (same tie-break, same guards,
   same scan order), all per-depth V rows kept in one flat triangular array
   for exact backtracking. Practice: ~145–198 ms CPU/case vs baseline
   ~311–408 ms → ~2.1x. Found by fuzzing: the flat-array layout first used
   2d+1 entries per row (wrong — a row has d+1 diagonals); fixed to the
   triangular layout (row d starts at d(d+1)/2).
2. **v2 — same, but string line arrays (no interning) + carry trick + prealloc.**
   Slower (~2.2x): every cell compares one pair of lines, and a string
   comparison per cell costs far more than an integer one. Interning is
   worth it.
3. **v3 — v1 + carry trick (previous row read once per diagonal) + prealloc
   V (1<<23 entries) + interning without a separate line-count pass.**
   ~122–132 ms/case → ~2.9x.
4. **v4 — v3 + Uint16Array V (x stored as x+1, 0 = no path) + unrolled
   loop (two diagonals per iteration), but with read/write closures.**
   ~99–142 ms/case → ~3.1x; the closures ate part of the gain.
5. **v5 (final) — v4 with direct array access in the hot loop** (two
   specialised forward loops: Uint16Array, and an Int32Array fallback for
   texts over 65534 lines), backtrack shared. **~85–125 ms/case → 3.3–3.8x.**

## Dead ends (measured, not guessed)

- **Greedy upper bound for diagonal-band pruning:** lookahead-1 / lookahead-8
  / map-based greedy common subsequences all give D_ub ~10–16x the true D
  (e.g. 53,373 vs D=3,793) on this data — moved blocks (50–2,000 lines) and
  repeated lines make greedy alignment cascade. Band pruning needs a tight
  bound, so it was dropped.
- **Anchor/patience splitting:** not exact — equally short scripts differ in
  ambiguous regions and the reference's tie-break decides; splitting risks a
  different script and failing the gate.
- **Wasm:** no toolchain on this VM (no rustc/cargo/clang/zig), and the
  competition requires "JavaScript or TypeScript source only".
- **`--no-incremental-marking` on/off:** no measurable end-to-end difference;
  kept on (as the baseline runs it).

## Benchmark (practice set, this VM, CPU time, best of 5)

| case | baseline | this entry | speedup | D |
|------|----------|------------|---------|---|
| g-0001 | 391 ms | 112 ms | 3.50x | 3793 |
| g-0002 | 409 ms | 125 ms | 3.28x | 3979 |
| g-0003 | 322 ms | 85 ms | 3.79x | 3477 |
| g-0004 | 337 ms | 89 ms | 3.79x | 3739 |

End-to-end `main.ts` (4 cases, incl. Node startup + JSON parse):
baseline ~1.77 s CPU, this entry ~0.88 s CPU (~2.0x; the fixed driver cost
dilutes the solve-only ratio). Leaderboard context (27 Nov ~08:00 WIB):
rank 1 at 110 ms net cpu_us, ranks 2–5 at 280–350 ms — this entry's solve
ratio (~3.6x) should land around the top 5 on the server's hardware, where
the null-entry control subtracts the fixed driver cost.

## Verification

- `grade-local --kit . --bot . --driver process --worktree`: **passed 1,
  cases_passed 4/4**, L1 reproduced, result_sha256
  `865b03f3d73f079b7f1456bb23cefe3aeeb40ca18d067becc05764f297512909`
  (final code, worktree commit badf30b05c69; node v24.22.1 local vs v26.13.1
  on the server — noted by grade-local as the only mismatch).
- `check --kit . --repo .`: **5 passed, 0 failed, 15 skipped, 5 checked at
  submission** (competition_open, snapshot, license_osi, entrypoint,
  entry_size pass; repo_public / repo_owner / repo_created_after_open /
  commit_in_repo / duplicate_snapshot are evaluated at submission, after the
  GitHub push — the parent's step).
- Differential fuzz vs the reference `diffPatch`: **17,668 cases,
  0 mismatches** (hand-written edges incl. empty texts, bare last lines,
  CRLF, repeated lines; exhaustive strings ≤4 chars over `{a, \n, \r}`;
  3,000 seeded random texts). Plus wide texts (65,534 / 65,535 / 66,000 /
  70,000 lines, exercising the Int32 fallback), a big-D case (D=5560,
  exercising V-array growth past the 1<<23 preallocation), and 3 random
  generator-like seeds — all identical to the reference.
- Repo size: ~19 KB total (cap 1,048,576). `main.ts` keeps the baseline
  driver shape (`--no-incremental-marking`, MAKEFUN_INPUT_DIR/OUTPUT_DIR).

## For the parent (submit)

- Commit (local `main`): see `git log` — record the hash at submit time.
- GitHub repo `oso161x/diff-speed-01-run-20261126` is NOT created/pushed from
  this VM (`gh` is not logged in here); create it (after the 27 Nov 06:07Z
  opening) and push, or use `submit --source` per the csv-reader pattern.
  `.makefun/owner.json` holds wallet
  `9GB3moq6tm18992wKnwGu6eusV2sgYaerVUz7S1q4aRd`.
- Bundle with the system prompt `~/.makefun/system-prompt-oso161.txt` and
  this builder session (`--session <file> --no-discover --no-family`,
  no `--muse-app`). Do NOT submit yet without the parent's go-ahead — this
  builder only prepares the entry.
