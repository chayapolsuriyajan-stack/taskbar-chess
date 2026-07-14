const { app, Tray, Menu, BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');
const Store = require('electron-store');
const { StockfishEngine } = require('./stockfish-engine');

const bot = new StockfishEngine();

const store = new Store({
  defaults: {
    windowPosition: null,
    difficulty: 'medium',
    stats: { wins: 0, losses: 0, draws: 0 }
  }
});

let tray = null;
let win = null;

const WINDOW_WIDTH = 360;
const WINDOW_HEIGHT = 460;

function getWindowPosition() {
  const saved = store.get('windowPosition');
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    return saved;
  }

  const trayBounds = tray.getBounds();
  const display = screen.getDisplayNearestPoint({ x: trayBounds.x, y: trayBounds.y });
  const workArea = display.workArea;

  let x = Math.round(trayBounds.x + trayBounds.width / 2 - WINDOW_WIDTH / 2);
  let y = Math.round(workArea.y + workArea.height - WINDOW_HEIGHT - 8);

  // Clamp to the visible work area of the display the tray icon is on.
  x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - WINDOW_WIDTH));
  y = Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - WINDOW_HEIGHT));

  return { x, y };
}

function createWindow() {
  const { x, y } = getWindowPosition();

  win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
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

  win.on('blur', () => {
    if (!win.webContents.isDevToolsFocused()) {
      win.hide();
    }
  });

  win.on('moved', () => {
    const bounds = win.getBounds();
    store.set('windowPosition', { x: bounds.x, y: bounds.y });
  });
}

function toggleWindow() {
  if (!win) return;
  if (win.isVisible()) {
    win.hide();
  } else {
    const { x, y } = getWindowPosition();
    win.setPosition(x, y);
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
});

app.on('window-all-closed', (e) => {
  // Keep the app alive in the tray even with no window open.
  e.preventDefault();
});

ipcMain.handle('store:get', (_event, key) => store.get(key));
ipcMain.handle('store:set', (_event, key, value) => store.set(key, value));
ipcMain.handle('window:hide', () => win && win.hide());
ipcMain.handle('bot:getMove', (_event, { fen, difficulty }) => bot.getBestMove(fen, difficulty));
ipcMain.handle('bot:newGame', () => bot.newGame());
