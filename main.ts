// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
//
// Strategy: exact line solving (forward/backward DP over block placements)
// + propagation to a fixed point + single-cell probing (both values tried;
// a contradicting value forces the other, cells both trials agree on are
// forced) + backtracking search over the placements of the most constrained
// undecided line. Deterministic: every budget is a node count, never the
// wall clock, so two executions write byte-identical output. A global work
// cap bounds the whole run far inside the 60 s wall. Node 22, plain
// JavaScript (erasable TypeScript), no dependencies.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// Deterministic global work budget across the whole run (probe trials +
// search nodes). It bounds the total wall time no matter how hard the
// drawn set is: at the practice rate (~0.1 ms a work unit) 100,000 units
// is roughly 10 s here, far inside the 60 s wall even on a slower grader.
let globalWork = 0;
const GLOBAL_WORK_CAP = 100000;

// ---- exact line solver -------------------------------------------------
// A line is an Int8Array of length n holding UNKNOWN/FILLED/EMPTY plus its
// clue list (block lengths). lineForced computes, for every cell, whether it
// is filled in every placement consistent with the clues and the known
// cells, empty in every placement, or undecided. It returns false when no
// placement is consistent (a contradiction).
//
// pref[i][j]: the first j blocks fit in the first i cells (cells 0..i-1).
// suff[i][j]: blocks j..m-1 fit in cells i..n-1.
// A cell x can be empty when some j has pref[x][j] and suff[x+1][j]; it can
// be filled when some block j placed at s covers x with the blocks before
// and after it fitting on either side.
const MAXS = 256;
let pref = new Uint8Array(MAXS * MAXS);
let suff = new Uint8Array(MAXS * MAXS);
let cntArr = new Float64Array(MAXS * MAXS);
const emptyPref = new Int32Array(MAXS + 1);
const filledPref = new Int32Array(MAXS + 1);

function ensureScratch(n, m) {
  const need = (n + 1) * (m + 1);
  if (pref.length < need) {
    pref = new Uint8Array(need);
    suff = new Uint8Array(need);
    cntArr = new Float64Array(need);
  }
}

function fillEmptyPref(known, n) {
  emptyPref[0] = 0;
  filledPref[0] = 0;
  for (let i = 0; i < n; i++) {
    emptyPref[i + 1] = emptyPref[i] + (known[i] === EMPTY ? 1 : 0);
    filledPref[i + 1] = filledPref[i] + (known[i] === FILLED ? 1 : 0);
  }
}

function lineMatchesClues(known, n, clues) {
  let b = 0;
  let run = 0;
  for (let i = 0; i <= n; i++) {
    if (i < n && known[i] === FILLED) { run++; continue; }
    if (run > 0) {
      if (b >= clues.length || clues[b] !== run) return false;
      b++;
      run = 0;
    }
  }
  return b === clues.length;
}

function lineForced(known, n, clues, forced) {
  const m = clues.length;
  let hasUnknown = false;
  for (let i = 0; i < n; i++) if (known[i] === UNKNOWN) { hasUnknown = true; break; }
  if (!hasUnknown) {
    for (let i = 0; i < n; i++) forced[i] = known[i];
    return lineMatchesClues(known, n, clues);
  }
  ensureScratch(n, m);
  const W = m + 1;
  fillEmptyPref(known, n);
  pref.fill(0, 0, (n + 1) * W);
  pref[0] = 1;
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      let v = 0;
      if (known[i - 1] !== FILLED && pref[(i - 1) * W + j]) v = 1;
      if (j > 0) {
        const L = clues[j - 1];
        if (i >= L && emptyPref[i] - emptyPref[i - L] === 0) {
          if (i - L === 0) { if (j - 1 === 0) v = 1; }
          else if (known[i - L - 1] !== FILLED && pref[(i - L - 1) * W + j - 1]) v = 1;
        }
      }
      pref[i * W + j] = v;
    }
  }
  if (!pref[n * W + m]) return false;
  suff.fill(0, 0, (n + 1) * W);
  suff[n * W + m] = 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      let v = 0;
      if (known[i] !== FILLED && suff[(i + 1) * W + j]) v = 1;
      if (j < m) {
        const L = clues[j];
        if (i + L <= n && emptyPref[i + L] - emptyPref[i] === 0) {
          if (i + L === n) { if (j + 1 === m) v = 1; }
          else if (known[i + L] !== FILLED && suff[(i + L + 1) * W + j + 1]) v = 1;
        }
      }
      suff[i * W + j] = v;
    }
  }
  for (let x = 0; x < n; x++) {
    let canE = false;
    let canF = false;
    if (known[x] !== FILLED) {
      for (let j = 0; j <= m; j++) {
        if (pref[x * W + j] && suff[(x + 1) * W + j]) { canE = true; break; }
      }
    }
    if (known[x] !== EMPTY) {
      for (let j = 0; j < m && !canF; j++) {
        const L = clues[j];
        const sMin = Math.max(0, x - L + 1);
        const sMax = Math.min(x, n - L);
        for (let s = sMin; s <= sMax; s++) {
          if (emptyPref[s + L] - emptyPref[s] !== 0) continue;
          if (j === 0) {
            // No block before this one: every cell before s must be empty.
            if (filledPref[s] !== 0) continue;
          } else {
            if (s === 0) continue;
            if (known[s - 1] === FILLED || !pref[(s - 1) * W + j]) continue;
          }
          if (s + L >= n) { if (j + 1 !== m) continue; }
          else if (known[s + L] === FILLED || !suff[(s + L + 1) * W + j + 1]) continue;
          canF = true;
          break;
        }
      }
    }
    if (!canE && !canF) return false;
    forced[x] = canF ? (canE ? UNKNOWN : FILLED) : EMPTY;
  }
  return true;
}

// Number of placements of `clues` consistent with `known`, capped at cap+1
// (so a return above cap just means "more than cap").
function countPlacements(known, n, clues, cap) {
  const m = clues.length;
  ensureScratch(n, m);
  const W = m + 1;
  fillEmptyPref(known, n);
  cntArr.fill(0, 0, (n + 1) * W);
  cntArr[0] = 1;
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      let v = 0;
      if (known[i - 1] !== FILLED) v += cntArr[(i - 1) * W + j];
      if (j > 0) {
        const L = clues[j - 1];
        if (i >= L && emptyPref[i] - emptyPref[i - L] === 0) {
          if (i - L === 0) { if (j - 1 === 0) v += 1; }
          else if (known[i - L - 1] !== FILLED) v += cntArr[(i - L - 1) * W + j - 1];
        }
      }
      cntArr[i * W + j] = v > cap ? cap + 1 : v;
    }
  }
  return cntArr[n * W + m];
}

// Enumerate every placement of `clues` consistent with `known` as full line
// value arrays (FILLED where a block covers the cell, EMPTY elsewhere).
// Only called when the count is small.
function enumPlacements(known, n, clues, out) {
  const line = new Int8Array(n);
  function rec(b, start) {
    if (b === clues.length) {
      for (let i = start; i < n; i++) {
        if (known[i] === FILLED) return;
        line[i] = EMPTY;
      }
      out.push(line.slice());
      return;
    }
    const L = clues[b];
    let rem = 0;
    for (let k = b; k < clues.length; k++) rem += clues[k];
    rem += clues.length - b - 1;
    for (let s = start; s + rem <= n; s++) {
      let ok = true;
      for (let i = start; i < s; i++) {
        if (known[i] === FILLED) { ok = false; break; }
      }
      if (!ok) break;
      for (let i = s; i < s + L; i++) {
        if (known[i] === EMPTY) { ok = false; break; }
      }
      if (!ok) continue;
      for (let i = start; i < s; i++) line[i] = EMPTY;
      for (let i = s; i < s + L; i++) line[i] = FILLED;
      if (b + 1 < clues.length) {
        if (s + L >= n || known[s + L] === FILLED) continue;
        line[s + L] = EMPTY;
        rec(b + 1, s + L + 1);
      } else {
        rec(b + 1, s + L);
      }
    }
  }
  rec(0, 0);
}

// ---- solver: propagation + search ---------------------------------------
// The grid is one Int8Array; every change is recorded on an undo trail so
// backtracking costs a revert, never a copy. Propagation runs on a worklist
// of dirty lines (rows 0..H-1, columns H..H+W-1). Search always branches
// from a fully propagated state, so on backtrack the worklist is simply
// reset to empty and the grid is reverted to the trail mark.
class Solver {
  constructor(width, height, rows, cols) {
    this.W = width;
    this.H = height;
    this.rows = rows;
    this.cols = cols;
    this.grid = new Int8Array(width * height);
    this.unknown = width * height;
    this.trailI = [];
    this.trailV = [];
    this.rowDirty = new Uint8Array(height);
    this.colDirty = new Uint8Array(width);
    this.queue = [];
    this.qhead = 0;
    this.nodes = 0;
    const maxLine = Math.max(width, height);
    this.lineKnown = new Int8Array(maxLine);
    this.forced = new Int8Array(maxLine);
  }

  setCell(idx, v, selfId) {
    const old = this.grid[idx];
    if (old === v) return;
    this.trailI.push(idx);
    this.trailV.push(old);
    this.grid[idx] = v;
    if (old === UNKNOWN) this.unknown--;
    else if (v === UNKNOWN) this.unknown++;
    const r = (idx / this.W) | 0;
    const c = idx % this.W;
    if (r !== selfId && !this.rowDirty[r]) {
      this.rowDirty[r] = 1;
      this.queue.push(r);
    }
    if (this.H + c !== selfId && !this.colDirty[c]) {
      this.colDirty[c] = 1;
      this.queue.push(this.H + c);
    }
  }

  undoTo(mark) {
    while (this.trailI.length > mark) {
      const idx = this.trailI.pop();
      const old = this.trailV.pop();
      const cur = this.grid[idx];
      if (cur === UNKNOWN && old !== UNKNOWN) this.unknown--;
      else if (cur !== UNKNOWN && old === UNKNOWN) this.unknown++;
      this.grid[idx] = old;
    }
    this.queue.length = 0;
    this.qhead = 0;
    this.rowDirty.fill(0);
    this.colDirty.fill(0);
  }

  propagate() {
    const { W, H, grid } = this;
    while (this.qhead < this.queue.length) {
      const id = this.queue[this.qhead++];
      if (id < H) {
        if (!this.rowDirty[id]) continue;
        this.rowDirty[id] = 0;
        const r = id;
        for (let c = 0; c < W; c++) this.lineKnown[c] = grid[r * W + c];
        if (!lineForced(this.lineKnown, W, this.rows[r], this.forced)) return false;
        for (let c = 0; c < W; c++) {
          const f = this.forced[c];
          if (f !== UNKNOWN && f !== grid[r * W + c]) this.setCell(r * W + c, f, id);
        }
      } else {
        const c = id - H;
        if (!this.colDirty[c]) continue;
        this.colDirty[c] = 0;
        for (let r = 0; r < H; r++) this.lineKnown[r] = grid[r * W + c];
        if (!lineForced(this.lineKnown, H, this.cols[c], this.forced)) return false;
        for (let r = 0; r < H; r++) {
          const f = this.forced[r];
          if (f !== UNKNOWN && f !== grid[r * W + c]) this.setCell(r * W + c, f, id);
        }
      }
    }
    this.queue.length = 0;
    this.qhead = 0;
    return true;
  }

  search(limit) {
    this.nodes++;
    globalWork++;
    if (this.nodes > limit || globalWork > GLOBAL_WORK_CAP) return 'budget';
    if (!this.propagate()) return 'fail';
    if (this.unknown === 0) return 'solved';
    // Most constrained undecided line: fewest unknown cells.
    const { W, H, grid } = this;
    let bestId = -1;
    let bestUnk = Infinity;
    for (let r = 0; r < H; r++) {
      let u = 0;
      for (let c = 0; c < W; c++) if (grid[r * W + c] === UNKNOWN) u++;
      if (u > 0 && u < bestUnk) { bestUnk = u; bestId = r; }
    }
    for (let c = 0; c < W; c++) {
      let u = 0;
      for (let r = 0; r < H; r++) if (grid[r * W + c] === UNKNOWN) u++;
      if (u > 0 && u < bestUnk) { bestUnk = u; bestId = H + c; }
    }
    const isRow = bestId < H;
    const n = isRow ? W : H;
    const clues = isRow ? this.rows[bestId] : this.cols[bestId - H];
    for (let i = 0; i < n; i++) {
      this.lineKnown[i] = isRow ? grid[bestId * W + i] : grid[i * W + (bestId - H)];
    }
    const cnt = countPlacements(this.lineKnown, n, clues, 256);
    if (cnt >= 2 && cnt <= 256) {
      const placements = [];
      enumPlacements(this.lineKnown, n, clues, placements);
      for (const p of placements) {
        const mark = this.trailI.length;
        for (let i = 0; i < n; i++) {
          const idx = isRow ? bestId * W + i : i * W + (bestId - H);
          if (p[i] !== grid[idx]) this.setCell(idx, p[i], -1);
        }
        const res = this.search(limit);
        if (res !== 'fail') return res;
        this.undoTo(mark);
      }
      return 'fail';
    }
    // Too many placements to enumerate: branch on one unknown cell of the line.
    let idx = -1;
    for (let i = 0; i < n; i++) {
      const j = isRow ? bestId * W + i : i * W + (bestId - H);
      if (grid[j] === UNKNOWN) { idx = j; break; }
    }
    for (const v of [FILLED, EMPTY]) {
      const mark = this.trailI.length;
      this.setCell(idx, v, -1);
      const res = this.search(limit);
      if (res !== 'fail') return res;
      this.undoTo(mark);
    }
    return 'fail';
  }

  // One probing round: for each unknown cell (up to maxCells), try both
  // values with propagation. A value that contradicts forces the other;
  // cells both trials agree on are forced too. Returns {trials, status}:
  // 'solved' when a trial completes the grid, 'contradiction' when both
  // trials of a cell contradict, else 'stuck'. The grid is left in the
  // probed (partially decided) state.
  probeRound(maxCells) {
    const { grid } = this;
    const cells = [];
    for (let i = 0; i < grid.length && cells.length < maxCells; i++) {
      if (grid[i] === UNKNOWN) cells.push(i);
    }
    let trials = 0;
    const decA = new Map();
    const decB = new Map();
    for (const cell of cells) {
      if (globalWork >= GLOBAL_WORK_CAP) return { trials, status: 'stuck' };
      if (grid[cell] !== UNKNOWN) continue;
      const mark = this.trailI.length;
      decA.clear();
      decB.clear();
      this.setCell(cell, FILLED, -1);
      const okA = this.propagate();
      trials++;
      globalWork++;
      if (okA && this.unknown === 0) return { trials, status: 'solved' };
      if (okA) {
        for (let t = mark; t < this.trailI.length; t++) {
          decA.set(this.trailI[t], grid[this.trailI[t]]);
        }
      }
      this.undoTo(mark);
      if (!okA) {
        this.setCell(cell, EMPTY, -1);
        if (!this.propagate()) return { trials, status: 'contradiction' };
        if (this.unknown === 0) return { trials, status: 'solved' };
        continue;
      }
      const markB = this.trailI.length;
      this.setCell(cell, EMPTY, -1);
      const okB = this.propagate();
      trials++;
      globalWork++;
      if (okB && this.unknown === 0) return { trials, status: 'solved' };
      if (okB) {
        for (let t = markB; t < this.trailI.length; t++) {
          decB.set(this.trailI[t], grid[this.trailI[t]]);
        }
      }
      this.undoTo(markB);
      if (!okB) {
        this.setCell(cell, FILLED, -1);
        if (!this.propagate()) return { trials, status: 'contradiction' };
        if (this.unknown === 0) return { trials, status: 'solved' };
        continue;
      }
      let forcedAny = false;
      for (const [idx, val] of decA) {
        if (decB.get(idx) === val && grid[idx] === UNKNOWN) {
          this.setCell(idx, val, -1);
          forcedAny = true;
        }
      }
      if (forcedAny) {
        if (!this.propagate()) return { trials, status: 'contradiction' };
        if (this.unknown === 0) return { trials, status: 'solved' };
      }
    }
    return { trials, status: 'stuck' };
  }

  solve(limit) {
    for (let r = 0; r < this.H; r++) {
      this.rowDirty[r] = 1;
      this.queue.push(r);
    }
    for (let c = 0; c < this.W; c++) {
      this.colDirty[c] = 1;
      this.queue.push(this.H + c);
    }
    if (!this.propagate()) return 'fail';
    if (this.unknown === 0) return 'solved';
    // Probing rounds at the root: cheap, and they collapse medium puzzles
    // that line solving alone leaves almost untouched. Stop when a round
    // decides too little to be worth another, or the trial budget is spent.
    const cells = this.W * this.H;
    const roundCells = cells > 3000 ? 1500 : 2500;
    let probeTrials = 0;
    this.probeTrials = 0;
    const probeTrialBudget = cells > 3000 ? 6000 : 16000;
    for (let round = 0; round < 6; round++) {
      const before = this.unknown;
      const res = this.probeRound(roundCells);
      probeTrials += res.trials;
      this.probeTrials += res.trials;
      if (res.status === 'solved') return 'solved';
      if (res.status === 'contradiction') return 'fail';
      if (this.unknown === 0) return 'solved';
      const decided = before - this.unknown;
      if (decided < Math.max(5, before * 0.01)) break;
      if (probeTrials >= probeTrialBudget) break;
    }
    if (this.unknown === 0) return 'solved';
    // Barely constrained puzzles (thousands of unknowns after probing) are
    // not going to fall to cell-by-cell search; give them only a token
    // budget and move on instead of burning the wall.
    if (this.unknown > 1500) return this.search(Math.min(limit, 60));
    if (this.unknown > 200) return this.search(Math.min(limit, 3000));
    return this.search(Math.min(limit, 20000));
  }
}

// ---- input / output -----------------------------------------------------
// puzzle.txt: "<width> <height>", then one clue line per row, top to bottom,
// then one per column, left to right; a clue line is space-separated block
// lengths, and "0" (or blank) means the line has no blocks.
function parsePuzzle(text) {
  const lines = text.split('\n');
  const parts = lines[0].trim().split(/\s+/);
  const width = Number(parts[0]);
  const height = Number(parts[1]);
  const parseClue = (s) => {
    const t = (s ?? '').trim();
    if (t === '' || t === '0') return [];
    return t.split(/\s+/).map(Number);
  };
  const rows = [];
  const cols = [];
  for (let r = 0; r < height; r++) rows.push(parseClue(lines[1 + r]));
  for (let c = 0; c < width; c++) cols.push(parseClue(lines[1 + height + c]));
  return { width, height, rows, cols };
}

function gridText(solver) {
  const { W, H, grid } = solver;
  const out = [];
  for (let r = 0; r < H; r++) {
    let s = '';
    for (let c = 0; c < W; c++) s += grid[r * W + c] === FILLED ? '#' : '.';
    out.push(s);
  }
  return out.join('\n') + '\n';
}

// Search budget in nodes (one node = one propagate-to-fixpoint), scaled by
// puzzle size so the whole set stays far inside the 60 s wall on a slower
// grader machine. A puzzle that exhausts its budget still writes its best
// partial grid in the stated format (unknown cells as '.').
function nodeLimitFor(width, height) {
  const cells = width * height;
  return 2000 + 25 * cells;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const solver = new Solver(puzzle.width, puzzle.height, puzzle.rows, puzzle.cols);
  solver.solve(nodeLimitFor(puzzle.width, puzzle.height));
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(solver));
}
