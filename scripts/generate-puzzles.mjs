import { Chess } from "chess.js";
import { writeFileSync } from "node:fs";

let seed = 402603;
const random = (n) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor((seed / 2 ** 32) * n);
};
const squares = Array.from(
  { length: 64 },
  (_, i) => "abcdefgh"[i % 8] + (1 + (i >> 3)),
);
const groups = [
  { count: 14, pieces: ["q"], label: "Farzin bilan mat" },
  { count: 15, pieces: ["r"], label: "Rux bilan mat" },
  { count: 16, pieces: ["r", "r"], label: "Ikki rux bilan mat" },
  { count: 14, pieces: ["b", "b"], label: "Fillar bilan mat" },
  { count: 12, pieces: ["b", "n"], label: "Fil va ot bilan mat" },
  {
    count: 10,
    pieces: ["p", "r"],
    label: "Piyoda ishtirokidagi mat",
    promotion: true,
  },
  {
    count: 12,
    pieces: ["q"],
    label: "Farzin bilan ikki yurishda mat",
    inTwo: true,
  },
  {
    count: 12,
    pieces: ["r"],
    label: "Rux bilan ikki yurishda mat",
    inTwo: true,
  },
];
const legacyPuzzles = [
  ["7k/5Q2/6K1/8/8/8/8/8 w - - 0 1", "Farzin bilan mat"],
  ["6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "Rux bilan mat"],
  ["7k/6pp/8/8/8/8/5QPP/6K1 w - - 0 1", "Farzin bilan mat"],
];
const puzzles = legacyPuzzles.map(([fen, label]) => ({
  fen,
  label,
  depth: 1,
  solutions: Object.fromEntries(
    new Chess(fen)
      .moves({ verbose: true })
      .filter((move) => move.san.endsWith("#"))
      .map((move) => [move.from + move.to + (move.promotion ?? ""), null]),
  ),
}));
const seen = new Set(legacyPuzzles.map(([fen]) => fen));
const distance = (a, b) =>
  Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(a[1] - b[1]));
const uci = (move) => move.from + move.to + (move.promotion ?? "");
for (const group of groups) {
  for (let found = 0, attempts = 0; found < group.count; attempts++) {
    if (attempts > 210000) throw Error(group.label);
    const chess = new Chess("8/8/8/8/8/8/8/8 w - - 0 1", {
      skipValidation: true,
    });
    const opponent = squares[random(64)];
    if (!/[ah]/.test(opponent[0]) && !/[18]/.test(opponent[1])) continue;
    const own = squares[random(64)];
    if (distance(own, opponent) < 2 || distance(own, opponent) > 4) continue;
    chess.put({ color: "b", type: "k" }, opponent);
    chess.put({ color: "w", type: "k" }, own);
    const positions = group.pieces.map((piece) =>
      piece === "p" ? "abcdefgh"[random(8)] + "7" : squares[random(64)],
    );
    if (new Set([opponent, own, ...positions]).size !== positions.length + 2)
      continue;
    if (
      group.pieces[0] === "b" &&
      group.pieces[1] === "b" &&
      positions
        .map((sq) => (sq.charCodeAt(0) + Number(sq[1])) % 2)
        .reduce((a, b) => a + b) !== 1
    )
      continue;
    group.pieces.forEach((type, i) =>
      chess.put({ type, color: "w" }, positions[i]),
    );
    if (chess.isAttacked(opponent, "w")) continue;
    const fen = chess.fen();
    if (seen.has(fen)) continue;
    const moves = chess.moves({ verbose: true });
    const mates = moves.filter((move) => move.san.endsWith("#"));
    let solutions = {};
    if (!group.inTwo) {
      if (
        !mates.length ||
        mates.length > 2 ||
        (group.promotion && mates.some((move) => !move.promotion))
      )
        continue;
      solutions = Object.fromEntries(mates.map((move) => [uci(move), null]));
    } else {
      if (mates.length) continue;
      for (const move of moves) {
        chess.move(move);
        const replies = chess.moves({ verbose: true });
        const branches = {};
        for (const reply of replies) {
          chess.move(reply);
          const finishes = chess
            .moves({ verbose: true })
            .filter((m) => m.san.endsWith("#"));
          chess.undo();
          if (!finishes.length) break;
          branches[uci(reply)] = finishes.map(uci);
        }
        if (replies.length && Object.keys(branches).length === replies.length)
          solutions[uci(move)] = branches;
        chess.undo();
      }
      if (Object.keys(solutions).length !== 1) continue;
    }
    found++;
    seen.add(fen);
    puzzles.push({
      fen,
      label: group.label,
      depth: group.inTwo ? 2 : 1,
      solutions,
    });
  }
}
writeFileSync(
  "src/puzzles.js",
  "export const puzzles = " + JSON.stringify(puzzles, null, 2) + ";\n",
);
