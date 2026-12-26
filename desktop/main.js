// The Windows app: a small window with the live site in it, and one window of its own for every game.
// Whatever changes on the site is in the app at once, because the app has no pages of its own, only the strip at the top.
import { BrowserWindow, Menu, WebContentsView, app, dialog, ipcMain, nativeImage, nativeTheme, protocol, session, shell } from 'electron';
import updater from 'electron-updater';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Store } from './store.js';

const here = import.meta.dirname, LINK = 'bilalguvenc-games', ID = 'com.bilalguvenc.games', BAR = 40, DARK = '#100c15';
// Only while developing: another site and another folder
const HOME = (!app.isPackaged && process.env.GAMES_SITE || 'https://games.bilalguvenc.com').replace(/\/+$/, '');
if (!app.isPackaged && process.env.GAMES_DATA) app.setPath('userData', path.resolve(process.env.GAMES_DATA));
app.setAppUserModelId(ID); nativeTheme.themeSource = 'dark'; Menu.setApplicationMenu(null);
if (!app.requestSingleInstanceLock()) app.exit(0);

const dir = app.getPath('userData'), file = f => path.join(dir, f), json = (f, or) => { try { return JSON.parse(readFileSync(file(f), 'utf8')); } catch { return or; } }, mine = url => { try { return new URL(url).origin === HOME; } catch { return false; } };
const windows = new Map(), starting = new Set(); let win = null, site = null, store = null, ses = null, ready = null;   // windows = the running games, ready = the version of the app that waits for a restart
const net = (url, o = {}) => ses.fetch(url, { ...o, bypassCustomProtocolHandlers: true });

// ---------- the internet, with the disk behind it
// A game comes from the disk if it is there, under its real address, so its saves, lobbies and achievements work as in a browser.
// The site always comes from the internet. Its last copy is only for the time without internet.
const copies = () => file('copies'), nameOf = k => path.join(copies(), createHash('sha1').update(k).digest('hex'));
const copy = async (k, r) => { const body = Buffer.from(await r.arrayBuffer()), f = nameOf(k), type = Buffer.from((r.headers.get('content-type') || '') + '\n'); mkdirSync(copies(), { recursive: true }); writeFileSync(f + '.new', Buffer.concat([type, body])); renameSync(f + '.new', f); };
const paste = k => { const f = nameOf(k); if (!existsSync(f)) return null; const b = readFileSync(f), n = b.indexOf(10); return new Response(b.subarray(n + 1), { headers: { 'content-type': b.toString('utf8', 0, n), 'access-control-allow-origin': '*' } }); };
const ASKS = /\/rest\/v1\/rpc\/(games_list|game_get)$/;
async function answer(request) {
  const had = store.answer(request); if (had) return had;
  const u = new URL(request.url), ask = request.method === 'POST' && ASKS.test(u.pathname), own = request.method === 'GET' && u.origin === HOME; let k = null;
  if (ask) { const body = await request.clone().text(); k = u.origin + u.pathname + ' ' + body; } else if (own) k = u.origin + u.pathname;
  try {
    const r = await ses.fetch(request, { bypassCustomProtocolHandlers: true, ...(own ? { cache: 'no-cache' } : {}) });
    if (k && r.ok) copy(k, r.clone()).catch(e => console.warn('copy', e.message)); else if (!k && r.status === 200 && store.owner(request.url)) store.caught(request, r.clone()).catch(e => console.warn('caught', e.message));
    return r;
  } catch (e) { console.warn(u.host, e.message); return k && paste(k) || Response.error(); }
}

// What the site knows about a game. Without internet: what was known the last time
let server = null;
async function info(slug) {
  let g; server ||= await net(HOME + '/desktop.json', { cache: 'no-cache', signal: AbortSignal.timeout(10000) }).then(r => r.ok ? r.json() : null);
  if (server?.api) { const r = await net(server.api + '/rest/v1/rpc/game_get', { method: 'POST', headers: { apikey: server.key, 'content-type': 'application/json' }, body: JSON.stringify({ p_slug: slug }), signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error('The site does not know this game.'); g = await r.json(); }
  else g = (await net(HOME + '/catalog.json', { cache: 'no-cache', signal: AbortSignal.timeout(10000) }).then(r => r.json())).find(x => x.slug === slug);
  if (!g) throw new Error('The site does not know this game.'); const u = new URL(g.url); if (u.origin === HOME || !(u.protocol === 'https:' || (HOME.startsWith('http:') && u.hostname === 'localhost'))) throw new Error('This game has no address of its own.');
  return { slug, title: String(g.title), url: u.href, icon: g.icon ? new URL(g.icon, HOME).href : null };
}

// ---------- the small window
const strip = () => { if (win && !win.isDestroyed()) win.webContents.send('strip', { back: site.webContents.navigationHistory.canGoBack(), forward: site.webContents.navigationHistory.canGoForward(), games: store.list().filter(g => g.progress !== null), ready }); };
function news(list) { strip(); const p = list.filter(g => g.progress !== null); if (win && !win.isDestroyed()) { win.setProgressBar(p.length ? p.reduce((n, g) => n + g.progress, 0) / p.length : -1); site.webContents.send('games', list); } for (const w of windows.values()) w.webContents.send('games', list); }
const outside = url => { if (!app.isPackaged && process.env.GAMES_QUIET) return console.log('outside ' + url); try { if (['https:', 'http:', 'mailto:'].includes(new URL(url).protocol)) void shell.openExternal(url); } catch { /* not an address */ } };
// Everything that wants to leave a page comes by here. Gives true if the page may go there itself
function route(url, from = null) {
  let u; try { u = new URL(url); } catch { return false; }
  if (u.origin === HOME) { if (u.pathname.startsWith('/play/')) { const slug = u.searchParams.get('g') || ''; if (slug === from) return true; void launch(slug, u.searchParams.get('lobby')); return false; } if (!from) return true; open(u.pathname + u.search + u.hash); return false; }
  // Google and others refuse to sign anybody in inside an app. So that happens in the browser, and /desktop/ on the site sends the answer back here
  if (u.pathname.endsWith('/auth/v1/authorize') && mine(u.searchParams.get('redirect_to'))) u.searchParams.set('redirect_to', HOME + '/desktop/');
  outside(u.href); return false;
}
const guard = (contents, from = null) => { contents.on('will-navigate', e => { if (!route(e.url, from)) e.preventDefault(); }); contents.setWindowOpenHandler(({ url }) => { if (route(url, from)) void contents.loadURL(url).catch(() => {}); return { action: 'deny' }; }); };
const web = { preload: path.join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, additionalArguments: ['--games-home=' + HOME] };

function open(at = null) {
  if (win) { if (at) void site.webContents.loadURL(HOME + at).catch(() => {}); if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  const was = json('window.json', {}); win = new BrowserWindow({ width: 1000, height: 660, ...was, minWidth: 640, minHeight: 440, title: app.name, icon: path.join(here, 'build/icon.png'), backgroundColor: DARK, show: false, titleBarStyle: 'hidden', titleBarOverlay: { color: DARK, symbolColor: '#e9e2ee', height: BAR }, webPreferences: { preload: path.join(here, 'strip.cjs'), sandbox: true } });
  site = new WebContentsView({ webPreferences: web }); site.setBackgroundColor('#17121d'); win.contentView.addChildView(site); const fit = () => { const [w, h] = win.getContentSize(); site.setBounds({ x: 0, y: BAR, width: w, height: Math.max(0, h - BAR) }); }; fit(); win.on('resize', fit);
  win.once('ready-to-show', () => { fit(); win.show(); }); void win.loadFile(path.join(here, 'strip.html')); win.webContents.on('will-navigate', e => e.preventDefault()); guard(site.webContents); const c = site.webContents;
  for (const e of ['did-navigate', 'did-navigate-in-page']) c.on(e, strip); win.webContents.on('did-finish-load', strip); c.on('page-title-updated', (_, t) => { if (!win.isDestroyed()) win.setTitle(t); });
  c.on('did-fail-load', (_, code, why, url, main) => { if (main && code !== -3 && mine(url)) void c.loadFile(path.join(here, 'offline.html'), { query: { to: url } }); });
  win.on('close', () => { if (!win.isMaximized() && !win.isMinimized()) { try { const [width, height] = win.getSize(), [x, y] = win.getPosition(); writeFileSync(file('window.json'), JSON.stringify({ width, height, x, y })); } catch { /* then it opens in the middle */ } } }); win.on('closed', () => { site.webContents?.close(); win = site = null; });
  keys(win.webContents, win); keys(c, win); void c.loadURL(HOME + (at || '/')).catch(() => {});
}
// F11 = full screen, F5 = again, Alt and the arrows = back and forward
const keys = (contents, w, game = false) => contents.on('before-input-event', (e, i) => { if (i.type !== 'keyDown') return; const h = site?.webContents.navigationHistory; if (i.key === 'F11') { if (!i.isAutoRepeat) w.setFullScreen(!w.isFullScreen()); } else if (game) return; else if (i.key === 'F5') site.webContents.reload(); else if (i.alt && i.key === 'ArrowLeft') h.goBack(); else if (i.alt && i.key === 'ArrowRight') h.goForward(); else return; e.preventDefault(); });

// ---------- a game: an app of its own for Windows, with its own picture and place in the taskbar
const command = slug => app.isPackaged ? { target: process.execPath, args: '--play=' + slug } : { target: process.execPath, args: '"' + here + '" --play=' + slug };
// Windows wants .ico files. One can be just a frame around a PNG
async function picture(slug) {
  const g = store.games.get(slug); if (!g?.icon) return null; const to = path.join(dir, 'icons', slug + '-' + createHash('sha1').update(g.icon).digest('hex').slice(0, 8) + '.ico'); if (existsSync(to)) return to;
  try {
    const r = await net(g.icon, { signal: AbortSignal.timeout(8000) }); if (!r.ok) return null; let i = nativeImage.createFromBuffer(Buffer.from(await r.arrayBuffer())); if (i.isEmpty()) return null; i = i.resize({ width: 256, height: 256, quality: 'best' }); const png = i.toPNG(), head = Buffer.alloc(22); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
    mkdirSync(path.dirname(to), { recursive: true }); writeFileSync(to, Buffer.concat([head, png])); return to;
  } catch { return null; }
}
async function launch(slug, code = null) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug) || starting.has(slug)) return; if (code && !/^[A-Za-z0-9]{4,12}$/.test(code)) code = null; const url = HOME + '/play/?g=' + slug + (code ? '&lobby=' + code : ''), old = windows.get(slug);
  if (old) { if (code) void old.loadURL(url).catch(() => {}); if (old.isMinimized()) old.restore(); old.focus(); return; }
  starting.add(slug);
  try {
    // two players need the same version, so the newest one comes first. Without internet the game starts as it is
    try { await store.update(slug); } catch (e) { console.warn(slug, e.message); }
    const icon = await picture(slug), title = store.games.get(slug)?.title || slug, { target, args } = command(slug);
    const w = new BrowserWindow({ width: 1280, height: 760, minWidth: 480, minHeight: 320, title, backgroundColor: '#000000', icon: icon || path.join(here, 'build/icon.png'), webPreferences: { ...web, backgroundThrottling: false } }); windows.set(slug, w); store.start(slug);
    w.setAppDetails({ appId: ID + '.' + slug, appIconPath: icon || process.execPath, appIconIndex: 0, relaunchCommand: '"' + target + '" ' + args, relaunchDisplayName: title });
    w.on('page-title-updated', e => e.preventDefault()); guard(w.webContents, slug); keys(w.webContents, w, true);
    // a game can ask before it is closed. A browser shows a question then, an app has to do it itself
    w.webContents.on('will-prevent-unload', e => { if (dialog.showMessageBoxSync(w, { type: 'question', message: 'Close ' + title + '?', detail: 'What is not saved is lost.', buttons: ['Close', 'Keep playing'], defaultId: 1, cancelId: 1, noLink: true }) === 0) e.preventDefault(); });
    w.webContents.on('did-fail-load', (_, n, why, u, main) => { if (main && n !== -3) void w.loadFile(path.join(here, 'offline.html'), { query: { to: url } }); });
    w.on('closed', () => { windows.delete(slug); store.stop(slug); }); void w.loadURL(url).catch(() => {});
  } finally { starting.delete(slug); }
}

// ---------- what the site may ask the app, see preload.cjs. Only pages of the site itself, never a game
const ask = (name, fn) => ipcMain.handle(name, (e, ...a) => { if (!e.senderFrame || e.senderFrame.parent || !mine(e.senderFrame.url)) throw new Error('Not allowed.'); return fn(...a); });
ask('list', () => store.list()); ask('install', async slug => { await store.update(String(slug)); }); ask('remove', slug => store.remove(String(slug)));
ask('shortcut', async slug => { slug = String(slug); const g = store.games.get(slug); if (!g) throw new Error('Install the game first.'); const { target, args } = command(slug), icon = await picture(slug), name = g.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '') || slug; if (!shell.writeShortcutLink(path.join(app.getPath('desktop'), name + '.lnk'), 'create', { target, args, description: g.title, icon: icon || process.execPath, iconIndex: 0, appUserModelId: ID + '.' + slug })) throw new Error('Windows did not make the shortcut.'); });
const button = (name, fn) => ipcMain.on('strip-' + name, e => { if (win && e.sender === win.webContents) fn(); });
button('back', () => site.webContents.navigationHistory.goBack()); button('forward', () => site.webContents.navigationHistory.goForward()); button('reload', () => site.webContents.reload()); button('restart', () => { if (ready) updater.autoUpdater.quitAndInstall(true, true); });

// ---------- a microphone only after a question, once for each game
const mayFile = 'microphone.json';
async function may(contents, what, details) {
  if (['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'keyboardLock', 'screen-wake-lock'].includes(what)) return true; if (what !== 'media' || (details.mediaTypes || []).some(t => t !== 'audio') || !details.mediaTypes?.length) return false;
  const origin = new URL(details.securityOrigin || details.requestingUrl).origin, all = json(mayFile, {}); if (origin in all) return all[origin]; const w = BrowserWindow.fromWebContents(contents); if (!w) return false;
  const { response } = await dialog.showMessageBox(w, { type: 'question', message: w.getTitle() + ' wants to use your microphone', buttons: ['Allow', 'Do not allow'], defaultId: 1, cancelId: 1, noLink: true }); const yes = response === 0; writeFileSync(file(mayFile), JSON.stringify({ ...json(mayFile, {}), [origin]: yes })); return yes;
}

// ---------- started with a game, or with an answer from the browser
function told(argv) {
  const link = argv.find(a => a.startsWith(LINK + '://')), play = argv.find(a => a.startsWith('--play='))?.slice(7);
  if (link) { let u; try { u = new URL(link); } catch { return false; } const code = u.searchParams.get('code'), bad = u.searchParams.get('error_description'); if (u.hostname === 'signin' && (code || bad)) { open('/signin/?' + new URLSearchParams(code ? { code } : { error_description: bad.slice(0, 300) })); return true; } if (u.hostname === 'play') { void launch(u.searchParams.get('g') || '', u.searchParams.get('lobby')); return true; } }
  if (play) { void launch(play); return true; } return false;
}
app.on('second-instance', (_, argv) => { if (!told(argv)) open(); });
app.on('window-all-closed', () => { if (!starting.size) app.quit(); });

// Electron waits for this file to end before it is ready, so no await out here
function begin() {
  ses = session.defaultSession; store = new Store({ dir: file('games'), fetch: net, info }); store.on('change', news);
  ses.protocol.handle('https', answer); if (HOME.startsWith('http:')) ses.protocol.handle('http', answer);
  ses.setPermissionRequestHandler((c, what, done, details) => { may(c, what, details).then(done, () => done(false)); }); ses.setPermissionCheckHandler((_, what, origin) => what === 'media' ? json(mayFile, {})[String(origin).replace(/\/$/, '')] === true : ['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'keyboardLock', 'screen-wake-lock'].includes(what));
  if (app.isPackaged) app.setAsDefaultProtocolClient(LINK);
  if (!told(process.argv)) open(); else if (!windows.size && !win) setTimeout(() => { if (starting.size) open(); }, 1500);   // a longer download is shown in the small window

  // The pages a game needs without internet, then all games, then the app itself. Again every half hour
  const look = async () => {
    for (const p of ['/', '/play/', '/library/']) try { const r = await net(HOME + p, { cache: 'no-cache' }); if (!r.ok) continue; const t = await r.clone().text(); await copy(HOME + p, r); if (p === '/') for (const [, a] of t.matchAll(/(?:src|href)="(\/[^"/][^"]*\.(?:js|css|woff2|svg|ico)(?:\?[^"]*)?)"/g)) { const f = await net(HOME + a, { cache: 'no-cache' }); if (f.ok) await copy(HOME + new URL(a, HOME).pathname, f); } } catch { break; }
    try { const f = await net(HOME + '/sdk/v1.js', { cache: 'no-cache' }); if (f.ok) await copy(HOME + '/sdk/v1.js', f); } catch { /* next time */ }
    for (const slug of [...store.games.keys()]) try { await store.update(slug); } catch (e) { console.warn(slug, e.message); }
    if (app.isPackaged && !ready) updater.autoUpdater.checkForUpdates().catch(e => console.warn('app', e.message));
  };
  updater.autoUpdater.on('update-downloaded', i => { ready = i.version; strip(); }); updater.autoUpdater.on('error', e => console.warn('app', e.message));
  setTimeout(look, 3000); setInterval(look, 30 * 60000);
}
void app.whenReady().then(begin);
