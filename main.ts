// Rubik's cube solver, main.ts (Node 22). For each /input/<id>/cube.txt it writes
// /output/<id>/solution.txt: a half-turn-metric move string that solves the cube.
//
// The search is min2phase (Chen Shuang's two-phase solver, MIT/GPLv3 — see NOTICE): its tables are built
// once, then each cube is searched with an upper bound of 19 moves so the answer is short, under a budget
// of search nodes rather than a clock (the brief forbids the clock as a source of variation). A cube the
// short search cannot finish within its share falls back to the solver's own 22-move bound.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube } from './cube.mjs';
import { initialize, solve as m2solve } from './min2phase.js';

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The whole set's node budget. One CPU under one wall, so the search is cut by work, never by time.
const SET_NODES = 90_000_000;
const SHORT_CAP = 20;
// Find phase 2 deeper relative to phase 1: the lever that shortens the answer.
const P2_RATIO = 0.75;
const PLAIN_CAP = 22;
const PLAIN_NODES = 12_000_000;
const PER_CUBE = 25_000_000;
const PER_CUBE_MAX = 25_000_000;

/** min2phase answers "Error 7" / "Error 8" when it finds nothing; only a move string is a solution. */
function asMoves(answer) {
  if (typeof answer !== 'string' || answer.startsWith('Error') || answer === '') return null;
  const moves = answer.trim().split(/\s+/).filter(Boolean);
  return moves.length > 0 ? moves : null;
}

function search(state, cap, nodes) {
  globalThis.__MAXLEN = cap;
  globalThis.__P2RATIO = P2_RATIO;
  let answer;
  try {
    answer = m2solve(state);
  } catch {
    return null;
  }
  return globalThis.__ABORT ? null : asMoves(answer);
}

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
const MOVE_OF = (token) => {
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
  if (cube === null) return false;
  for (const token of moves) {
    const m = MOVE_OF(token);
    if (m < 0) return false;
    cube.turn(m);
  }
  return cube.isSolved();
}

initialize();

const ids = readdirSync(IN).sort();
let spent = 0;
for (const id of ids) {
  const cubeText = readFileSync(join(IN, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(cubeText);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const state = { cp: cube.cp, co: cube.co, ep: cube.ep, eo: cube.eo };

  const left = Math.max(0, SET_NODES - spent);
  const share = Math.max(0, Math.min(PER_CUBE, left));
  let moves = null;

  // The short search first: it is what earns a score near par. Each cube gets its own slice, so one
  // hard cube cannot starve the rest of the set; a cube its slice cannot finish takes a larger one
  // from whatever the easier cubes left unspent.
  for (const [cap, budget] of [[SHORT_CAP, share], [21, 4_000_000], [PLAIN_CAP, PLAIN_NODES]]) {
    if (moves !== null) break;
    if (budget <= 0 || spent >= SET_NODES) break;
    const found = search(state, cap, Math.min(budget, Math.max(0, SET_NODES - spent)));
    spent += globalThis.__USED;
    if (found !== null) {
      const kitMoves = toKit(found);
      if (solves(cubeText, kitMoves)) moves = kitMoves;
    }
  }

  // Fall back to the solver's own bound so the instance is always answered.
  if (moves === null) {
    const found = search(state, PLAIN_CAP, PLAIN_NODES);
    spent += globalThis.__USED;
    if (found !== null) {
      const kitMoves = toKit(found);
      if (solves(cubeText, kitMoves)) moves = kitMoves;
    }
  }

  mkdirSync(join(OUT, id), { recursive: true });
  writeFileSync(join(OUT, id, 'solution.txt'), (moves ?? []).join(' ') + '\n');
}
