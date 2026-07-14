import { ChessEngine } from './game/chess-engine.js';
import { Board } from './game/board.js';
import { MoveSelector } from './game/input.js';

const canvas = document.getElementById('board-canvas');
const turnIndicator = document.getElementById('turn-indicator');
const statsLabel = document.getElementById('stats');
const banner = document.getElementById('banner');
const difficultySelect = document.getElementById('difficulty-select');
const undoBtn = document.getElementById('undo-btn');
const newGameBtn = document.getElementById('new-game-btn');
const closeBtn = document.getElementById('close-btn');

const engine = new ChessEngine();
const selector = new MoveSelector(engine);
const board = new Board(canvas, { onSquareClick: handleSquareClick });

const PLAYER_COLOR = 'w';
let lastMove = null;
let botThinking = false;
let stats = { wins: 0, losses: 0, draws: 0 };

// Parses a UCI move string ("e2e4", "e7e8q") into a chess.js move object.
function parseUciMove(uci) {
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci[4] : undefined
  };
}

async function init() {
  const savedDifficulty = await window.chessAPI.getStore('difficulty');
  if (savedDifficulty) difficultySelect.value = savedDifficulty;

  const savedStats = await window.chessAPI.getStore('stats');
  if (savedStats) stats = savedStats;

  render();
  updateStatsLabel();
}

function handleSquareClick(square) {
  if (botThinking || engine.isGameOver() || engine.turn() !== PLAYER_COLOR) return;

  const result = selector.handleSquareClick(square);
  if (result.type === 'move' && result.move) {
    lastMove = { from: result.move.from, to: result.move.to };
    render();
    if (checkGameOver()) return;
    requestBotMove();
    return;
  }
  render();
}

async function requestBotMove() {
  botThinking = true;
  showBanner('Bot is thinking...', false);
  const difficulty = difficultySelect.value;
  const fenAtRequest = engine.fen();
  try {
    const uci = await window.chessAPI.getBotMove(fenAtRequest, difficulty);
    // Ignore a stale reply if the game was reset/undone while thinking.
    if (engine.fen() !== fenAtRequest) return;
    if (uci) {
      const result = engine.move(parseUciMove(uci));
      if (result) lastMove = { from: result.from, to: result.to };
    }
  } catch (err) {
    console.error('Bot move failed:', err);
  } finally {
    botThinking = false;
    render();
    checkGameOver();
  }
}

function render() {
  board.render(engine.board(), {
    selected: selector.selected,
    legalMoves: selector.legalMoves,
    lastMove,
    checkSquare: engine.inCheckSquare()
  });

  const turn = engine.turn() === 'w' ? 'White' : 'Black';
  turnIndicator.textContent = engine.isGameOver() ? 'Game over' : `${turn} to move`;

  if (!botThinking) hideBanner();
}

function checkGameOver() {
  if (!engine.isGameOver()) return false;

  if (engine.isCheckmate()) {
    const winnerIsPlayer = engine.turn() !== PLAYER_COLOR;
    if (winnerIsPlayer) {
      stats.wins++;
      showBanner('Checkmate — you win!', true);
    } else {
      stats.losses++;
      showBanner('Checkmate — bot wins.', true);
    }
  } else {
    stats.draws++;
    showBanner(engine.isStalemate() ? 'Stalemate — draw.' : 'Draw.', true);
  }

  window.chessAPI.setStore('stats', stats);
  updateStatsLabel();
  return true;
}

function showBanner(text, persistent) {
  banner.textContent = text;
  banner.classList.remove('hidden');
  if (!persistent) {
    banner.dataset.transient = 'true';
  } else {
    delete banner.dataset.transient;
  }
}

function hideBanner() {
  if (banner.dataset.transient === 'true') {
    banner.classList.add('hidden');
    delete banner.dataset.transient;
  }
}

function updateStatsLabel() {
  statsLabel.textContent = `W:${stats.wins} L:${stats.losses} D:${stats.draws}`;
}

function newGame() {
  engine.reset();
  selector.reset();
  lastMove = null;
  botThinking = false;
  banner.classList.add('hidden');
  window.chessAPI.botNewGame();
  render();
}

undoBtn.addEventListener('click', () => {
  if (botThinking) return;
  // Undo both the bot's reply and the player's move so it's always the player's turn again.
  engine.undo();
  engine.undo();
  selector.reset();
  lastMove = null;
  banner.classList.add('hidden');
  render();
});

newGameBtn.addEventListener('click', newGame);

difficultySelect.addEventListener('change', () => {
  window.chessAPI.setStore('difficulty', difficultySelect.value);
});

closeBtn.addEventListener('click', () => {
  window.chessAPI.hideWindow();
});

init();

