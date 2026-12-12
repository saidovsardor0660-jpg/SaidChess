import assert from "node:assert/strict";
import test from "node:test";
import { Draughts, bestMove, layout } from "../src/draughts.js";
import { checkersPuzzles } from "../src/checkers-puzzles.js";

test("checkers start, legal AI replies and mandatory backwards capture", () => {
  const board = new Draughts();
  assert.equal(Object.keys(board.pieces).length, 24);
  assert.equal(board.moves().length, 7);
  assert.throws(() => board.move({ to: "b4" }));
  for (const level of [1, 8, 16]) board.move(bestMove(board, level));
  const back = new Draughts(layout("e5 a3", "d4"));
  assert.throws(() => back.move({ from: "a3", to: "b4" }));
  back.move({ from: "e5", to: "c3" });
  assert.equal(back.isCheckmate(), true);
});
test("promotion during a forced full sequence, captured pieces block a king", () => {
  const board = new Draughts(layout("b6", "c7 f6"));
  assert.throws(() => board.move({ from: "b6", to: "d8" }));
  assert.throws(() => board.move({ from: "b6", to: "h4" }));
  board.move({ from: "b6", to: "h4", path: ["d8", "h4"] });
  assert.equal(board.get("h4").type, "D");
  assert.equal(board.isCheckmate(), true);
  const kings = new Draughts(layout("Dd4", "b2 f6"));
  assert.equal(kings.moves().length, 3);
  assert.ok(kings.moves().every((m) => m.captured === 1));
});
test("all 108 distinct checkers puzzles have complete winning solutions", () => {
  assert.equal(new Set(checkersPuzzles.map((p) => p.fen)).size, 108);
  for (const { fen } of checkersPuzzles) {
    const board = new Draughts(fen);
    const win = board
      .moves()
      .find((m) => m.captured === Object.keys(board.pieces).length - 1);
    assert.ok(win, fen);
    board.move(win);
    assert.ok(board.isCheckmate(), fen);
  }
});
