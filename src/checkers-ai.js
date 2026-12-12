import { Draughts, bestMove } from "./draughts.js";
self.onmessage = ({ data }) => {
  const position = new Draughts(data.fen);
  self.postMessage({ fen: data.fen, move: bestMove(position, data.level) });
};
