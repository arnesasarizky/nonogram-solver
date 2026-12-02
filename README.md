# Nonogram Solver

[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/arnesasarizky/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/arnesasarizky/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

A fast, deterministic nonogram solver for make.fun's
[Build the best nonogram solver, 2 December 2026](https://make.fun/bounty/nonogram-solver-01-run-20261202)
bounty. One program answers all 10 instances of a set in a single run.

## How it works

- **Exact line solving** — every row and column is solved exactly with a
  forward/backward dynamic program over its block clues, propagated to a
  fixed point across rows and columns.
- **Full probing** — at a stuck node every unknown cell is tried filled and
  empty; a value that contradicts is ruled out and cells both trials agree
  on are adopted, until a full pass moves nothing.
- **Deterministic search** — depth-first backtracking over probing, branching
  on the most constrained unknown cell (fewest unknowns in its row plus
  column). The search budget is counted in line solves, never in wall-clock
  time, so two runs write byte-identical outputs.

## Run

```sh
node main.ts
```

It reads `/input/<id>/puzzle.txt` for each instance and writes
`/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).
`MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` override the paths for local
testing.
