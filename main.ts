// Rubik's cube solver, main.ts (Node 22). For each /input/<id>/cube.txt it writes
// /output/<id>/solution.txt: a half-turn-metric move string that solves the cube.
//
// Two passes, both limited by search NODES and never by the clock (the brief forbids the clock as a
// source of variation, so a run must be byte-identical every time):
//
//   pass 1  every cube at a 20-move bound. Cheap, always answers, and earns most of the score.
//   pass 2  every cube still carrying a long answer is re-searched at an 18-move bound, cheapest
//           cube first, on what pass 1 left over. 18 moves is what the leaders post, and a cube whose
//           20-move search used fewer nodes is the likeliest to finish inside a small slice.
//
// `min2phase.js` is Chen Shuang's two-phase solver (see NOTICE-baseline). `cube.mjs` is the kit's own
// cube model, used to verify every answer before it is written: a wrong answer is worth nothing, and
// the solver's tighter bounds can return one.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube } from './cube.mjs';
import { initialize, solve as m2solve } from './min2phase.js';

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// One CPU, one minute, ten cubes, measured at ~780k nodes/second: 40M nodes is ~51 s of search,
// leaving room for boot, table building and verification.
const SET_NODES = 42_000_000;
const PASS1_CAP = 20;
const PASS1_RATIO = 0.75;
const PASS1_LIMIT = 14_000_000;
const PASS2_CAP = 18;
const PASS2_RATIO = 1.0;
// An answer of 17 moves or fewer is close enough to par that a deeper search rarely pays for itself;
// the 18-move pass is aimed at the cubes still carrying 18 or more.
const PASS2_MIN_LEN = 17;
// Cubes whose 20-move answer is only a move off par are cheap to improve and worth as much as an
// expensive one, so the pass runs cheapest-first and stops handing out search once the budget is gone.

const INVERSE = new Map([
  ['U', "U'"], ["U'", 'U'], ['U2', 'U2'],
  ['R', "R'"], ["R'", 'R'], ['R2', 'R2'],
  ['F', "F'"], ["F'", 'F'], ['F2', 'F2'],
  ['D', "D'"], ["D'", 'D'], ['D2', 'D2'],
  ['L', "L'"], ["L'", 'L'], ['L2', 'L2'],
  ['B', "B'"], ["B'", 'B'], ['B2', 'B2'],
]);

/** min2phase left-multiplies where this kit's cube right-multiplies: reverse the sequence and invert each move. */
const toKit = (moves) => moves.slice().reverse().map((m) => INVERSE.get(m) ?? m);

const FACES = 'URFDLB';
const moveOf = (token) => {
  const face = FACES.indexOf(token[0]);
  if (face < 0) return -1;
  const rest = token.slice(1);
  if (rest === '') return face * 3;
  if (rest === '2') return face * 3 + 1;
  if (rest === "'") return face * 3 + 2;
  return -1;
};

/** Whether this move string really solves the cube; an answer that does not is worth nothing. */
function solves(cubeText, moves) {
  const cube = Cube.fromFacelets(cubeText);
  if (cube === null || moves.length === 0) return false;
  for (const token of moves) {
    const m = moveOf(token);
    if (m < 0) return false;
    cube.turn(m);
  }
  return cube.isSolved();
}

/** One search. Returns verified kit moves or null, plus the nodes it used. */
/** The solver mutates the arrays it is given, so every search gets its own copy of the state. */
const cloneState = (s) => ({ cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice() });

function search(cubeText, state, cap, ratio, limit) {
  globalThis.__MAXLEN = cap;
  globalThis.__P2RATIO = ratio;
  globalThis.__LIMIT = limit;
  globalThis.__USED = 0;
  globalThis.__ABORT = false;
  let answer;
  try {
    answer = m2solve(cloneState(state));
  } catch {
    answer = null;
  }
  const nodes = globalThis.__USED || 0;
  // "Error 7" means the search ran out of nodes, "Error 8" that it found nothing. A run cut short
  // must never be taken as an answer: only a verified move string counts.
  if (typeof answer !== 'string' || answer.startsWith('Error') || answer === '') return { nodes, moves: null };
  const kitMoves = toKit(answer.trim().split(/\s+/).filter(Boolean));
  return { nodes, moves: solves(cubeText, kitMoves) ? kitMoves : null };
}

function finish(list) {
  for (const c of list) {
    mkdirSync(join(OUT, c.id), { recursive: true });
    writeFileSync(join(OUT, c.id, 'solution.txt'), (c.moves ?? []).join(' ') + '\n');
  }
}

initialize();

const ids = readdirSync(IN).sort();
const cubes = [];
let spent = 0;

// Pass 1: every cube answered, cheaply.
for (const id of ids) {
  const cubeText = readFileSync(join(IN, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(cubeText);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const state = { cp: cube.cp, co: cube.co, ep: cube.ep, eo: cube.eo };
  // A cap-20 search may need ~12M nodes on a hard cube (measured), and an even split starves the one
  // hard cube in the set, so each cube gets that ceiling rather than a tenth of the budget.
  const { nodes, moves } = search(cubeText, state, PASS1_CAP, PASS1_RATIO, PASS1_LIMIT);
  spent += nodes;
  cubes.push({ id, cubeText, state, moves, cost: nodes });
}

// Pass 2: the cubes still carrying a long answer, cheapest first, on what pass 1 left over.
const pending = cubes
  .filter((c) => c.moves === null || c.moves.length >= PASS2_MIN_LEN)
  .sort((a, b) => a.cost - b.cost || a.id.localeCompare(b.id));

for (let i = 0; i < pending.length; i++) {
  const left = SET_NODES - spent;
  if (left <= 0) break;
  const c = pending[i];
  const ceiling = 16_000_000;
  const limit = Math.min(ceiling, Math.floor(left / (pending.length - i)));
  // A cube pass 1 could not answer is searched at the plain bound; the rest get the tighter one.
  const cap = c.moves === null ? PASS1_CAP : PASS2_CAP;
  const ratio = c.moves === null ? PASS1_RATIO : PASS2_RATIO;
  const { nodes, moves } = search(c.cubeText, c.state, cap, ratio, limit);
  spent += nodes;
  if (moves !== null && (c.moves === null || moves.length < c.moves.length)) c.moves = moves;
}

finish(cubes);
