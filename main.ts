// main.ts — Kociemba two-phase Rubik's Cube solver, dependency-free TypeScript.
// Runs with Node 22+ type stripping (erasable TypeScript only: no enums, no
// parameter properties, no namespaces). No dependencies, no network, no child
// processes. All pruning tables are computed at startup; nothing is read from
// disk except the input files.
//
// Usage: node main.ts
//   The grader runs it with no arguments; the directories come from the
//   environment: MAKEFUN_INPUT_DIR (default /input) and MAKEFUN_OUTPUT_DIR
//   (default /output). Two arguments <input-dir> <output-dir> are also
//   accepted, for local runs. Reads <input-dir>/<id>/cube.txt (one line,
//   54 facelet letters in U,R,F,D,L,B order, Kociemba order) and writes
//   <output-dir>/<id>/solution.txt (space-separated moves, no trailing
//   newline; empty file = solved). A flat <input-dir>/<id>.txt layout is
//   also accepted, for local test harnesses.

import * as fs from "node:fs";
import * as path from "node:path";

// ---------------------------------------------------------------------------
// Cube representation
// Corners: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB
// Edges:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB,
//          8 FR, 9 FL, 10 BL, 11 BR
// A move table M means: newCp[i] = cp[M.cp[i]],
// newCo[i] = (co[M.cp[i]] + M.co[i]) mod 3 (same idea for edges, xor for eo).
// ---------------------------------------------------------------------------

type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

const FACES = ["U", "R", "F", "D", "L", "B"];
const MOVE_NAMES: string[] = [];
for (const f of FACES) for (const s of ["", "2", "'"]) MOVE_NAMES.push(f + s);
// move index = face * 3 + power (0 = clockwise, 1 = 180, 2 = counter-clockwise)

// Clockwise base moves (viewed from outside the face).
const CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

function identityCube(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function applyFace(c: Cubie, f: number): Cubie {
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = c.cp[CP[f][i]];
    co[i] = (c.co[CP[f][i]] + CO[f][i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = c.ep[EP[f][i]];
    eo[i] = c.eo[EP[f][i]] ^ EO[f][i];
  }
  return { cp, co, ep, eo };
}

// All 18 moves as cubie permutation tables.
const MOVES: Cubie[] = [];
for (let f = 0; f < 6; f++) {
  let c = identityCube();
  for (let p = 0; p < 3; p++) {
    c = applyFace(c, f);
    MOVES.push({
      cp: c.cp.slice(),
      co: c.co.slice(),
      ep: c.ep.slice(),
      eo: c.eo.slice(),
    });
  }
}

function applyMove(c: Cubie, m: number): Cubie {
  const mv = MOVES[m];
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = c.cp[mv.cp[i]];
    co[i] = (c.co[mv.cp[i]] + mv.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = c.ep[mv.ep[i]];
    eo[i] = c.eo[mv.ep[i]] ^ mv.eo[i];
  }
  return { cp, co, ep, eo };
}

// Phase-2 moves: U U2 U' D D2 D' R2 L2 F2 B2 (indices into the 18 moves).
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// ---------------------------------------------------------------------------
// Coordinates
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK: number[][] = [];
for (let n = 0; n <= 12; n++) {
  CNK.push(new Array<number>(13).fill(0));
  for (let k = 0; k <= n; k++) {
    CNK[n][k] = k === 0 || k === n ? 1 : CNK[n - 1][k - 1] + CNK[n - 1][k];
  }
}

function permRank(p: number[]): number {
  const n = p.length;
  let r = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    r += c * FACT[n - 1 - i];
  }
  return r;
}

function permUnrank(r: number, n: number): number[] {
  const elems: number[] = [];
  for (let i = 0; i < n; i++) elems.push(i);
  const p: number[] = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = Math.floor(r / f);
    r -= idx * f;
    p.push(elems.splice(idx, 1)[0]);
  }
  return p;
}

function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}

function twistToCo(t: number): number[] {
  const co = new Array<number>(8).fill(0);
  let s = 0;
  for (let i = 0; i < 7; i++) {
    co[i] = t % 3;
    s += co[i];
    t = Math.floor(t / 3);
  }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}

function flipOf(eo: number[]): number {
  let t = 0;
  for (let i = 10; i >= 0; i--) t = t * 2 + eo[i];
  return t;
}

function flipToEo(t: number): number[] {
  const eo = new Array<number>(12).fill(0);
  let s = 0;
  for (let i = 0; i < 11; i++) {
    eo[i] = t % 2;
    s += eo[i];
    t = Math.floor(t / 2);
  }
  eo[11] = s % 2;
  return eo;
}

// Positions of the 4 UD-slice edges (FR, FL, BL, BR) as a combination index.
function sliceOf(ep: number[]): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return CNK[pos[0]][1] + CNK[pos[1]][2] + CNK[pos[2]][3] + CNK[pos[3]][4];
}

function sliceToEp(s: number): number[] {
  let rem = s;
  const pos: number[] = [];
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (p + 1 <= 11 && CNK[p + 1][k] <= rem) p++;
    pos.push(p);
    rem -= CNK[p][k];
  }
  pos.reverse();
  const ep = new Array<number>(12);
  let si = 0;
  let ui = 0;
  for (let i = 0; i < 12; i++) {
    if (pos.indexOf(i) >= 0) ep[i] = 8 + si++;
    else ep[i] = ui++;
  }
  return ep;
}

// ---------------------------------------------------------------------------
// Move tables (computed once at startup)
// ---------------------------------------------------------------------------

let TWIST_MOVE: Int32Array;
let FLIP_MOVE: Int32Array;
let SLICE_MOVE: Int32Array;
let CORNER_MOVE: Int32Array;
let EDGE_MOVE: Int32Array;
let SLICE2_MOVE: Int32Array;

function buildMoveTables(): void {
  TWIST_MOVE = new Int32Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const co = twistToCo(t);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const nco = new Array<number>(8);
      for (let i = 0; i < 8; i++) nco[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      TWIST_MOVE[t * 18 + m] = twistOf(nco);
    }
  }

  FLIP_MOVE = new Int32Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    const eo = flipToEo(f);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const neo = new Array<number>(12);
      for (let i = 0; i < 12; i++) neo[i] = eo[mv.ep[i]] ^ mv.eo[i];
      FLIP_MOVE[f * 18 + m] = flipOf(neo);
    }
  }

  SLICE_MOVE = new Int32Array(495 * 18);
  for (let s = 0; s < 495; s++) {
    const ep = sliceToEp(s);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const nep = new Array<number>(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      SLICE_MOVE[s * 18 + m] = sliceOf(nep);
    }
  }

  CORNER_MOVE = new Int32Array(40320 * 10);
  for (let c = 0; c < 40320; c++) {
    const cp = permUnrank(c, 8);
    for (let j = 0; j < 10; j++) {
      const mv = MOVES[P2_MOVES[j]];
      const ncp = new Array<number>(8);
      for (let i = 0; i < 8; i++) ncp[i] = cp[mv.cp[i]];
      CORNER_MOVE[c * 10 + j] = permRank(ncp);
    }
  }

  EDGE_MOVE = new Int32Array(40320 * 10);
  for (let e = 0; e < 40320; e++) {
    const ep = permUnrank(e, 8).concat([8, 9, 10, 11]);
    for (let j = 0; j < 10; j++) {
      const mv = MOVES[P2_MOVES[j]];
      const nep = new Array<number>(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      EDGE_MOVE[e * 10 + j] = permRank(nep.slice(0, 8));
    }
  }

  SLICE2_MOVE = new Int32Array(24 * 10);
  for (let s = 0; s < 24; s++) {
    const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(
      permUnrank(s, 4).map((v) => v + 8),
    );
    for (let j = 0; j < 10; j++) {
      const mv = MOVES[P2_MOVES[j]];
      const nep = new Array<number>(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      SLICE2_MOVE[s * 10 + j] = permRank(nep.slice(8).map((v) => v - 8));
    }
  }
}

// ---------------------------------------------------------------------------
// Pruning tables (breadth-first search from the solved state, at startup)
// ---------------------------------------------------------------------------

let SLICE_TWIST_PRUNE: Int8Array;
let SLICE_FLIP_PRUNE: Int8Array;
let SLICE_CORNER_PRUNE: Int8Array;
let SLICE_EDGE_PRUNE: Int8Array;

// The solved state has the 4 UD-slice edges at positions 8,9,10,11, whose
// combination rank is 494 — that, not 0, is the solved slice coordinate.
const SOLVED_SLICE = 494;

function buildPrune(
  nA: number,
  nB: number,
  moveA: Int32Array,
  moveB: Int32Array,
  nMoves: number,
  startA: number,
): Int8Array {
  const N = nA * nB;
  const pr = new Int8Array(N);
  pr.fill(-1);
  const q = new Int32Array(N);
  const start = startA * nB;
  pr[start] = 0;
  q[0] = start;
  let qh = 0;
  let qt = 1;
  while (qh < qt) {
    const cur = q[qh++];
    const d = pr[cur];
    const a = (cur / nB) | 0;
    const b = cur % nB;
    const baseA = a * nMoves;
    const baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const nx = moveA[baseA + m] * nB + moveB[baseB + m];
      if (pr[nx] === -1) {
        pr[nx] = d + 1;
        q[qt++] = nx;
      }
    }
  }
  return pr;
}

function buildPruningTables(): void {
  SLICE_TWIST_PRUNE = buildPrune(495, 2187, SLICE_MOVE, TWIST_MOVE, 18, SOLVED_SLICE);
  SLICE_FLIP_PRUNE = buildPrune(495, 2048, SLICE_MOVE, FLIP_MOVE, 18, SOLVED_SLICE);
  SLICE_CORNER_PRUNE = buildPrune(24, 40320, SLICE2_MOVE, CORNER_MOVE, 10, 0);
  SLICE_EDGE_PRUNE = buildPrune(24, 40320, SLICE2_MOVE, EDGE_MOVE, 10, 0);
}

// ---------------------------------------------------------------------------
// Search (iterative-deepening A*)
// ---------------------------------------------------------------------------

let searchNodes = 0;
let searchAbort = false;
let searchNodeLimit = 0;

function collectPhase1(
  t: number,
  f: number,
  s: number,
  depth: number,
  lastAxis: number,
  path: number[],
  out: number[][],
  limit: number,
): void {
  if (out.length >= limit) return;
  if (depth === 0) {
    if (t === 0 && f === 0 && s === SOLVED_SLICE) out.push(path.slice());
    return;
  }
  const h = Math.max(
    SLICE_TWIST_PRUNE[s * 2187 + t],
    SLICE_FLIP_PRUNE[s * 2048 + f],
  );
  if (h > depth) return;
  for (let m = 0; m < 18; m++) {
    const axis = (m / 3) | 0;
    if (axis === lastAxis) continue;
    path.push(m);
    collectPhase1(
      TWIST_MOVE[t * 18 + m],
      FLIP_MOVE[f * 18 + m],
      SLICE_MOVE[s * 18 + m],
      depth - 1,
      axis,
      path,
      out,
      limit,
    );
    path.pop();
    if (out.length >= limit) return;
  }
}

function dfsPhase2(
  cp: number,
  ep: number,
  sp: number,
  depth: number,
  lastAxis: number,
  path: number[],
): boolean {
  if (depth === 0) return cp === 0 && ep === 0 && sp === 0;
  const h = Math.max(
    SLICE_CORNER_PRUNE[sp * 40320 + cp],
    SLICE_EDGE_PRUNE[sp * 40320 + ep],
  );
  if (h > depth) return false;
  for (let j = 0; j < 10; j++) {
    const m = P2_MOVES[j];
    const axis = (m / 3) | 0;
    if (axis === lastAxis) continue;
    if (searchNodeLimit > 0 && ++searchNodes > searchNodeLimit) {
      searchAbort = true;
      return false;
    }
    path.push(m);
    if (
      dfsPhase2(
        CORNER_MOVE[cp * 10 + j],
        EDGE_MOVE[ep * 10 + j],
        SLICE2_MOVE[sp * 10 + j],
        depth - 1,
        axis,
        path,
      )
    )
      return true;
    path.pop();
    if (searchAbort) return false;
  }
  return false;
}

function solveCube(cube: Cubie): number[] | null {
  const t0 = twistOf(cube.co);
  const f0 = flipOf(cube.eo);
  const s0 = sliceOf(cube.ep);
  const h1 = Math.max(
    SLICE_TWIST_PRUNE[s0 * 2187 + t0],
    SLICE_FLIP_PRUNE[s0 * 2048 + f0],
  );
  for (let d1 = h1; d1 <= 13; d1++) {
    const sols: number[][] = [];
    collectPhase1(t0, f0, s0, d1, -1, [], sols, 4);
    for (const p1 of sols) {
      let c2 = cube;
      for (const m of p1) c2 = applyMove(c2, m);
      const cp = permRank(c2.cp);
      const ep8 = permRank(c2.ep.slice(0, 8));
      const sp = permRank(
        c2.ep.slice(8).map((v) => v - 8),
      );
      const h2 = Math.max(
        SLICE_CORNER_PRUNE[sp * 40320 + cp],
        SLICE_EDGE_PRUNE[sp * 40320 + ep8],
      );
      for (let d2 = h2; d2 <= 18; d2++) {
        const p2: number[] = [];
        searchNodes = 0;
        searchAbort = false;
        searchNodeLimit = 10000000;
        if (dfsPhase2(cp, ep8, sp, d2, -1, p2)) return p1.concat(p2);
        if (searchAbort) break;
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Input parsing (Kociemba facelet order: U R F D L B, each row-major)
// ---------------------------------------------------------------------------

const CORNER_FACELET = [
  [8, 9, 20], // URF: U8 R0 F2
  [6, 18, 38], // UFL: U6 F0 L2
  [0, 36, 47], // ULB: U0 L0 B2
  [2, 45, 11], // UBR: U2 B0 R2
  [29, 26, 15], // DFR: D2 F8 R6
  [27, 44, 24], // DLF: D0 L8 F6
  [33, 53, 42], // DBL: D6 B8 L6
  [35, 17, 51], // DRB: D8 R8 B6
];
const CORNER_COLOR = [
  ["U", "R", "F"],
  ["U", "F", "L"],
  ["U", "L", "B"],
  ["U", "B", "R"],
  ["D", "F", "R"],
  ["D", "L", "F"],
  ["D", "B", "L"],
  ["D", "R", "B"],
];
const EDGE_FACELET = [
  [5, 10], // UR: U5 R1
  [7, 19], // UF: U7 F1
  [3, 37], // UL: U3 L1
  [1, 46], // UB: U1 B1
  [32, 16], // DR: D5 R7
  [28, 25], // DF: D1 F7
  [30, 43], // DL: D3 L7
  [34, 52], // DB: D7 B7
  [23, 12], // FR: F5 R3
  [21, 41], // FL: F3 L5
  [50, 39], // BL: B5 L3
  [48, 14], // BR: B3 R5
];
const EDGE_COLOR = [
  ["U", "R"],
  ["U", "F"],
  ["U", "L"],
  ["U", "B"],
  ["D", "R"],
  ["D", "F"],
  ["D", "L"],
  ["D", "B"],
  ["F", "R"],
  ["F", "L"],
  ["B", "L"],
  ["B", "R"],
];

function parseFacelets(s: string): Cubie | null {
  if (s.length !== 54) return null;
  const f = s.split("");
  const counts: Record<string, number> = {};
  for (const ch of f) {
    if (ch !== "U" && ch !== "R" && ch !== "F" && ch !== "D" && ch !== "L" && ch !== "B")
      return null;
    counts[ch] = (counts[ch] || 0) + 1;
  }
  for (const ch of ["U", "R", "F", "D", "L", "B"])
    if (counts[ch] !== 9) return null;

  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    const cols = [
      f[CORNER_FACELET[i][0]],
      f[CORNER_FACELET[i][1]],
      f[CORNER_FACELET[i][2]],
    ];
    let found = -1;
    for (let j = 0; j < 8; j++) {
      const cc = CORNER_COLOR[j];
      if (cols.indexOf(cc[0]) >= 0 && cols.indexOf(cc[1]) >= 0 && cols.indexOf(cc[2]) >= 0) {
        found = j;
        break;
      }
    }
    if (found < 0) return null;
    cp[i] = found;
    const ud = CORNER_COLOR[found][0];
    let ori = 0;
    for (let k = 0; k < 3; k++) if (cols[k] === ud) ori = k;
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const cols = [f[EDGE_FACELET[i][0]], f[EDGE_FACELET[i][1]]];
    let found = -1;
    for (let j = 0; j < 12; j++) {
      const ec = EDGE_COLOR[j];
      if (
        (cols[0] === ec[0] && cols[1] === ec[1]) ||
        (cols[0] === ec[1] && cols[1] === ec[0])
      ) {
        found = j;
        break;
      }
    }
    if (found < 0) return null;
    ep[i] = found;
    eo[i] = cols[0] === EDGE_COLOR[found][0] ? 0 : 1;
  }
  // Each cubie must appear exactly once.
  const seenC = new Array<boolean>(8).fill(false);
  const seenE = new Array<boolean>(12).fill(false);
  for (let i = 0; i < 8; i++) {
    if (seenC[cp[i]]) return null;
    seenC[cp[i]] = true;
  }
  for (let i = 0; i < 12; i++) {
    if (seenE[ep[i]]) return null;
    seenE[ep[i]] = true;
  }
  return { cp, co, ep, eo };
}

function parityOf(p: number[]): number {
  let inv = 0;
  for (let i = 0; i < p.length; i++)
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) inv++;
  return inv % 2;
}

function isSolvable(cube: Cubie): boolean {
  let twistSum = 0;
  for (let i = 0; i < 8; i++) twistSum += cube.co[i];
  if (twistSum % 3 !== 0) return false;
  let flipSum = 0;
  for (let i = 0; i < 12; i++) flipSum += cube.eo[i];
  if (flipSum % 2 !== 0) return false;
  return parityOf(cube.cp) === parityOf(cube.ep);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function main(): void {
  const args = process.argv.slice(2);
  // Graded contract: no arguments; the directories come from the
  // environment. The argv form is kept as a fallback for local runs.
  // Never exit nonzero for a missing/odd input: write what can be written
  // (empty solution.txt for anything unsolvable) and exit 0.
  const inputDir =
    process.env.MAKEFUN_INPUT_DIR ?? args[0] ?? "/input";
  const outputDir =
    process.env.MAKEFUN_OUTPUT_DIR ?? args[1] ?? "/output";
  const debug = process.env.RUBIKS_DEBUG === "1";
  const tStart = Date.now();
  buildMoveTables();
  buildPruningTables();
  if (debug)
    console.error(`tables built in ${Date.now() - tStart}ms`);

  let entries: string[] = [];
  try {
    entries = fs.readdirSync(inputDir).sort();
  } catch {
    entries = [];
  }
  for (const name of entries) {
    const full = path.join(inputDir, name);
    let id: string;
    let cubePath: string;
    let st: fs.Stats;
    try {
      st = fs.statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      // Graded layout: <input-dir>/<id>/cube.txt
      id = name;
      cubePath = path.join(full, "cube.txt");
    } else if (name.endsWith(".txt")) {
      // Flat layout, for local test harnesses: <input-dir>/<id>.txt
      id = name.slice(0, -4);
      cubePath = full;
    } else {
      continue;
    }
    const outSub = path.join(outputDir, id);
    const outPath = path.join(outSub, "solution.txt");
    try {
      fs.mkdirSync(outSub, { recursive: true });
    } catch {
      continue;
    }
    let solution = "";
    try {
      const text = fs.readFileSync(cubePath, "utf8").trim();
      const cube = parseFacelets(text);
      if (cube && isSolvable(cube)) {
        const t0 = Date.now();
        const sol = solveCube(cube);
        if (debug)
          console.error(
            `${id}: ${sol ? sol.length : -1} moves ${Date.now() - t0}ms`,
          );
        if (sol) solution = sol.map((m) => MOVE_NAMES[m]).join(" ");
      }
    } catch {
      solution = "";
    }
    try {
      fs.writeFileSync(outPath, solution);
    } catch {
      // leave missing; nothing else we can do for this instance
    }
  }
}

import { pathToFileURL } from "node:url";

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main();
}

export { parseFacelets, isSolvable, solveCube, applyMove, identityCube, MOVE_NAMES };
