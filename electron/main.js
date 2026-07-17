const { app, Tray, Menu, BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');
const Store = require('electron-store');
const { StockfishEngine } = require('./stockfish-engine');
const { LichessClient } = require('./lichess');

const bot = new StockfishEngine();

const store = new Store({
  defaults: {
    windowPosition: null,
    snapAnchor: null,
    scale: 1.0,
    alwaysOnTop: false,
    difficulty: 'medium',
    stats: { wins: 0, losses: 0, draws: 0 }
  }
});

let tray = null;
let win = null;
let autoHide = true;
let suppressMovedClear = false;
// User preference (persisted): keep the window visible even when it loses
// focus. Independent of — and overrides — the temporary autoHide=false
// windows used during OAuth login / a live Lichess game. The BrowserWindow's
// `alwaysOnTop` z-order flag is separately always on; this only controls
// whether losing focus hides the window.
let pinned = !!store.get('alwaysOnTop');

const lichess = new LichessClient(store, () => win);

const WINDOW_WIDTH = 360;
const WINDOW_HEIGHT = 460;

// 3x3 snap grid: anchor code -> [horizontal, vertical]
const ANCHORS = {
  tl: ['left', 'top'], t: ['center', 'top'], tr: ['right', 'top'],
  l: ['left', 'middle'], c: ['center', 'middle'], r: ['right', 'middle'],
  bl: ['left', 'bottom'], b: ['center', 'bottom'], br: ['right', 'bottom']
};

function getScale() {
  const s = store.get('scale');
  return typeof s === 'number' && s > 0 ? s : 1.0;
}

function getWindowSize() {
  const scale = getScale();
  return {
    width: Math.round(WINDOW_WIDTH * scale),
    height: Math.round(WINDOW_HEIGHT * scale)
  };
}

// Work area of the display nearest the window (falls back to the tray, then primary).
function nearestWorkArea() {
  let point;
  if (win) {
    const b = win.getBounds();
    point = { x: b.x, y: b.y };
  } else if (tray) {
    const t = tray.getBounds();
    point = { x: t.x, y: t.y };
  } else {
    return screen.getPrimaryDisplay().workArea;
  }
  return screen.getDisplayNearestPoint(point).workArea;
}

function clampToWorkArea(x, y, width, height, wa) {
  return {
    x: Math.max(wa.x, Math.min(x, wa.x + wa.width - width)),
    y: Math.max(wa.y, Math.min(y, wa.y + wa.height - height))
  };
}

// Compute the top-left for one of the 9 snap anchors, using the current (scaled) size.
function computeSnapPosition(anchor) {
  const a = ANCHORS[anchor];
  if (!a) return null;
  const { width, height } = getWindowSize();
  const wa = nearestWorkArea();
  const m = 8;

  let x;
  if (a[0] === 'left') x = wa.x + m;
  else if (a[0] === 'center') x = Math.round(wa.x + (wa.width - width) / 2);
  else x = wa.x + wa.width - width - m;

  let y;
  if (a[1] === 'top') y = wa.y + m;
  else if (a[1] === 'middle') y = Math.round(wa.y + (wa.height - height) / 2);
  else y = wa.y + wa.height - height - m;

  return clampToWorkArea(x, y, width, height, wa);
}

function getWindowPosition() {
  const { width, height } = getWindowSize();

  const anchor = store.get('snapAnchor');
  if (anchor) {
    const snapped = computeSnapPosition(anchor);
    if (snapped) return snapped;
  }

  const saved = store.get('windowPosition');
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    return saved;
  }

  // Default: centered on the tray icon, sitting just above the taskbar.
  const trayBounds = tray.getBounds();
  const wa = screen.getDisplayNearestPoint({ x: trayBounds.x, y: trayBounds.y }).workArea;
  const x = Math.round(trayBounds.x + trayBounds.width / 2 - width / 2);
  const y = Math.round(wa.y + wa.height - height - 8);
  return clampToWorkArea(x, y, width, height, wa);
}

// Programmatic move that won't be mistaken for a user drag (which un-snaps).
function moveWindow(x, y, width, height) {
  suppressMovedClear = true;
  if (typeof width === 'number' && typeof height === 'number') {
    win.setBounds({ x, y, width, height });
  } else {
    win.setPosition(x, y);
  }
  setTimeout(() => { suppressMovedClear = false; }, 120);
}

function createWindow() {
  const { width, height } = getWindowSize();
  const { x, y } = getWindowPosition();

  win = new BrowserWindow({
    width,
    height,
    x,
    y,
    show: false,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#1a1a1a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));

  // Apply the saved zoom once content has loaded (scales the whole UI crisply).
  win.webContents.on('did-finish-load', () => {
    const scale = getScale();
    if (scale !== 1) win.webContents.setZoomFactor(scale);
  });

  win.on('blur', () => {
    if (pinned) return;
    if (autoHide && !win.webContents.isDevToolsFocused()) {
      win.hide();
    }
  });

  win.on('moved', () => {
    const b = win.getBounds();
    store.set('windowPosition', { x: b.x, y: b.y });
    if (!suppressMovedClear) store.set('snapAnchor', null); // manual drag un-snaps
  });
}

function toggleWindow() {
  if (!win) return;
  if (win.isVisible()) {
    win.hide();
  } else {
    const { width, height } = getWindowSize();
    const { x, y } = getWindowPosition();
    moveWindow(x, y, width, height);
    win.show();
    win.focus();
  }
}

function createTray() {
  const iconPath = path.join(__dirname, '..', 'src', 'assets', 'sprites', 'tray-icon.png');
  tray = new Tray(iconPath);
  tray.setToolTip('Taskbar Chess');
  tray.on('click', toggleWindow);

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Open Taskbar Chess', click: toggleWindow },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]);
  tray.on('right-click', () => tray.popUpContextMenu(contextMenu));
}

app.whenReady().then(() => {
  createTray();
  createWindow();
  // Warm up the engine so the first bot move isn't delayed by WASM load.
  bot.init().catch((err) => console.error('Stockfish init failed:', err));
  // Resume listening for Lichess games if already logged in.
  lichess.resume();
});

app.on('window-all-closed', (e) => {
  // Keep the app alive in the tray even with no window open.
  e.preventDefault();
});

// --- Store / window IPC ---
ipcMain.handle('store:get', (_event, key) => store.get(key));
ipcMain.handle('store:set', (_event, key, value) => store.set(key, value));
ipcMain.handle('window:hide', () => win && win.hide());

ipcMain.handle('window:setScale', (_event, scale) => {
  if (typeof scale !== 'number' || scale <= 0) return getScale();
  store.set('scale', scale);
  if (!win) return scale;
  win.webContents.setZoomFactor(scale);
  const { width, height } = getWindowSize();
  const anchor = store.get('snapAnchor');
  const base = anchor ? computeSnapPosition(anchor) : win.getBounds();
  const wa = nearestWorkArea();
  const { x, y } = clampToWorkArea(base.x, base.y, width, height, wa);
  moveWindow(x, y, width, height);
  return scale;
});

ipcMain.handle('window:snap', (_event, anchor) => {
  const p = computeSnapPosition(anchor);
  if (!p) return null;
  store.set('snapAnchor', anchor);
  store.set('windowPosition', p);
  const { width, height } = getWindowSize();
  moveWindow(p.x, p.y, width, height);
  return anchor;
});

ipcMain.handle('window:setAutoHide', (_event, value) => {
  autoHide = !!value;
  return autoHide;
});

ipcMain.handle('window:setPinned', (_event, value) => {
  pinned = !!value;
  store.set('alwaysOnTop', pinned);
  return pinned;
});

// --- Bot IPC ---
ipcMain.handle('bot:getMove', (_event, { fen, difficulty }) => bot.getBestMove(fen, difficulty));
ipcMain.handle('bot:newGame', () => bot.newGame());

// --- Lichess IPC ---
ipcMain.handle('lichess:status', () => lichess.status());
ipcMain.handle('lichess:login', async () => {
  // Keep the window alive while the user authorizes in their browser, then
  // bring it back to the foreground when the token round-trip completes.
  const prev = autoHide;
  autoHide = false;
  try {
    const result = await lichess.login();
    if (win) {
      win.show();
      win.focus();
    }
    return result;
  } finally {
    autoHide = prev;
  }
});
ipcMain.handle('lichess:logout', () => lichess.logout());
ipcMain.handle('lichess:seek', (_event, params) => lichess.seek(params));
ipcMain.handle('lichess:cancelSeek', () => lichess.cancelSeek());
ipcMain.handle('lichess:move', (_event, { gameId, uci }) => lichess.move(gameId, uci));
ipcMain.handle('lichess:resign', (_event, gameId) => lichess.resign(gameId));
