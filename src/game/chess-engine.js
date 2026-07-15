// Thin wrapper around chess.js exposing just what the UI/bot need.
import { Chess } from '../../node_modules/chess.js/dist/esm/chess.js';

export class ChessEngine {
  constructor() {
    this.chess = new Chess();
  }

  reset() {
    this.chess.reset();
  }

  fen() {
    return this.chess.fen();
  }

  loadFen(fen) {
    this.chess.load(fen);
  }

  turn() {
    return this.chess.turn(); // 'w' | 'b'
  }

  board() {
    return this.chess.board(); // 8x8 array of {type, color} | null
  }

  movesFrom(square) {
    return this.chess.moves({ square, verbose: true });
  }

  move(moveObj) {
    return this.chess.move(moveObj);
  }

  undo() {
    return this.chess.undo();
  }

  isGameOver() {
    return this.chess.isGameOver();
  }

  isCheckmate() {
    return this.chess.isCheckmate();
  }

  isStalemate() {
    return this.chess.isStalemate();
  }

  isDraw() {
    return this.chess.isDraw();
  }

  isCheck() {
    return this.chess.isCheck();
  }

  history() {
    return this.chess.history({ verbose: true });
  }

  // Returns an 8x8 board array reflecting the current position with the given
  // premoves ({from,to}) applied loosely (ignoring legality) — used only to
  // display queued premoves and to chain multiple premoves.
  premoveBoard(premoves) {
    const tmp = new Chess(this.chess.fen());
    for (const pm of premoves) {
      const piece = tmp.get(pm.from);
      if (!piece) continue;
      tmp.remove(pm.from);
      tmp.remove(pm.to);
      try {
        tmp.put({ type: piece.type, color: piece.color }, pm.to);
      } catch (e) {
        /* illegal placement (e.g. pawn on last rank) — skip for display */
      }
    }
    return tmp.board();
  }

  inCheckSquare() {
    if (!this.chess.isCheck()) return null;
    const color = this.chess.turn();
    const board = this.chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (piece && piece.type === 'k' && piece.color === color) {
          const file = 'abcdefgh'[c];
          const rank = 8 - r;
          return `${file}${rank}`;
        }
      }
    }
    return null;
  }
}
