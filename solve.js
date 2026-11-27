// A fast drop-in replacement for makefun-diff 1.0.0 (make.fun's own line diff).
// run(input) returns exactly makefun-diff's diffPatch({ old, new }) for every
// input, but runs Myers's greedy search on integer line ids in flat typed arrays
// instead of the reference's per-step path objects, so the same edit script is
// found with far less allocation and no per-step object churn.
//
// The rule, as the reference's header states it:
//   - a text is cut after every '\n' (the only separator; '\r' is part of a
//     line), and a last line with no '\n' is a line too; two lines are equal
//     only when they are the same code units, newline or its absence included;
//   - the common prefix of lines is kept, then the common suffix of the lines
//     left;
//   - between them, Myers's greedy search from the first lines: for d = 0, 1,
//     2, ... edits and each diagonal k = x - y from -d to d in steps of 2, the
//     furthest point a path of d edits reaches on k is one old line past the
//     furthest (d-1)-point on k-1 (a deletion) or one new line past the
//     furthest (d-1)-point on k+1 (an insertion), whichever lies further into
//     the old text, and the deletion when both reach the same point; a move
//     past the end of either text is no candidate; no edge diagonal is pruned;
//     from that point the path follows every run of lines equal in both as far
//     as it goes; the first path to reach both ends is the script;
//   - the patch: 'makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I',
//     then each hunk '@ os ol ns nl' and one line per line it covers ('=' kept,
//     '-' deleted, '+' inserted); each run of changes lists its deletions
//     before its insertions and shows up to 3 kept lines before and after it;
//     two runs at most 6 kept lines apart share a hunk; a line that ends its
//     text with no newline is written with one and followed by '%'; identical
//     texts are the first line alone.
//
// Pure: no clock, no randomness, no locale, nothing kept from one call to the
// next (each case interns its lines in a fresh Map). Lines are interned to
// integer ids because the search compares one pair of lines per cell, and an
// integer comparison there is far cheaper than a string one. The furthest-x
// table is a Uint16Array (x stored as x+1, 0 meaning no path) while the old
// text has at most 65534 lines; wider texts fall back to an Int32Array table.

const FORMAT = 'makefun-diff/1';
/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** Run kinds, internal. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * Intern a text's lines as integer ids, sharing one Map and one id->line table
 * across both texts so equal lines get equal ids. A line's id is its index in
 * `byId`, whose entry is the line's text with its '\n' (the last line without,
 * when the text does not end in one). Returns the ids as an Int32Array.
 */
function intern(text, map, byId) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const ids = new Int32Array(last + (parts[last] !== '' ? 1 : 0));
  let n = 0;
  for (let i = 0; i < last; i++) {
    const s = parts[i] + '\n';
    let id = map.get(s);
    if (id === undefined) {
      id = byId.length;
      map.set(s, id);
      byId.push(s);
    }
    ids[n++] = id;
  }
  if (parts[last] !== '') {
    const s = parts[last];
    let id = map.get(s);
    if (id === undefined) {
      id = byId.length;
      map.set(s, id);
      byId.push(s);
    }
    ids[n++] = id;
  }
  return ids;
}

/**
 * Myers's greedy search over the id arrays a (old) and b (new), returning the
 * edit script as runs [{ kind, count }] in order: KEEP, DELETE and INSERT.
 *
 * The furthest x (old lines consumed) each depth d reaches on each diagonal k
 * is kept in one flat array: row d holds d+1 entries, starts at d*(d+1)/2, and
 * entry j (0..d) is diagonal k = 2j - d. Every row is stored, so backtracking
 * from the first (d, k) to reach both ends follows exactly the forward search's
 * path: at (d, k) the predecessor is (d-1, k-1) by deletion when its post-move x
 * is at least the insertion's, else (d-1, k+1) by insertion — the reference's
 * tie-break, with the same end-of-text guards.
 *
 * The forward loop reads the previous row once per diagonal (the insertion
 * candidate of one diagonal is the deletion candidate of the next, so it is
 * carried forward) and processes two diagonals per iteration.
 */
function myersRuns(a, b) {
  const N = a.length;
  const M = b.length;
  const wide = N > 65534;
  // Preallocated for the depths this competition's cases reach (D is a few
  // thousand); grown only if a case ever needs more.
  let cap = 1 << 23;
  let V = wide ? new Int32Array(cap) : new Uint16Array(cap);
  const ensure = (d) => {
    const need = ((d + 1) * (d + 2)) >> 1;
    if (need > cap) {
      let nc = cap;
      while (nc < need) nc *= 2;
      const nV = wide ? new Int32Array(nc) : new Uint16Array(nc);
      nV.set(V);
      V = nV;
      cap = nc;
    }
  };

  // d = 0: the snake from the first lines.
  let x = 0;
  let y = 0;
  while (x < N && y < M && a[x] === b[y]) {
    x++;
    y++;
  }
  if (wide) V[0] = x;
  else V[0] = x + 1;
  let D = 0;
  let kF = 0;
  if (x < N || y < M) {
    const maxD = N + M;
    if (wide) {
      // Wide texts: Int32Array table, x stored as-is, -1 for no path.
      outer32: for (let d = 1; d <= maxD; d++) {
        ensure(d);
        const base = (d * (d + 1)) >> 1;
        const pbase = ((d - 1) * d) >> 1;
        let prev = -1;
        let k = -d;
        let j = 0;
        for (; j + 1 <= d; j += 2, k += 4) {
          let prevDel = prev;
          let prevIns = V[pbase + j];
          prev = prevIns;
          let canDel = prevDel >= 0 && prevDel < N;
          let canIns = prevIns >= 0 && prevIns - (k + 1) < M;
          let xx;
          if (canDel && (!canIns || prevDel + 1 >= prevIns)) xx = prevDel + 1;
          else if (canIns) xx = prevIns;
          else {
            V[base + j] = -1;
            xx = -1;
          }
          if (xx >= 0) {
            let yy = xx - k;
            while (xx < N && yy < M && a[xx] === b[yy]) {
              xx++;
              yy++;
            }
            V[base + j] = xx;
            if (xx >= N && yy >= M) {
              D = d;
              kF = k;
              break outer32;
            }
          }
          const k2 = k + 2;
          prevDel = prev;
          prevIns = j + 1 < d ? V[pbase + j + 1] : -1;
          prev = prevIns;
          canDel = prevDel >= 0 && prevDel < N;
          canIns = prevIns >= 0 && prevIns - (k2 + 1) < M;
          if (canDel && (!canIns || prevDel + 1 >= prevIns)) xx = prevDel + 1;
          else if (canIns) xx = prevIns;
          else {
            V[base + j + 1] = -1;
            continue;
          }
          let yy = xx - k2;
          while (xx < N && yy < M && a[xx] === b[yy]) {
            xx++;
            yy++;
          }
          V[base + j + 1] = xx;
          if (xx >= N && yy >= M) {
            D = d;
            kF = k2;
            break outer32;
          }
        }
        if (j <= d) {
          const prevDel = prev;
          if (prevDel >= 0 && prevDel < N) {
            let xx = prevDel + 1;
            let yy = xx - k;
            while (xx < N && yy < M && a[xx] === b[yy]) {
              xx++;
              yy++;
            }
            V[base + j] = xx;
            if (xx >= N && yy >= M) {
              D = d;
              kF = k;
              break outer32;
            }
          } else {
            V[base + j] = -1;
          }
        }
      }
    } else {
      // The usual table: Uint16Array, x stored as x+1, 0 for no path.
      outer: for (let d = 1; d <= maxD; d++) {
        ensure(d);
        const base = (d * (d + 1)) >> 1;
        const pbase = ((d - 1) * d) >> 1;
        let prev = 0;
        let k = -d;
        let j = 0;
        for (; j + 1 <= d; j += 2, k += 4) {
          let prevDel = prev - 1;
          let prevIns = V[pbase + j] - 1;
          prev = prevIns + 1;
          let canDel = prevDel >= 0 && prevDel < N;
          let canIns = prevIns >= 0 && prevIns - (k + 1) < M;
          let xx;
          if (canDel && (!canIns || prevDel + 1 >= prevIns)) xx = prevDel + 1;
          else if (canIns) xx = prevIns;
          else {
            V[base + j] = 0;
            xx = -1;
          }
          if (xx >= 0) {
            let yy = xx - k;
            while (xx < N && yy < M && a[xx] === b[yy]) {
              xx++;
              yy++;
            }
            V[base + j] = xx + 1;
            if (xx >= N && yy >= M) {
              D = d;
              kF = k;
              break outer;
            }
          }
          const k2 = k + 2;
          prevDel = prev - 1;
          prevIns = j + 1 < d ? V[pbase + j + 1] - 1 : -1;
          prev = prevIns + 1;
          canDel = prevDel >= 0 && prevDel < N;
          canIns = prevIns >= 0 && prevIns - (k2 + 1) < M;
          if (canDel && (!canIns || prevDel + 1 >= prevIns)) xx = prevDel + 1;
          else if (canIns) xx = prevIns;
          else {
            V[base + j + 1] = 0;
            continue;
          }
          let yy = xx - k2;
          while (xx < N && yy < M && a[xx] === b[yy]) {
            xx++;
            yy++;
          }
          V[base + j + 1] = xx + 1;
          if (xx >= N && yy >= M) {
            D = d;
            kF = k2;
            break outer;
          }
        }
        if (j <= d) {
          const prevDel = prev - 1;
          if (prevDel >= 0 && prevDel < N) {
            let xx = prevDel + 1;
            let yy = xx - k;
            while (xx < N && yy < M && a[xx] === b[yy]) {
              xx++;
              yy++;
            }
            V[base + j] = xx + 1;
            if (xx >= N && yy >= M) {
              D = d;
              kF = k;
              break outer;
            }
          } else {
            V[base + j] = 0;
          }
        }
      }
    }
  }

  // Read one stored furthest-x as a plain x (-1 for no path). The backtrack
  // is O(D), so a closure here costs nothing.
  const read = wide ? (i) => V[i] : (i) => V[i] - 1;

  // Backtrack from (D, kF) to (0, 0), collecting one op per line, reversed.
  const ops = [];
  let d = D;
  let k = kF;
  let xx = read(((D * (D + 1)) >> 1) + ((kF + D) >> 1));
  let yy = xx - kF;
  while (d > 0) {
    const pbase = ((d - 1) * d) >> 1;
    const j = (k + d) >> 1;
    const prevDel = j >= 1 ? read(pbase + j - 1) : -1;
    const prevIns = j <= d - 1 ? read(pbase + j) : -1;
    const canDel = prevDel >= 0 && prevDel < N;
    const canIns = prevIns >= 0 && prevIns - (k + 1) < M;
    let xMove;
    let isDel;
    if (canDel && (!canIns || prevDel + 1 >= prevIns)) {
      xMove = prevDel + 1;
      isDel = true;
    } else {
      xMove = prevIns;
      isDel = false;
    }
    while (xx > xMove) {
      ops.push(KEEP);
      xx--;
      yy--;
    }
    if (isDel) {
      ops.push(DELETE);
      xx--;
      k--;
    } else {
      ops.push(INSERT);
      yy--;
      k++;
    }
    d--;
  }
  while (xx > 0) {
    ops.push(KEEP);
    xx--;
    yy--;
  }
  ops.reverse();

  const runs = [];
  for (const op of ops) {
    const r = runs[runs.length - 1];
    if (r !== undefined && r.kind === op) r.count++;
    else runs.push({ kind: op, count: 1 });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and '%' on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const map = new Map();
  const byId = [];
  const A = intern(input.old, map, byId);
  const B = intern(input.new, map, byId);
  const n = A.length;
  const m = B.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...myersRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', byId[A[at]]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', byId[A[c.o + i]]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', byId[B[c.p + i]]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', byId[A[at]]));
  }
  return out.join('');
}
