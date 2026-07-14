// Click-to-select, click-to-move selection state. Framework/DOM agnostic.
export class MoveSelector {
  constructor(engine) {
    this.engine = engine;
    this.selected = null;
    this.legalMoves = [];
  }

  reset() {
    this.selected = null;
    this.legalMoves = [];
  }

  // Returns { type: 'select' | 'move' | 'deselect' | 'reselect' | 'noop', move? }
  handleSquareClick(square) {
    if (!this.selected) {
      const moves = this.engine.movesFrom(square);
      if (moves.length === 0) return { type: 'noop' };
      this.selected = square;
      this.legalMoves = moves;
      return { type: 'select', square, moves };
    }

    if (square === this.selected) {
      this.reset();
      return { type: 'deselect' };
    }

    const target = this.legalMoves.find((m) => m.to === square);
    if (target) {
      const promotion = this._needsPromotion(target) ? 'q' : undefined;
      const result = this.engine.move({ from: target.from, to: target.to, promotion });
      this.reset();
      return { type: 'move', move: result };
    }

    // Clicked a different one of the player's own pieces: swap selection.
    const moves = this.engine.movesFrom(square);
    if (moves.length > 0) {
      this.selected = square;
      this.legalMoves = moves;
      return { type: 'reselect', square, moves };
    }

    this.reset();
    return { type: 'deselect' };
  }

  _needsPromotion(move) {
    return move.piece === 'p' && (move.to[1] === '8' || move.to[1] === '1');
  }
}
