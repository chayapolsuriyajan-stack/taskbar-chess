import { PIECE_GLYPHS } from './piece-glyphs.js';

const CELL = 40; // px per square, keeps pixel art crisp at a small window size
const BOARD_PX = CELL * 8;
const GLYPH_SIZE = 16;
const GLYPH_SCALE = CELL / GLYPH_SIZE;

// chess.com-style green palette:
//   #ffffff white · #69923e light green · #4e7837 dark green
//   #4b4847 dark gray · #2c2b29 near-black
const COLORS = {
  light: '#69923e',
  dark: '#4e7837',
  selected: 'rgba(255, 241, 130, 0.55)',
  legalDot: 'rgba(20, 20, 20, 0.40)',
  legalCapture: 'rgba(200, 50, 40, 0.55)',
  lastMove: 'rgba(255, 241, 130, 0.40)',
  check: 'rgba(210, 40, 40, 0.65)',
  premove: 'rgba(220, 55, 50, 0.62)', // chess.com-style red premove highlight
  whitePiece: '#ffffff',
  whiteOutline: '#2c2b29',
  blackPiece: '#2c2b29',
  blackOutline: '#4b4847'
};

export class Board {
  constructor(canvas, { onSquareClick } = {}) {
    this.canvas = canvas;
    this.canvas.width = BOARD_PX;
    this.canvas.height = BOARD_PX;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.flipped = false;
    this.onSquareClick = onSquareClick;

    canvas.addEventListener('click', (e) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const px = (e.clientX - rect.left) * scaleX;
      const py = (e.clientY - rect.top) * scaleY;
      const col = Math.floor(px / CELL);
      const row = Math.floor(py / CELL);
      if (col < 0 || col > 7 || row < 0 || row > 7) return;
      const { file, rank } = this.cellToSquare(row, col);
      if (this.onSquareClick) this.onSquareClick(`${file}${rank}`);
    });
  }

  cellToSquare(row, col) {
    const displayRow = this.flipped ? 7 - row : row;
    const displayCol = this.flipped ? 7 - col : col;
    const file = 'abcdefgh'[displayCol];
    const rank = 8 - displayRow;
    return { file, rank };
  }

  squareToCell(square) {
    const file = square.charCodeAt(0) - 'a'.charCodeAt(0);
    const rank = parseInt(square[1], 10);
    let row = 8 - rank;
    let col = file;
    if (this.flipped) {
      row = 7 - row;
      col = 7 - col;
    }
    return { row, col };
  }

  drawGlyph(type, color, row, col) {
    const glyph = PIECE_GLYPHS[type];
    if (!glyph) return;
    const fill = color === 'w' ? COLORS.whitePiece : COLORS.blackPiece;
    const outline = color === 'w' ? COLORS.whiteOutline : COLORS.blackOutline;
    const originX = col * CELL;
    const originY = row * CELL;

    this.ctx.fillStyle = outline;
    for (let gy = 0; gy < GLYPH_SIZE; gy++) {
      const line = glyph[gy];
      for (let gx = 0; gx < GLYPH_SIZE; gx++) {
        if (line[gx] !== '#') continue;
        const hasNeighborGap =
          (line[gx - 1] !== '#') || (line[gx + 1] !== '#') ||
          ((glyph[gy - 1] || '')[gx] !== '#') || ((glyph[gy + 1] || '')[gx] !== '#');
        if (hasNeighborGap) {
          this.ctx.fillRect(
            originX + gx * GLYPH_SCALE - 1,
            originY + gy * GLYPH_SCALE - 1,
            GLYPH_SCALE + 2,
            GLYPH_SCALE + 2
          );
        }
      }
    }

    this.ctx.fillStyle = fill;
    for (let gy = 0; gy < GLYPH_SIZE; gy++) {
      const line = glyph[gy];
      for (let gx = 0; gx < GLYPH_SIZE; gx++) {
        if (line[gx] !== '#') continue;
        this.ctx.fillRect(
          originX + gx * GLYPH_SCALE,
          originY + gy * GLYPH_SCALE,
          GLYPH_SCALE,
          GLYPH_SCALE
        );
      }
    }
  }

  render(boardState, { selected, legalMoves = [], lastMove, checkSquare, premoveSquares = [] } = {}) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, BOARD_PX, BOARD_PX);

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const { file, rank } = this.cellToSquare(row, col);
        const square = `${file}${rank}`;
        const isLight = (row + col) % 2 === 0;
        ctx.fillStyle = isLight ? COLORS.light : COLORS.dark;
        ctx.fillRect(col * CELL, row * CELL, CELL, CELL);

        if (lastMove && (square === lastMove.from || square === lastMove.to)) {
          ctx.fillStyle = COLORS.lastMove;
          ctx.fillRect(col * CELL, row * CELL, CELL, CELL);
        }
        if (checkSquare && square === checkSquare) {
          ctx.fillStyle = COLORS.check;
          ctx.fillRect(col * CELL, row * CELL, CELL, CELL);
        }
        if (premoveSquares.includes(square)) {
          ctx.fillStyle = COLORS.premove;
          ctx.fillRect(col * CELL, row * CELL, CELL, CELL);
        }
        if (selected === square) {
          ctx.fillStyle = COLORS.selected;
          ctx.fillRect(col * CELL, row * CELL, CELL, CELL);
        }
      }
    }

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const { row: r, col: c } = this.squareToCellFromDisplay(row, col);
        const piece = boardState[r][c];
        if (piece) this.drawGlyph(piece.type, piece.color, row, col);
      }
    }

    for (const move of legalMoves) {
      const { row, col } = this.squareToCell(move.to);
      const cx = col * CELL + CELL / 2;
      const cy = row * CELL + CELL / 2;
      ctx.fillStyle = move.captured ? COLORS.legalCapture : COLORS.legalDot;
      ctx.beginPath();
      ctx.arc(cx, cy, move.captured ? CELL * 0.42 : CELL * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  squareToCellFromDisplay(displayRow, displayCol) {
    // Maps a screen row/col back to chess.js board() indices (row 0 = rank 8).
    const row = this.flipped ? 7 - displayRow : displayRow;
    const col = this.flipped ? 7 - displayCol : displayCol;
    return { row, col };
  }
}
