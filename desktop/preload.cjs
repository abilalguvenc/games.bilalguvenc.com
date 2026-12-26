// What the site finds in window.desktopGames when it runs in the app. A game sits in a frame and gets nothing of this.
const { contextBridge, ipcRenderer } = require('electron');
const home = process.argv.find(a => a.startsWith('--games-home='))?.slice(13), ears = new Set(); ipcRenderer.on('games', (_, l) => { for (const f of ears) f(l); });
const call = name => async (...a) => { try { return await ipcRenderer.invoke(name, ...a); } catch (e) { throw new Error(e.message.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')); } };
if (process.isMainFrame && location.origin === home) contextBridge.exposeInMainWorld('desktopGames', { version: 1, list: call('list'), install: call('install'), remove: call('remove'), shortcut: call('shortcut'), on: fn => { ears.add(fn); } });
