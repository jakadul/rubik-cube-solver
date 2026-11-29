# Rubik's cube solver

Solves every cube of a set in as few half-turn moves as it can, in one run.

    MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts

## How

`min2phase.js` is Chen Shuang's two-phase solver (see `NOTICE-baseline`): its pruning tables are built once
at start, then each cube is searched with a 20-move bound (which is what keeps the answer close to par),
falling back to 21 moves and then to the solver's own 22-move bound so no instance goes unanswered.
Phase 2 is searched deeper relative to phase 1 (`P2_RATIO`), which is what shortens the answer.

The search is limited by **search nodes**, never by the clock: the brief forbids the clock as a source of
variation, so each cube gets a share of one fixed node budget for the whole set and the run is byte-identical
every time.

`cube.mjs` is the kit's own cube model, used to verify every answer before it is written.

## Measured on the practice set

| | |
|---|---|
| Score (kit's scorer) | **748,152** of 1,000,000 |
| House baseline (two-phase 1.0.0) | 564,967 |
| Moves per cube | 15–18 (par is 14–16) |
| Wall time, 10 cubes | 25 s of the 60 s budget |
| Determinism | two runs byte-identical |
