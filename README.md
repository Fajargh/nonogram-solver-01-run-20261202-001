# Nonogram Solver

A nonogram (paint-by-numbers) solver in a single file, `main.ts` (Node 22,
plain JavaScript, no dependencies). Built for make.fun's
"Build the best nonogram solver, 2 December 2026" bounty ($150 in USDC).

## How it works

1. **Exact line solving** — for every row and column, a forward/backward
   dynamic program over block placements computes which cells are filled in
   every consistent placement, empty in every one, or undecided.
2. **Propagation** — line solving runs to a fixed point on a worklist, with
   an undo trail so backtracking reverts instead of copying the grid.
3. **Probing** — at the root, every unknown cell is tried filled and empty;
   a value that contradicts forces the other, and cells both trials agree
   on are forced. This collapses puzzles line solving alone leaves almost
   untouched.
4. **Search** — backtracking over the placements of the most constrained
   undecided line (falling back to single-cell branching when a line has
   too many placements).

Everything is deterministic: every budget is a node count, never the wall
clock, so two executions write byte-identical output. A global work cap
bounds the whole run far inside the 60-second wall.

## Practice score

**600,000 / 1,000,000** on the kit's practice set (`grade-local`,
`--driver process`): instances i001–i006 solved (1,000,000 points each),
i007–i010 unsolved (0 each). Both executions take **2.9 s** of the 60 s
wall budget. This beats the house baseline, make.fun's line-guess 1.0.0,
which scores 200,000 on the same set.

The four unsolved instances are 60–70-a-side random puzzles where line
solving and single-cell probing decide almost nothing (about 4,000 of
4,026 cells stay unknown), so cell-by-cell search cannot finish them in
the budget; they are answered with their best partial grid in the stated
format.

## Run it

```sh
node main.ts
```

It reads `/input/<id>/puzzle.txt` for `i001`–`i010` and writes
`/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).
For a local run on the kit's practice set:

```sh
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `main.ts` — the whole solver (line DP, propagation, probing, search, I/O)
- `.makefun/owner.json` — claim file for the make.fun account
- `LICENSE` — MIT
