// What the site finds in window.desktopGames when it runs in the app. A game sits in a frame and gets nothing of this.
const { contextBridge, ipcRenderer } = require('electron');
const home = process.argv.find(a => a.startsWith('--games-home='))?.slice(13), ears = new Set(); ipcRenderer.on('games', (_, l) => { for (const f of ears) f(l); });
const call = name => async (...a) => { try { return await ipcRenderer.invoke(name, ...a); } catch (e) { throw new Error(e.message.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')); } };
// Only in the small window, where the bar of the site is the title bar. A game has a window with a normal one
const bar = process.argv.includes('--games-bar') ? { press: name => ipcRenderer.send('bar', String(name)), on: fn => { ipcRenderer.on('bar', (_, s) => fn(s)); ipcRenderer.send('bar', 'look'); } } : null;
if (process.isMainFrame && location.origin === home) {
  contextBridge.exposeInMainWorld('desktopGames', { version: 2, bar, list: call('list'), install: call('install'), remove: call('remove'), shortcut: call('shortcut'), on: fn => { ears.add(fn); } });
  // the look of the app has to be there with the first paint, long before the code of the page runs
  const dress = () => { const h = document.documentElement; if (!h) return false; h.classList.add('desk'); if (bar) h.classList.add('topbar'); return true; };
  if (!dress()) { const o = new MutationObserver(() => { if (dress()) o.disconnect(); }); o.observe(document, { childList: true }); }
}
