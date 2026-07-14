// Runs a bundled Stockfish (lite-single WASM build) inside the Electron main
// process (Node context) and drives it over the UCI protocol. Running here
// rather than in the renderer avoids file:// WASM-loading limitations and keeps
// it cross-platform (no per-OS native binary to ship).
const initEngine = require('stockfish');

// Difficulty -> engine strength.
//   Stockfish's UCI_Elo limiter only reaches down to ~1320, so:
//   - medium (1600) and hard (2200) use UCI_Elo directly (accurate).
//   - easy (~800) is emulated: Stockfish can't natively play that weak, so we
//     drop Skill Level to 0 and search very shallow to force blunder-prone,
//     beginner-level play. The 800 figure is therefore approximate.
const DIFFICULTY = {
  easy: { limitStrength: false, elo: null, skill: 0, go: 'go depth 5' },
  medium: { limitStrength: true, elo: 1600, skill: 20, go: 'go movetime 500' },
  hard: { limitStrength: true, elo: 2200, skill: 20, go: 'go movetime 1000' }
};

class StockfishEngine {
  constructor() {
    this.engine = null;
    this.ready = false;
    this.listeners = [];
    this.currentDifficulty = null;
    this.busy = false;
    this._initPromise = null;
  }

  init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      this.engine = await initEngine('lite-single');
      this.engine.listener = (line) => {
        for (const fn of this.listeners.slice()) fn(line);
      };
      this._send('uci');
      await this._wait(/uciok/);
      this._send('isready');
      await this._wait(/readyok/);
      this.ready = true;
    })();
    return this._initPromise;
  }

  _send(cmd) {
    this.engine.sendCommand(cmd);
  }

  _wait(pattern, timeout = 20000) {
    return new Promise((resolve, reject) => {
      const done = (fn) => {
        clearTimeout(timer);
        const i = this.listeners.indexOf(listener);
        if (i >= 0) this.listeners.splice(i, 1);
        fn();
      };
      const listener = (line) => {
        if (pattern.test(line)) done(() => resolve(line));
      };
      const timer = setTimeout(
        () => done(() => reject(new Error('Stockfish timeout waiting for ' + pattern))),
        timeout
      );
      this.listeners.push(listener);
    });
  }

  async _applyDifficulty(difficulty) {
    const cfg = DIFFICULTY[difficulty] || DIFFICULTY.medium;
    if (this.currentDifficulty === difficulty) return cfg;
    this._send('setoption name Skill Level value ' + cfg.skill);
    this._send('setoption name UCI_LimitStrength value ' + (cfg.limitStrength ? 'true' : 'false'));
    if (cfg.limitStrength) this._send('setoption name UCI_Elo value ' + cfg.elo);
    this._send('isready');
    await this._wait(/readyok/);
    this.currentDifficulty = difficulty;
    return cfg;
  }

  newGame() {
    if (this.ready) {
      this._send('ucinewgame');
    }
  }

  // Returns a UCI move string (e.g. "e2e4" / "e7e8q") or null if none.
  async getBestMove(fen, difficulty) {
    await this.init();
    // Serialize requests — only one search runs at a time.
    while (this.busy) await new Promise((r) => setTimeout(r, 20));
    this.busy = true;
    try {
      const cfg = await this._applyDifficulty(difficulty);
      this._send('position fen ' + fen);
      const bestPromise = this._wait(/^bestmove/);
      this._send(cfg.go);
      const line = await bestPromise;
      const match = line.match(/^bestmove\s+(\S+)/);
      const move = match ? match[1] : null;
      return move && move !== '(none)' ? move : null;
    } finally {
      this.busy = false;
    }
  }
}

module.exports = { StockfishEngine };
