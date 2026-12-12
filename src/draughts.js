// 8×8 Russian draughts. A move is a complete path, including every landing.
const files = "abcdefgh";
const directions = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];
const other = (side) => (side === "w" ? "b" : "w");
function offset(square, dx, dy) {
  const file = files.indexOf(square[0]) + dx;
  const rank = Number(square[1]) + dy;
  return files[file] && rank >= 1 && rank <= 8 ? files[file] + rank : null;
}
function promote(piece, square) {
  return square[1] === (piece[0] === "w" ? "8" : "1") ? piece[0] + "D" : piece;
}
function startingPieces() {
  const pieces = {};
  for (const file of files)
    for (const rank of [1, 2, 3, 6, 7, 8]) {
      if ((files.indexOf(file) + rank) % 2)
        pieces[file + rank] = rank < 4 ? "wm" : "bm";
    }
  return pieces;
}
function encode(pieces, turn) {
  return (
    turn +
    " " +
    Object.keys(pieces)
      .sort()
      .map((sq) => sq + pieces[sq])
      .join(" ")
  );
}
export function layout(white, black, turn = "w") {
  const pieces = {};
  for (const [side, group] of [
    ["w", white],
    ["b", black],
  ])
    for (const token of group.split(" ").filter(Boolean)) {
      const sq = token.slice(-2);
      if (
        !/^[a-h][1-8]$/.test(sq) ||
        (files.indexOf(sq[0]) + Number(sq[1])) % 2 !== 1 ||
        pieces[sq]
      )
        throw Error("Shashka katagi xato: " + token);
      pieces[sq] = side + (token.startsWith("D") ? "D" : "m");
    }
  return encode(pieces, turn);
}
function legalMoves(pieces, turn) {
  const captures = [],
    quiet = [];
  function collect(from, at, piece, path, taken) {
    let continued = false;
    const king = piece[1] === "D";
    for (const [dx, dy] of directions) {
      let victim = offset(at, dx, dy);
      if (king)
        while (victim && !pieces[victim]) victim = offset(victim, dx, dy);
      // Captured men block the diagonal until the entire turn is over.
      if (
        !victim ||
        !pieces[victim] ||
        pieces[victim][0] === turn ||
        taken.includes(victim)
      )
        continue;
      let to = offset(victim, dx, dy);
      while (to && !pieces[to]) {
        continued = true;
        collect(
          from,
          to,
          promote(piece, to),
          [...path, to],
          [...taken, victim],
        );
        if (!king) break;
        to = offset(to, dx, dy);
      }
    }
    if (!continued && taken.length)
      captures.push({
        from,
        to: at,
        path,
        taken,
        piece,
        color: turn,
        captured: taken.length,
        san: [from, ...path].join(":"),
      });
  }
  for (const from of Object.keys(pieces)) {
    const piece = pieces[from];
    if (piece[0] !== turn) continue;
    delete pieces[from];
    collect(from, from, piece, [], []);
    pieces[from] = piece;
    if (captures.length) continue;
    for (const [dx, dy] of directions) {
      if (piece[1] === "m" && dy !== (turn === "w" ? 1 : -1)) continue;
      let to = offset(from, dx, dy);
      while (to && !pieces[to]) {
        quiet.push({
          from,
          to,
          path: [to],
          taken: [],
          piece: promote(piece, to),
          color: turn,
          san: from + "–" + to,
        });
        if (piece[1] === "m") break;
        to = offset(to, dx, dy);
      }
    }
  }
  return captures.length ? captures : quiet;
}
function applyPath(pieces, move) {
  const next = { ...pieces };
  delete next[move.from];
  for (const square of move.taken) delete next[square];
  next[move.to] = move.piece;
  return next;
}
function endingLimit(pieces) {
  const all = Object.values(pieces);
  for (const side of ["w", "b"]) {
    const lone = Object.keys(pieces).filter((sq) => pieces[sq][0] === side);
    if (lone.length !== 1 || pieces[lone[0]][1] !== "D") continue;
    const strong = all.filter((p) => p[0] !== side);
    const kings = strong.filter((p) => p[1] === "D").length;
    const diagonal = files.indexOf(lone[0][0]) + 1 === Number(lone[0][1]);
    if (
      (strong.length <= 2 && kings > 0) ||
      (strong.length === 3 && diagonal && kings > 0)
    )
      return [other(side), 5];
    if (kings >= 3) return [other(side), 15];
  }
  return null;
}

export class Draughts {
  constructor(fen) {
    this.stack = [];
    this.pieces = startingPieces();
    this.side = "w";
    if (fen) {
      const [turn, ...list] = fen.split(" ");
      this.side = turn;
      this.pieces = Object.fromEntries(
        list.filter(Boolean).map((s) => [s.slice(0, 2), s.slice(2)]),
      );
    }
    this.seen = new Map([[this.fen(), 1]]);
    this.quietKings = 0;
    this.balanced = 0;
    this.limited = 0;
    this.tags = {};
  }
  fen() {
    return encode(this.pieces, this.side);
  }
  turn() {
    return this.side;
  }
  get(sq) {
    const p = this.pieces[sq];
    return p ? { color: p[0], type: p[1] } : undefined;
  }
  moves({ square } = {}) {
    this.cached ??= legalMoves(this.pieces, this.side);
    return square ? this.cached.filter((m) => m.from === square) : this.cached;
  }
  isCheck() {
    return false;
  }
  isCheckmate() {
    return !this.moves().length;
  }
  isDraw() {
    if (this.isCheckmate()) return false;
    const count = Object.keys(this.pieces).length;
    const limit = endingLimit(this.pieces);
    return (
      this.seen.get(this.fen()) >= 3 ||
      this.quietKings >= 30 ||
      (limit && this.limited >= limit[1]) ||
      (count <= 5 && this.balanced >= 60) ||
      (count <= 7 && this.balanced >= 120)
    );
  }
  isGameOver() {
    return this.isCheckmate() || this.isDraw();
  }
  history({ verbose } = {}) {
    return verbose ? [...this.stack] : this.stack.map((m) => m.san);
  }
  move(input) {
    if (this.isGameOver()) throw Error("Partiya yakunlangan");
    if (!/^[a-h][1-8]$/.test(input?.from) || !/^[a-h][1-8]$/.test(input?.to))
      throw Error("Boshlang‘ich va oxirgi katakni ko‘rsating");
    const path = input.path ?? [input.to];
    const m = this.moves({ square: input.from }).find(
      (candidate) =>
        candidate.to === input.to &&
        Array.isArray(path) &&
        path.length === candidate.path.length &&
        candidate.path.every((sq, i) => sq === path[i]),
    );
    if (!m) throw Error("Shashkada bu yurish mumkin emas");
    const before = this.fen();
    const source = this.pieces[m.from];
    const oldLimit = endingLimit(this.pieces);
    this.pieces = applyPath(this.pieces, m);
    const limit = endingLimit(this.pieces);
    if (
      !limit ||
      limit[0] !== oldLimit?.[0] ||
      limit[1] !== oldLimit?.[1] ||
      m.captured ||
      m.piece !== source
    )
      this.limited = 0;
    else if (this.side === limit[0]) this.limited++;
    this.quietKings =
      !m.captured && source[1] === "D" ? this.quietKings + 1 : 0;
    const material = Object.values(this.pieces);
    this.balanced =
      !m.captured &&
      source === m.piece &&
      material.includes("wD") &&
      material.includes("bD")
        ? this.balanced + 1
        : 0;
    this.side = other(this.side);
    this.cached = null;
    const key = this.fen();
    this.seen.set(key, (this.seen.get(key) ?? 0) + 1);
    const record = { ...m, before };
    this.stack.push(record);
    return record;
  }
  preview(from, path) {
    const board = new Draughts(this.fen());
    let piece = board.pieces[from];
    delete board.pieces[from];
    for (const square of path) piece = promote(piece, square);
    board.pieces[path.at(-1)] = piece;
    return board;
  }
  setHeader(key, value) {
    this.tags[key] = value;
  }
  setComment(text) {
    this.stack.at(-1).comment = text;
  }
  pgn() {
    const tags = Object.entries(this.tags)
      .map(([key, value]) => "[" + key + ' "' + value + '"]')
      .join("\n");
    return (
      "Shashka 8×8\n" +
      tags +
      "\n" +
      this.stack
        .map(
          (m, i) =>
            (i % 2 ? "" : i / 2 + 1 + ". ") +
            m.san +
            (m.comment ? " {" + m.comment + "}" : ""),
        )
        .join(" ")
    );
  }
}

// Bounded negamax search runs in its own worker.
export function bestMove(board, level) {
  const depth = level >= 16 ? 6 : level >= 8 ? 4 : 2;
  let budget = level >= 16 ? 24000 : level >= 8 ? 4500 : 500;
  function score(pieces, turn, left, alpha, beta) {
    const moves = legalMoves(pieces, turn);
    if (!moves.length) return -100000 - left;
    if (--budget < 0 || left <= 0) {
      let value = 0;
      for (const [sq, p] of Object.entries(pieces)) {
        const advance = p[0] === "w" ? Number(sq[1]) : 9 - Number(sq[1]);
        const worth = p[1] === "D" ? 315 : 100 + advance * 4;
        value += p[0] === turn ? worth : -worth;
      }
      return value;
    }
    for (const m of moves) {
      const result = -score(
        applyPath(pieces, m),
        other(turn),
        left - 1,
        -beta,
        -alpha,
      );
      alpha = Math.max(alpha, result);
      if (alpha >= beta) break;
    }
    return alpha;
  }
  let best = -Infinity,
    candidates = [];
  const moves = board.moves();
  const share = Math.floor(budget / moves.length);
  for (const move of moves) {
    budget = share;
    const result = -score(
      applyPath(board.pieces, move),
      other(board.turn()),
      depth - 1,
      -Infinity,
      Infinity,
    );
    if (result > best) {
      best = result;
      candidates = [];
    }
    if (result === best) candidates.push(move);
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}
