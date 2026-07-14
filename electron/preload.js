const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chessAPI', {
  getStore: (key) => ipcRenderer.invoke('store:get', key),
  setStore: (key, value) => ipcRenderer.invoke('store:set', key, value),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  getBotMove: (fen, difficulty) => ipcRenderer.invoke('bot:getMove', { fen, difficulty }),
  botNewGame: () => ipcRenderer.invoke('bot:newGame')
});
