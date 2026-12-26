const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('strip', { press: name => { if (['back', 'forward', 'reload', 'restart'].includes(name)) ipcRenderer.send('strip-' + name); }, on: fn => ipcRenderer.on('strip', (_, s) => fn(s)) });
