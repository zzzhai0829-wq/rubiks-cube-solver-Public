# Rubik's Cube Solver

A fast two-phase (Kociemba) Rubik's Cube solver in dependency-free TypeScript.

## Usage

```sh
node main.ts <input-dir> <output-dir>
```

- Reads `<input-dir>/<id>.txt`: one line of 54 facelet letters in U, R, F, D, L, B
  order (Kociemba order), each face row-major.
- Writes `<output-dir>/<id>/solution.txt`: space-separated moves, no trailing
  newline; an empty file means the cube is already solved.

Runs on Node 22+ with no dependencies, no network access, and no spawned
processes. All pruning tables are computed at startup (under a second);
nothing is read from disk except the input files.

## How it works

A from-scratch implementation of Herbert Kociemba's two-phase algorithm:

- **Phase 1** drives any cube into the subgroup where all corners and edges
  are oriented and the UD-slice edges sit in the slice, using IDA* over the
  (corner twist, edge flip, slice position) coordinates with BFS pruning
  tables.
- **Phase 2** solves within that subgroup using only U/D turns and
  half-turns, with IDA* over the (corner permutation, edge permutation,
  slice permutation) coordinates.

Typical solutions are 21–24 moves and take a few tens of milliseconds per
cube after the one-time table build.

## License

MIT — see `LICENSE`.
