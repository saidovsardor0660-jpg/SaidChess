import assert from "node:assert/strict";
import test from "node:test";
import { Chess } from "chess.js";
import { lessons } from "../src/lessons.js";
import { puzzles } from "../src/puzzles.js";

const moveKey = (move) => move.from + move.to + (move.promotion ?? "");
const play = (chess, key) =>
  chess.move({ from: key.slice(0, 2), to: key.slice(2, 4), promotion: key[4] });

test("108 unique puzzles and every stored solution are legal and force mate", () => {
  assert.equal(puzzles.length, 108);
  assert.equal(
    new Set(puzzles.map((puzzle) => puzzle.fen)).size,
    puzzles.length,
  );
  for (const puzzle of puzzles) {
    const chess = new Chess(puzzle.fen);
    assert.ok(Object.keys(puzzle.solutions).length);
    for (const [solution, branches] of Object.entries(puzzle.solutions)) {
      play(chess, solution);
      if (puzzle.depth === 1) assert.ok(chess.isCheckmate());
      else {
        assert.deepEqual(
          chess.moves({ verbose: true }).map(moveKey).sort(),
          Object.keys(branches).sort(),
        );
        for (const [reply, mates] of Object.entries(branches)) {
          play(chess, reply);
          assert.ok(mates.length);
          for (const mate of mates) {
            play(chess, mate);
            assert.ok(chess.isCheckmate());
            chess.undo();
          }
          chess.undo();
        }
      }
      chess.undo();
    }
  }
});

test("all illustrated lesson positions use valid FEN", () => {
  assert.equal(
    lessons.reduce((total, course) => total + course.slides.length, 0),
    22,
  );
  for (const course of lessons)
    for (const [, , fen, highlights] of course.slides) {
      if (fen) assert.doesNotThrow(() => new Chess(fen));
      assert.ok(highlights.every((square) => /^[a-h][1-8]$/.test(square)));
    }
});
