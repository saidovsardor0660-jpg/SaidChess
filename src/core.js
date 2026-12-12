export function elo(a, b, s) {
  const d = Math.round(32 * (s - 1 / (1 + 10 ** ((b - a) / 400))));
  return [a + d, b - d];
}
export function resultFor(chess) {
  return chess.isCheckmate()
    ? chess.turn() === "w"
      ? "b"
      : "w"
    : chess.isDraw()
      ? "draw"
      : null;
}
export function timeLeft(g, now) {
  const t = { ...g.clock };
  if (!g.result) t[g.turn] = Math.max(0, t[g.turn] - (now - g.at));
  return t;
}
export function pair(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 2)
    out.push([ids[i], ids[i + 1] || null]);
  return out;
}

export function ratingReport(white, black, game) {
  const expected = 1 / (1 + 10 ** ((black - white) / 400));
  const score = game.result === "w" ? 1 : game.result === "b" ? 0 : 0.5;
  const duration = Math.min(game.moves.length, 40);
  const factor =
    game.reason === "mate"
      ? 32 + Math.floor(duration / 10)
      : game.reason === "timeout" || game.reason === "resign"
        ? 24 + Math.floor(duration / 5)
        : 32;
  const change = Math.round(factor * (score - expected));
  return {
    before: { w: white, b: black },
    after: { w: white + change, b: black - change },
    delta: { w: change, b: -change },
    expected: { w: expected, b: 1 - expected },
    factor,
  };
}

export function timeFormat(minutes, increment = 0) {
  const estimate = minutes + (increment * 40) / 60;
  return estimate < 3 ? "bullet" : estimate < 10 ? "blitz" : "rapid";
}

export function timeoutResult(chess) {
  const winner = chess.turn() === "w" ? "b" : "w";
  const pieces = chess.board().flat().filter(Boolean);
  const material = pieces.filter(
    (piece) => piece.color === winner && piece.type !== "k",
  );
  if (!material.length || chess.isInsufficientMaterial()) return "draw";
  return winner;
}
