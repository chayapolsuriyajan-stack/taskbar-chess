import { ChessEngine } from './game/chess-engine.js';
import { Board } from './game/board.js';
import { MoveSelector } from './game/input.js';

// --- Element refs ---
const canvas = document.getElementById('board-canvas');
const turnIndicator = document.getElementById('turn-indicator');
const statsLabel = document.getElementById('stats');
const banner = document.getElementById('banner');

const difficultyLabel = document.getElementById('difficulty-label');
const difficultySelect = document.getElementById('difficulty-select');
const undoBtn = document.getElementById('undo-btn');
const resignBtn = document.getElementById('resign-btn');
const newGameBtn = document.getElementById('new-game-btn');
const menuBtn = document.getElementById('menu-btn');
const closeBtn = document.getElementById('close-btn');

const settingsBtn = document.getElementById('settings-btn');
const settingsMenu = document.getElementById('settings-menu');
const scaleButtons = [...document.querySelectorAll('.scale-btn')];
const snapButtons = [...document.querySelectorAll('.snap-btn')];
const pinCheck = document.getElementById('pin-check');

const menuOverlay = document.getElementById('menu-overlay');
const menuMain = document.getElementById('menu-main');
const menuLichess = document.getElementById('menu-lichess');
const modeBotBtn = document.getElementById('mode-bot-btn');
const modeLichessBtn = document.getElementById('mode-lichess-btn');

const lichessLoggedOut = document.getElementById('lichess-logged-out');
const lichessLoggedIn = document.getElementById('lichess-logged-in');
const lichessLoginBtn = document.getElementById('lichess-login-btn');
const lichessLogoutBtn = document.getElementById('lichess-logout-btn');
const lichessUsername = document.getElementById('lichess-username');
const tcButtons = [...document.querySelectorAll('.tc-btn')];
const ratedCheck = document.getElementById('rated-check');
const findOpponentBtn = document.getElementById('find-opponent-btn');
const seekingBox = document.getElementById('seeking-box');
const seekingText = document.getElementById('seeking-text');
const cancelSeekBtn = document.getElementById('cancel-seek-btn');
const lichessError = document.getElementById('lichess-error');
const lichessBackBtn = document.getElementById('lichess-back-btn');

// --- Game objects ---
const engine = new ChessEngine();
const selector = new MoveSelector(engine);
const board = new Board(canvas, { onSquareClick: handleSquareClick });

// --- State ---
let mode = null;              // null (menu) | 'bot' | 'lichess'
let humanColor = 'w';         // side the local human controls
let lastMove = null;
let botThinking = false;
let stats = { wins: 0, losses: 0, draws: 0 };

// Lichess state
let lichessGameId = null;
let lichessInitialFen = null;
let lichessOver = false;
let expectingLichessGame = false;
let selectedTC = { time: 10, inc: 0 };

// Premove state — a queue of {from,to} entered while it's the opponent's turn.
let premoves = [];
let premoveSel = null;

function gameIsOver() {
  return mode === 'lichess' ? lichessOver : engine.isGameOver();
}
function clearPremoves() {
  premoves = [];
  premoveSel = null;
}
function squareToRC(sq) {
  return { row: 8 - parseInt(sq[1], 10), col: sq.charCodeAt(0) - 97 };
}

// --- Move helpers ---
function parseUciMove(uci) {
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci[4] : undefined
  };
}
function toUci(move) {
  return move.from + move.to + (move.promotion || '');
}

// ============================================================
//  Init
// ============================================================
async function init() {
  const savedDifficulty = await window.chessAPI.getStore('difficulty');
  if (savedDifficulty) difficultySelect.value = savedDifficulty;
  const savedStats = await window.chessAPI.getStore('stats');
  if (savedStats) stats = savedStats;
  updateStatsLabel();

  await initSettings();
  setupLichessListeners();
  showMenu();
  render();
}

// ============================================================
//  Pre-game menu / mode switching
// ============================================================
function showMenu() {
  mode = null;
  expectingLichessGame = false;
  clearPremoves();
  window.chessAPI.lichessCancelSeek().catch(() => {});
  window.chessAPI.setAutoHide(true);

  menuOverlay.classList.remove('hidden');
  menuMain.classList.remove('hidden');
  menuLichess.classList.add('hidden');
  seekingBox.classList.add('hidden');
  updateStatsLabel();
  turnIndicator.textContent = 'Choose a game';
}

function startBotGame() {
  mode = 'bot';
  humanColor = 'w';
  board.flipped = false;
  engine.reset();
  selector.reset();
  clearPremoves();
  lastMove = null;
  botThinking = false;
  lichessGameId = null;
  window.chessAPI.botNewGame();
  window.chessAPI.setAutoHide(true);

  menuOverlay.classList.add('hidden');
  difficultyLabel.classList.remove('hidden');
  undoBtn.classList.remove('hidden');
  newGameBtn.classList.remove('hidden');
  menuBtn.classList.remove('hidden');
  resignBtn.classList.add('hidden');
  hideBanner(true);
  updateStatsLabel();
  render();
}

async function openLichessPanel() {
  expectingLichessGame = true;
  menuMain.classList.add('hidden');
  menuLichess.classList.remove('hidden');
  lichessError.classList.add('hidden');
  seekingBox.classList.add('hidden');
  findOpponentBtn.classList.remove('hidden');
  const st = await window.chessAPI.lichessStatus();
  applyLichessStatus(st);
}

function applyLichessStatus(st) {
  if (st && st.loggedIn) {
    lichessLoggedOut.classList.add('hidden');
    lichessLoggedIn.classList.remove('hidden');
    lichessUsername.textContent = st.username || '(you)';
  } else {
    lichessLoggedOut.classList.remove('hidden');
    lichessLoggedIn.classList.add('hidden');
  }
}

// ============================================================
//  Move input (both modes)
// ============================================================
function handleSquareClick(square) {
  if (!mode || gameIsOver()) return;

  // Opponent to move → build premoves instead of moving.
  if (engine.turn() !== humanColor) {
    handlePremoveClick(square);
    return;
  }

  // Our turn → normal move.
  const result = selector.handleSquareClick(square);
  if (result.type === 'move' && result.move) {
    lastMove = { from: result.move.from, to: result.move.to };
    render();
    if (mode === 'bot') {
      if (checkGameOver()) return;
      requestBotMove();
    } else if (mode === 'lichess') {
      window.chessAPI.lichessMove(lichessGameId, toUci(result.move)).catch(() => {
        showBanner('Move rejected', false); // stream re-syncs the true position
      });
    }
    return;
  }
  render();
}

// Build/extend the premove queue while it's the opponent's turn.
function handlePremoveClick(square) {
  const shadow = engine.premoveBoard(premoves);
  const pieceAt = (sq) => {
    const { row, col } = squareToRC(sq);
    return shadow[row][col];
  };

  if (!premoveSel) {
    const p = pieceAt(square);
    if (p && p.color === humanColor) premoveSel = square;
    render();
    return;
  }
  if (square === premoveSel) {
    premoveSel = null;
    render();
    return;
  }
  const p = pieceAt(square);
  if (p && p.color === humanColor) {
    premoveSel = square; // switch selected piece
    render();
    return;
  }
  premoves.push({ from: premoveSel, to: square });
  premoveSel = null;
  render();
}

// When it becomes our turn, play the first queued premove (if still legal).
function maybeExecutePremove() {
  if (gameIsOver()) return;
  if (engine.turn() !== humanColor) return;

  if (premoves.length === 0) {
    // A piece was picked up (premoveSel) but never given a destination before
    // our real turn arrived — drop it instead of leaving it looking selected
    // forever (it would otherwise only clear on a right-click).
    if (premoveSel) {
      premoveSel = null;
      render();
    }
    return;
  }

  const pm = premoves[0];
  const legal = engine.movesFrom(pm.from).find((m) => m.to === pm.to);
  if (!legal) {
    clearPremoves(); // illegal premove cancels the whole chain (chess.com behaviour)
    render();
    return;
  }
  premoves.shift();
  const promotion = legal.piece === 'p' && (pm.to[1] === '8' || pm.to[1] === '1') ? 'q' : undefined;
  const result = engine.move({ from: pm.from, to: pm.to, promotion });
  if (!result) {
    clearPremoves();
    render();
    return;
  }
  lastMove = { from: result.from, to: result.to };
  selector.reset();
  render();

  if (mode === 'bot') {
    if (!checkGameOver()) requestBotMove();
  } else if (mode === 'lichess') {
    window.chessAPI.lichessMove(lichessGameId, toUci(result)).catch(() => showBanner('Move rejected', false));
  }
}

// ============================================================
//  Bot mode
// ============================================================
async function requestBotMove() {
  botThinking = true;
  showBanner('Bot is thinking...', false);
  const difficulty = difficultySelect.value;
  const fenAtRequest = engine.fen();
  try {
    const uci = await window.chessAPI.getBotMove(fenAtRequest, difficulty);
    if (engine.fen() !== fenAtRequest) return; // stale (reset/undo)
    if (uci) {
      const result = engine.move(parseUciMove(uci));
      if (result) lastMove = { from: result.from, to: result.to };
    }
  } catch (err) {
    console.error('Bot move failed:', err);
  } finally {
    botThinking = false;
    render();
    if (!checkGameOver()) maybeExecutePremove();
  }
}

function checkGameOver() {
  if (!engine.isGameOver()) return false;
  if (engine.isCheckmate()) {
    const winnerIsHuman = engine.turn() !== humanColor;
    if (winnerIsHuman) {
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

// ============================================================
//  Lichess mode
// ============================================================
function setupLichessListeners() {
  window.chessAPI.onLichessEvent((ev) => {
    if (ev.type === 'seekError') {
      showLichessError(ev.error || 'Seek failed');
      seekingBox.classList.add('hidden');
      findOpponentBtn.classList.remove('hidden');
    }
  });
  window.chessAPI.onLichessGameState((gs) => handleLichessGameState(gs));
}

function enterLichessGame(gs) {
  mode = 'lichess';
  lichessGameId = gs.gameId;
  lichessOver = false;
  humanColor = gs.color === 'black' ? 'b' : 'w';
  lichessInitialFen = gs.initialFen || null;
  board.flipped = humanColor === 'b';
  clearPremoves();

  menuOverlay.classList.add('hidden');
  difficultyLabel.classList.add('hidden');
  undoBtn.classList.add('hidden');
  newGameBtn.classList.add('hidden');
  menuBtn.classList.add('hidden');
  resignBtn.classList.remove('hidden');
  seekingBox.classList.add('hidden');
  hideBanner(true);
  window.chessAPI.setAutoHide(false); // keep a live game visible
}

function handleLichessGameState(gs) {
  const isCurrent = mode === 'lichess' && lichessGameId === gs.gameId;
  if (!isCurrent) {
    if (!expectingLichessGame) return; // ignore stray/old games
    enterLichessGame(gs);
  }

  if (gs.initialFen) lichessInitialFen = gs.initialFen;
  if (lichessInitialFen) engine.loadFen(lichessInitialFen);
  else engine.reset();

  lastMove = applyMovesString(gs.moves);
  selector.reset();
  render();
  updateClocks(gs);

  if (gs.status && gs.status !== 'started' && gs.status !== 'created') {
    handleLichessGameOver(gs);
    return;
  }
  maybeExecutePremove();
}

function applyMovesString(movesStr) {
  let last = null;
  if (movesStr) {
    for (const uci of movesStr.trim().split(/\s+/)) {
      if (!uci) continue;
      const res = engine.move(parseUciMove(uci));
      if (res) last = { from: res.from, to: res.to };
    }
  }
  return last;
}

function handleLichessGameOver(gs) {
  if (lichessOver) return;
  lichessOver = true;
  window.chessAPI.setAutoHide(true);

  let msg;
  if (gs.winner) {
    const iWon =
      (gs.winner === 'white' && humanColor === 'w') ||
      (gs.winner === 'black' && humanColor === 'b');
    msg = `${iWon ? 'You win!' : 'You lose.'} (${gs.status})`;
  } else {
    msg = `Draw (${gs.status})`;
  }
  showBanner(msg, true);
  resignBtn.classList.add('hidden');
  menuBtn.classList.remove('hidden'); // let the player return to the menu
}

function updateClocks(gs) {
  if (mode !== 'lichess') return;
  const meWhite = humanColor === 'w';
  const myMs = meWhite ? gs.wtime : gs.btime;
  const oppMs = meWhite ? gs.btime : gs.wtime;
  statsLabel.textContent = `You ${fmtClock(myMs)} · Opp ${fmtClock(oppMs)}`;
}

function fmtClock(ms) {
  if (typeof ms !== 'number' || !isFinite(ms)) return '--:--';
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ============================================================
//  Rendering / banners
// ============================================================
function render() {
  // Premove state only ever means anything while it's the opponent's turn —
  // never let a stale queue/pick leak red highlights into our own turn.
  const isOpponentTurn = mode && engine.turn() !== humanColor;
  const hasPremoves = isOpponentTurn && (premoves.length > 0 || premoveSel !== null);
  const boardState = hasPremoves ? engine.premoveBoard(premoves) : engine.board();
  const premoveSquares = [];
  for (const pm of premoves) premoveSquares.push(pm.from, pm.to);
  if (premoveSel) premoveSquares.push(premoveSel);

  board.render(boardState, {
    selected: engine.turn() === humanColor ? selector.selected : null,
    legalMoves: engine.turn() === humanColor ? selector.legalMoves : [],
    lastMove,
    checkSquare: hasPremoves ? null : engine.inCheckSquare(),
    premoveSquares
  });

  if (mode === 'lichess' && !lichessOver) {
    turnIndicator.textContent = engine.turn() === humanColor ? 'Your move' : "Opponent's move";
  } else if (mode && engine.isGameOver()) {
    turnIndicator.textContent = 'Game over';
  } else if (mode) {
    turnIndicator.textContent = `${engine.turn() === 'w' ? 'White' : 'Black'} to move`;
  }

  if (!botThinking) hideBanner();
}

function showBanner(text, persistent) {
  banner.textContent = text;
  banner.classList.remove('hidden');
  if (!persistent) banner.dataset.transient = 'true';
  else delete banner.dataset.transient;
}

function hideBanner(force) {
  if (force || banner.dataset.transient === 'true') {
    banner.classList.add('hidden');
    delete banner.dataset.transient;
  }
}

function updateStatsLabel() {
  if (mode !== 'lichess') {
    statsLabel.textContent = `W:${stats.wins} L:${stats.losses} D:${stats.draws}`;
  }
}

function showLichessError(text) {
  lichessError.textContent = text;
  lichessError.classList.remove('hidden');
}

// ============================================================
//  Settings (scale + snap)
// ============================================================
async function initSettings() {
  const scale = (await window.chessAPI.getStore('scale')) || 1;
  markActiveScale(scale);
  const anchor = await window.chessAPI.getStore('snapAnchor');
  if (anchor) markActiveSnap(anchor);
  const pinned = await window.chessAPI.getStore('alwaysOnTop');
  pinCheck.checked = !!pinned;
  const def = tcButtons.find((b) => b.dataset.default === 'true') || tcButtons[0];
  if (def) {
    selectedTC = { time: parseFloat(def.dataset.time), inc: parseInt(def.dataset.inc, 10) };
    markActive(tcButtons, def);
  }
}

function markActive(group, activeEl) {
  group.forEach((el) => el.classList.toggle('active', el === activeEl));
}
function markActiveScale(scale) {
  const el = scaleButtons.find((b) => parseFloat(b.dataset.scale) === parseFloat(scale));
  markActive(scaleButtons, el);
}
function markActiveSnap(anchor) {
  const el = snapButtons.find((b) => b.dataset.anchor === anchor);
  markActive(snapButtons, el);
}

// ============================================================
//  Event wiring
// ============================================================
settingsBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  settingsMenu.classList.toggle('hidden');
});
document.addEventListener('click', (e) => {
  if (!settingsMenu.contains(e.target) && e.target !== settingsBtn) {
    settingsMenu.classList.add('hidden');
  }
});

scaleButtons.forEach((btn) => {
  btn.addEventListener('click', async () => {
    const s = parseFloat(btn.dataset.scale);
    await window.chessAPI.setScale(s);
    markActiveScale(s);
  });
});
snapButtons.forEach((btn) => {
  btn.addEventListener('click', async () => {
    await window.chessAPI.snapWindow(btn.dataset.anchor);
    markActiveSnap(btn.dataset.anchor);
  });
});
pinCheck.addEventListener('change', () => {
  window.chessAPI.setPinned(pinCheck.checked);
});

modeBotBtn.addEventListener('click', startBotGame);
modeLichessBtn.addEventListener('click', openLichessPanel);
lichessBackBtn.addEventListener('click', () => {
  expectingLichessGame = false;
  window.chessAPI.lichessCancelSeek().catch(() => {});
  menuLichess.classList.add('hidden');
  menuMain.classList.remove('hidden');
});

lichessLoginBtn.addEventListener('click', async () => {
  lichessLoginBtn.disabled = true;
  lichessLoginBtn.textContent = 'Waiting for browser…';
  try {
    const st = await window.chessAPI.lichessLogin();
    applyLichessStatus(st);
  } catch (e) {
    showLichessError('Login failed: ' + (e.message || e));
  } finally {
    lichessLoginBtn.disabled = false;
    lichessLoginBtn.textContent = 'Login with Lichess';
  }
});

lichessLogoutBtn.addEventListener('click', async () => {
  await window.chessAPI.lichessLogout();
  applyLichessStatus({ loggedIn: false });
});

tcButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedTC = { time: parseFloat(btn.dataset.time), inc: parseInt(btn.dataset.inc, 10) };
    markActive(tcButtons, btn);
  });
});

findOpponentBtn.addEventListener('click', async () => {
  lichessError.classList.add('hidden');
  seekingBox.classList.remove('hidden');
  findOpponentBtn.classList.add('hidden');
  seekingText.textContent = 'Searching for an opponent…';
  expectingLichessGame = true;
  try {
    await window.chessAPI.lichessSeek({
      time: selectedTC.time,
      increment: selectedTC.inc,
      rated: ratedCheck.checked
    });
  } catch (e) {
    showLichessError('Seek failed: ' + (e.message || e));
    seekingBox.classList.add('hidden');
    findOpponentBtn.classList.remove('hidden');
  }
});

cancelSeekBtn.addEventListener('click', async () => {
  await window.chessAPI.lichessCancelSeek();
  seekingBox.classList.add('hidden');
  findOpponentBtn.classList.remove('hidden');
});

resignBtn.addEventListener('click', async () => {
  if (mode !== 'lichess' || !lichessGameId || lichessOver) return;
  await window.chessAPI.lichessResign(lichessGameId);
});

undoBtn.addEventListener('click', () => {
  if (mode !== 'bot' || botThinking) return;
  engine.undo(); // bot reply
  engine.undo(); // player move
  selector.reset();
  clearPremoves();
  lastMove = null;
  hideBanner(true);
  render();
});

// Right-click anywhere on the board cancels all queued premoves.
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (premoves.length > 0 || premoveSel) {
    clearPremoves();
    render();
  }
});

newGameBtn.addEventListener('click', () => {
  if (mode === 'bot') startBotGame();
});

menuBtn.addEventListener('click', showMenu);

difficultySelect.addEventListener('change', () => {
  window.chessAPI.setStore('difficulty', difficultySelect.value);
});

closeBtn.addEventListener('click', () => {
  window.chessAPI.hideWindow();
});

init();

// Debug/testing handle (read-only inspection of game state).
window.__chess = {
  get mode() { return mode; },
  get premoves() { return premoves.slice(); },
  get fen() { return engine.fen(); },
  get turn() { return engine.turn(); }
};
