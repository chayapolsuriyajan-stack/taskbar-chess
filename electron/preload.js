const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chessAPI', {
  // Store
  getStore: (key) => ipcRenderer.invoke('store:get', key),
  setStore: (key, value) => ipcRenderer.invoke('store:set', key, value),

  // Window
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  setScale: (scale) => ipcRenderer.invoke('window:setScale', scale),
  snapWindow: (anchor) => ipcRenderer.invoke('window:snap', anchor),
  setAutoHide: (value) => ipcRenderer.invoke('window:setAutoHide', value),
  setPinned: (value) => ipcRenderer.invoke('window:setPinned', value),

  // Bot (local Stockfish)
  getBotMove: (fen, difficulty) => ipcRenderer.invoke('bot:getMove', { fen, difficulty }),
  botNewGame: () => ipcRenderer.invoke('bot:newGame'),

  // Lichess (online play via Board API)
  lichessStatus: () => ipcRenderer.invoke('lichess:status'),
  lichessLogin: () => ipcRenderer.invoke('lichess:login'),
  lichessLogout: () => ipcRenderer.invoke('lichess:logout'),
  lichessSeek: (params) => ipcRenderer.invoke('lichess:seek', params),
  lichessCancelSeek: () => ipcRenderer.invoke('lichess:cancelSeek'),
  lichessMove: (gameId, uci) => ipcRenderer.invoke('lichess:move', { gameId, uci }),
  lichessResign: (gameId) => ipcRenderer.invoke('lichess:resign', gameId),

  // Lichess pushed events (main -> renderer). Returns an unsubscribe fn.
  onLichessEvent: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('lichess:event', listener);
    return () => ipcRenderer.removeListener('lichess:event', listener);
  },
  onLichessGameState: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('lichess:gameState', listener);
    return () => ipcRenderer.removeListener('lichess:gameState', listener);
  }
});
