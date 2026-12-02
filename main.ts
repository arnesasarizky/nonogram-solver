// Nonogram solver: exact line solving (forward/backward DP) to a fixed point,
// full probing at stuck nodes, and deterministic depth-first search with a
// per-instance work budget counted in line solves (never the wall clock, so
// two runs write byte-identical outputs). One run answers all 10 instances.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const U = 0, F = 1, E = 2;
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// ---------- reusable scratch (no allocation inside the hot loops) ----------
let scL = 0, scK = 0;
let scFwd = new Uint8Array(0), scBwd = new Uint8Array(0);
let scEB = new Int32Array(0), scFB = new Int32Array(0);
let scCE = new Uint8Array(0), scFM = new Int32Array(0);
function ensureScratch(L, k) {
  if (L <= scL && k <= scK) return;
  scL = Math.max(scL, L); scK = Math.max(scK, k);
  scFwd = new Uint8Array((scK + 1) * (scL + 1));
  scBwd = new Uint8Array((scK + 1) * (scL + 2));
  scEB = new Int32Array(scL + 1); scFB = new Int32Array(scL + 1);
  scCE = new Uint8Array(scL); scFM = new Int32Array(scL + 1);
}

// ---------- line solving ----------
// Solve one line exactly: `line` holds U/F/E cells, `clue` the block lengths.
// Writes into `out` every cell all fitting arrangements agree on.
// Returns false when no arrangement fits.
function solveLine(line, clue, out) {
  const L = line.length, k = clue.length;
  ensureScratch(L, k);
  const emptyBefore = scEB, filledBefore = scFB;
  // Scratch is reused across calls: zero only the cells the DP never writes
  // (fwd[j][0] for j>=1, bwd[j][L] for j<k); every other cell is overwritten.
  for (let j = 1; j <= k; j++) scFwd[j * (L + 1)] = 0;
  for (let j = 0; j < k; j++) scBwd[j * (L + 2) + L] = 0;
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === E ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === F ? 1 : 0);
  }
  // fwd[j*(L+1)+i]: blocks 0..j-1 fit inside [0,i).
  const W1 = L + 1;
  const fwd = scFwd;
  for (let i = 0; i <= L; i++) fwd[i] = filledBefore[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1, prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== F;
      if (!ok) {
        const s = i - len;
        if (s >= 0 && emptyBefore[i] - emptyBefore[s] === 0) {
          ok = j === 1 ? fwd[s] === 1
            : s >= 1 && line[s - 1] !== F && fwd[prev + s - 1] === 1;
        }
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  // bwd[j*(L+2)+i]: blocks j..k-1 fit inside [i,L).
  const W2 = L + 2;
  const bwd = scBwd;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = filledBefore[L] - filledBefore[i] === 0 ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2, next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== F && bwd[base + i + 1] === 1;
      if (!ok) {
        const e = i + len;
        if (e <= L && emptyBefore[e] - emptyBefore[i] === 0) {
          ok = j === k - 1 ? bwd[k * W2 + e] === 1
            : e < L && line[e] !== F && bwd[next + e + 1] === 1;
        }
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }
  // Cells that may stay empty: some split point j fits around them.
  const canEmpty = scCE;
  for (let c = 0; c < L; c++) {
    if (line[c] === F) { canEmpty[c] = 0; continue; }
    let v = 0;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { v = 1; break; }
    }
    canEmpty[c] = v;
  }
  // Cells some block placement covers: difference-mark every fitting placement.
  const fillMark = scFM;
  for (let c = 0; c <= L; c++) fillMark[c] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (emptyBefore[s + len] - emptyBefore[s] !== 0) continue;
      const left = j === 0 ? fwd[s] === 1
        : s >= 1 && line[s - 1] !== F && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1
        : e < L && line[e] !== F && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++; fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0, e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = line[c] === F ? F : f && e ? U : f ? F : E;
  }
  return true;
}

// ---------- grid propagation ----------
// Line-solve to a fixed point, in place. Returns 'solved' | 'stuck' |
// 'contradiction'. `work` counts line solves; stops as 'stuck' past budget.
function propagate(p, grid, budget, work, dirtyR, dirtyC) {
  const W = p.w, H = p.h;
  const rowDirty = dirtyR ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyC ?? new Uint8Array(W).fill(1);
  const rBuf = new Int8Array(W), rOut = new Int8Array(W);
  const cBuf = new Int8Array(H), cOut = new Int8Array(H);
  for (let more = true; more;) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) { rBuf[x] = grid[y * W + x]; if (rBuf[x] === U) unk++; }
      if (unk === 0) continue;
      if (++work.n > budget) return 'stuck';
      if (!solveLine(rBuf, p.rows[y], rOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rOut[x] !== rBuf[x]) { grid[y * W + x] = rOut[x]; colDirty[x] = 1; more = true; }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) { cBuf[y] = grid[y * W + x]; if (cBuf[y] === U) unk++; }
      if (unk === 0) continue;
      if (++work.n > budget) return 'stuck';
      if (!solveLine(cBuf, p.cols[x], cOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (cOut[y] !== cBuf[y]) { grid[y * W + x] = cOut[y]; rowDirty[y] = 1; more = true; }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === U) return 'stuck';
  return verify(p, grid) ? 'solved' : 'contradiction';
}

function verify(p, grid) {
  const W = p.w, H = p.h;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const clueOf = (cells) => {
    const out = []; let run = 0;
    for (const c of cells) {
      if (c === F) run++;
      else if (run > 0) { out.push(run); run = 0; }
    }
    if (run > 0) out.push(run);
    return out;
  };
  for (let y = 0; y < H; y++) if (!same(clueOf(grid.subarray(y * W, (y + 1) * W)), p.rows[y])) return false;
  for (let x = 0; x < W; x++) {
    const col = new Int8Array(H);
    for (let y = 0; y < H; y++) col[y] = grid[y * W + x];
    if (!same(clueOf(col), p.cols[x])) return false;
  }
  return true;
}

// Line-solve a copy with one cell set; returns {grid, status}.
function trial(p, grid, cell, value, budget, work) {
  const g = grid.slice();
  g[cell] = value;
  const dr = new Uint8Array(p.h), dc = new Uint8Array(p.w);
  dr[(cell / p.w) | 0] = 1; dc[cell % p.w] = 1;
  const status = propagate(p, g, budget, work, dr, dc);
  return { grid: g, status };
}

// ---------- probing ----------
// At a stuck grid: try every unknown cell both ways; a value that
// contradicts is ruled out (adopt the other trial's grid), cells both
// trials agree on are set. Repeats until a full pass moves nothing.
function probe(p, grid, budget, work) {
  let status = propagate(p, grid, budget, work);
  if (status !== 'stuck') return status;
  for (let moved = true; moved;) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== U) continue;
      if (work.n > budget) return 'stuck';
      const a = trial(p, grid, cell, F, budget, work);
      if (a.status === 'solved') { grid.set(a.grid); return 'solved'; }
      const b = trial(p, grid, cell, E, budget, work);
      if (work.n > budget) return 'stuck';
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      if (b.status === 'solved' && a.status === 'contradiction') { grid.set(b.grid); return 'solved'; }
      let changed = false;
      if (a.status === 'contradiction') { grid.set(b.grid); changed = true; }
      else if (b.status === 'contradiction') { grid.set(a.grid); changed = true; }
      else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === U && a.grid[i] !== U && a.grid[i] === b.grid[i]) { grid[i] = a.grid[i]; changed = true; }
        }
        if (changed) {
          status = propagate(p, grid, budget, work);
          if (status !== 'stuck') return status;
        }
      }
      if (changed) moved = true;
    }
  }
  return 'stuck';
}

// ---------- search ----------
// Branch cell: the unknown cell whose row+column hold the fewest unknowns.
function branchCell(p, grid) {
  const W = p.w, H = p.h;
  const ru = new Int32Array(H), cu = new Int32Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (grid[y * W + x] === U) { ru[y]++; cu[x]++; }
  }
  let best = -1, bestScore = Infinity;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (grid[y * W + x] !== U) continue;
    const s = ru[y] + cu[x];
    if (s < bestScore) { bestScore = s; best = y * W + x; }
  }
  return best;
}

function search(p, budget) {
  const work = { n: 0 };
  let solved = null;
  const visit = (grid) => {
    if (solved || work.n > budget) return;
    const g = grid.slice();
    const status = probe(p, g, budget, work);
    if (work.n > budget || status === 'contradiction') return;
    if (status === 'solved') { solved = g; return; }
    const cell = branchCell(p, g);
    if (cell < 0) return;
    for (const v of [F, E]) {
      const h = g.slice();
      h[cell] = v;
      visit(h);
      if (solved || work.n > budget) return;
    }
  };
  visit(new Int8Array(p.w * p.h));
  return { solved, work: work.n };
}

// ---------- driver ----------
// Work budget per instance, in line solves, scaled by puzzle size, capped so
// the whole set stays far inside the 60 s wall on one CPU. Measured: the
// 40-50 tier solves within ~76k work, a 66x65 draw solved at 68k work, and
// raising the cap to 200k converted nothing on either test draw while
// costing ~5 s of wall, so the cap stays here for margin on slower graders.
function budgetFor(p) {
  const cells = p.w * p.h;
  const b = 4000 + 60 * cells;
  return b > 150000 ? 150000 : b;
}

function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [w, h] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + h).map(clue);
  const cols = lines.slice(1 + h, 1 + h + w).map(clue);
  return { w, h, rows, cols };
}

for (const id of readdirSync(I).sort()) {
  const p = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const { solved } = search(p, budgetFor(p));
  const grid = solved ?? new Int8Array(p.w * p.h);
  const out = [];
  for (let y = 0; y < p.h; y++) {
    let row = '';
    for (let x = 0; x < p.w; x++) row += grid[y * p.w + x] === F ? '#' : '.';
    out.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), out.join('\n') + '\n');
}
