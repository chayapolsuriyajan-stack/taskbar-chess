# Taskbar Chess

A pixel-art chess game that lives in your Windows system tray, in the style of Steam
taskbar toy games. Click the tray icon to pop open a mini board, play a few moves
against a Stockfish bot, and it tucks away again when you click elsewhere.

![Board](src/assets/sprites/app-icon.png)

## Features

- **Lives in the system tray** — frameless, always-on-top mini window that toggles from
  the tray icon and auto-hides on blur. Remembers its position between launches.
- **Pixel-art board** in a chess.com-style green palette, rendered on canvas so the
  sprites stay crisp at small sizes.
- **Real engine, graded strength** — bundled [Stockfish](https://stockfishchess.org/) 18
  (lite WASM) running in the main process, with three difficulty tiers:
  - **Easy (~800)** — Skill Level 0 + shallow search (approximate; Stockfish can't
    natively play below ~1320 Elo)
  - **Medium (1600)** — exact `UCI_Elo`
  - **Hard (2200)** — exact `UCI_Elo`
- Click-to-move with legal-move highlighting, undo, new game, and a persisted
  win/loss/draw record — all powered by [chess.js](https://github.com/jhlywa/chess.js)
  for rules and move validation.

## Setup

Requires [Node.js](https://nodejs.org/) (18+ recommended).

```bash
git clone https://github.com/chayapolsuriyajan-stack/taskbar-chess.git
cd taskbar-chess
npm install      # regenerates node_modules (NOT committed — see below)
npm start        # launches the app into the system tray
```

> **Note:** `node_modules/` is intentionally not in the repo — it contains large
> binaries (Electron, the Stockfish WASM engine) that exceed GitHub's file-size limit.
> `npm install` restores the exact pinned versions from `package-lock.json`, so you
> always get the same build.

## Playing

1. Click the pixel-pawn **tray icon** (bottom-right of the taskbar, possibly under the
   `˄` overflow arrow) to open the board.
2. You play **White**: click a piece, then click a highlighted square to move. The bot
   replies as Black.
3. Pick a strength with the **difficulty dropdown**, and use **New Game** / **Undo** as
   needed. The window auto-hides when it loses focus — click the tray icon to bring it
   back.

## Building a distributable

```bash
npm run dist     # packages a Windows installer via electron-builder into build/
```

## Project layout

```
electron/
  main.js              # app entry: tray + frameless window, IPC handlers
  preload.js           # contextBridge IPC surface
  stockfish-engine.js  # drives bundled Stockfish (UCI) in the main process
src/
  index.html · style.css · app.js
  game/
    board.js           # canvas board + pixel-art piece rendering
    chess-engine.js    # chess.js wrapper (rules / move state)
    input.js           # click-to-move selection
    piece-glyphs.js    # 16x16 pixel-art piece silhouettes
  assets/sprites/      # app + tray icons
scripts/
  make-icons.js        # generates the icon PNGs
```

## License

MIT
