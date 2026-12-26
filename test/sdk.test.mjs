// A game with the SDK, and the page of this site around it or inside it: the real code of both, against the SQL of this site in a database on this computer. Only the browser is made up.   node --test test/sdk.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { build } from 'esbuild';
import { CODE, createBackend, github, pretend, PROJECT } from '../tools/local-backend.mjs';
import { root, sdkJs } from '../tools/site.mjs';

const HOME = 'https://games.bilalguvenc.com', GAME = 'https://lastpost.bilalguvenc.com', EVIL = 'https://evil.example';
const file = (owner, title, url) => ({ owner, title, tagline: 'Hold the wall.', description: 'The town is lost. Post 7 is not. Hold it for ten nights.', url, cover: 'docs/cover.jpg', players: { min: 1, max: 4 } });
const B = await createBackend({ internet: db => github(db, 'abilalguvenc/LastPost', { 'games.json': file('ann', 'Last Post', GAME + '/'), 'docs/cover.jpg': true }, { pages: [GAME + '/'] }) }), { rpc, db } = B;
const server = createServer(async (req, res) => { if (!await B.handle(req, res)) { res.writeHead(404); res.end(); } }); await new Promise(ok => server.listen(0, '127.0.0.1', ok)); const api = 'http://127.0.0.1:' + server.address().port;
after(async () => { server.close(); server.closeAllConnections(); await B.close(); });
const config = { site: { url: HOME, name: 'games.bilalguvenc.com' }, supabase: { url: api, key: 'local' }, donate: [] };
const SITE = (await build({ stdin: { contents: "export * from './core.js'; export { play } from './play.js'; export { inside } from './overlay.js';", resolveDir: path.join(root, 'site') }, bundle: true, format: 'iife', globalName: 'site', target: 'es2022', write: false, define: { __CONFIG__: JSON.stringify(config) } })).outputFiles[0].text;

const join = async name => { const mail = name + '@example.test', u = await B.signUp(mail, 'password'); await rpc(u.id, 'me_update', { p_name: name, p_username: name }); return { id: u.id, session: async () => (await fetch(api + '/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: mail, password: 'password' }) })).json() }; };
const ann = await join('ann'), bob = await join('bob'), eve = await join('eve'); await db.query("update app.games set owner = $1 where slug = 'last-post'", [ann.id]);
// the same page a second time on the site, put there by somebody else
await db.query("insert into app.games (slug, owner, developer, title, url, status) values ('copy', $1, 'eve', 'Copy', $2, 'published')", [eve.id, GAME + '/']);
await db.query("insert into app.games (slug, owner, developer, title, url, status) values ('far', $1, 'ann', 'Far', 'https://far.example/', 'published')", [ann.id]);

// ---------- a browser, as far as it matters here: windows that share nothing. A message arrives only at the address it is meant for, and says which window and address it is from
const wait = ms => new Promise(ok => setTimeout(ok, ms)), until = async (f, why) => { for (let i = 0; i < 300; i++) { if (f()) return; await wait(10); } assert.fail('never: ' + why); };
const views = new Map(), view = (from, to) => { const k = from.nr + ' ' + to.nr; if (!views.has(k)) views.set(k, { postMessage: (data, target) => { const copy = structuredClone(data); if (target !== '*' && target !== to.box.location.origin) return; from.said.push(copy); setTimeout(() => to.hear({ data: copy, origin: from.box.location.origin, source: view(to, from) }), 0); } }); return views.get(k); };
let nr = 0; const element = () => { const kids = new Map(), el = { children: [], dataset: {}, style: {}, hidden: false, innerHTML: '', offsetHeight: 40, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, getAttribute: () => null, addEventListener(n, f) { ((el.ears ||= {})[n] ||= []).push(f); }, press(what) { const b = { dataset: { do: what }, closest: () => b }; for (const f of el.ears.click) f({ target: b, preventDefault() {} }); }, append(...l) { el.children.push(...l); for (const c of l) el.onput?.(c); }, remove() {}, focus() {}, blur() {}, contains: () => true, closest: () => null, querySelector: q => { if (!kids.has(q)) kids.set(q, element()); return kids.get(q); }, querySelectorAll: () => [], get childElementCount() { return el.children.length; } }; return el; };
const windowAt = (url, { parent = null, more = {}, session = null } = {}) => {
  const ears = [], store = m => ({ getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } }), later = f => (...a) => { const t = f(...a); t.unref(); return t; };
  const w = { nr: ++nr, said: [], closed: 0, hear: e => { for (const [n, f] of [...ears]) if (n === 'message') f(e); } }, doc = element();
  Object.assign(doc, { body: element(), documentElement: element(), hidden: false, activeElement: null, fullscreenEnabled: true, currentScript: { src: HOME + '/sdk/v1.js' }, createElement: () => element() });
  const box = w.box = { console: { ...console, warn() {}, error() {} }, URL, URLSearchParams, AbortSignal, TextEncoder, TextDecoder, crypto, atob, btoa, Headers, Response, structuredClone, queueMicrotask, setTimeout: later(setTimeout), clearTimeout, setInterval: later(setInterval), clearInterval, performance,
    // nothing here leaves this computer
    fetch: (u, o) => String(u).startsWith(api) ? fetch(u, o) : Promise.reject(new TypeError('offline')),
    document: doc, location: Object.assign(new URL(url), { replace() {} }), history: { replaceState() {} }, navigator: { clipboard: {} }, localStorage: store(new Map(session ? [['games-auth', JSON.stringify(session)]] : [])), sessionStorage: store(new Map()), innerWidth: 1280, scrollY: 0, ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} },
    addEventListener: (n, f) => { ears.push([n, f]); }, removeEventListener: (n, f) => { const i = ears.findIndex(e => e[0] === n && e[1] === f); if (i >= 0) ears.splice(i, 1); }, open() {}, focus() {}, close: () => { w.closed++; }, ...more };
  vm.createContext(box); box.window = box.globalThis = box; box.parent = parent ? view(w, parent) : box; w.run = code => vm.runInContext(code, box); w.toasts = () => doc.querySelector('#toasts').children.map(c => c.innerHTML).join('\n'); return w;
};
const APP = { desktopGames: { version: 1, list: async () => [], on() {} } }, plain = v => JSON.parse(JSON.stringify(v ?? null));

// the page /play/ with the game in its frame. app = it runs in the Windows app
const portal = async ({ who = null, app = false, slug = 'last-post', name = 'last-post', at = GAME, init = true } = {}) => {
  const page = windowAt(HOME + '/play/?g=' + slug, { more: app ? APP : {}, session: who && await who.session() }), game = windowAt(at + '/', { parent: page }); page.box.document.querySelector('#frame').onput = f => { f.contentWindow = view(page, game); }; const make = page.box.document.createElement; page.box.document.createElement = t => { const el = make(t); if (t === 'iframe') el.contentWindow = view(page, game); return el; };
  page.run(SITE); await page.box.site.start(); await page.box.site.play(); game.run(sdkJs(config)); const hub = init ? await game.box.GamesSDK.init({ game: name, version: '1' }) : null; return { page, game, hub, raw: m => game.box.parent.postMessage(m, HOME) };
};
// the game on its own address, with the hidden page /overlay/ in it
const alone = async ({ who = null, at = GAME, name = 'last-post', init = true, more = {} } = {}) => {
  const game = windowAt(at + '/'), page = windowAt(HOME + '/overlay/?g=' + name, { parent: game, session: who && await who.session(), more }), make = game.box.document.createElement; game.box.document.createElement = t => { const el = make(t); if (t === 'iframe') el.contentWindow = view(game, page); return el; };
  game.run(sdkJs(config)); const hub = init ? await game.box.GamesSDK.init({ game: name, version: '1' }) : null; page.run(SITE); await page.box.site.start(); await page.box.site.inside(); return { page, game, hub, raw: m => view(game, page).postMessage(m, HOME) };
};
// a call past the SDK, as a game could try it
const force = async ({ game, raw }, fn, args) => { const id = 'x' + nr++, got = []; game.box.addEventListener('message', e => { if (e.data.id === id) got.push(e.data); }); raw({ games: 'call', id, fn, args }); await until(() => got.length, 'an answer to ' + fn); return got[0]; };
// somebody in the app with an open lobby. left = how many of it were there each time the window closed
const hosting = async () => { const s = await portal({ app: true }), room = await s.hub.host({ signalOnly: true }), there = async () => (await db.query('select 1 from app.lobbies where code = $1', [room.code])).rows.length; assert.equal(await there(), 1); s.left = []; s.page.box.close = async () => { s.left.push(await there()); }; return s; };
const signsIn = async (page, who) => page.box.site.auth.setSession(await who.session());

test('quit: the Windows app closes the window of the game, a browser closes nothing', async () => {
  const app = await portal({ app: true }); assert.equal(app.hub.canQuit, true); assert.equal(app.page.closed, 0); app.hub.quit(); await until(() => app.page.closed === 1, 'the window closes');
  // the app ends with its last window, so nobody finds a lobby that is over: it is closed before the window. A server without an answer keeps nobody
  const host = await hosting(); host.hub.quit(); await until(() => host.left.length, 'the window of a host closes'); assert.deepEqual(host.left, [0]);
  // pressed twice while the server takes its time: one goodbye, not a window that closes under it. If the player keeps playing after a question of the game, Quit works again
  const twice = await hosting(), real = twice.page.box.fetch; twice.page.box.fetch = async (u, o) => { await wait(200); return real(u, o); }; twice.hub.quit(); await wait(50); twice.hub.quit(); await until(() => twice.left.length, 'the window closes'); await wait(300); assert.deepEqual(twice.left, [0]); twice.hub.quit(); await until(() => twice.left.length === 2, 'and later once more');
  const slow = await portal({ app: true }); await slow.hub.host({ signalOnly: true }); slow.page.box.fetch = () => new Promise(() => {}); slow.hub.quit(); await wait(300); assert.equal(slow.page.closed, 0); await until(() => slow.page.closed === 1, 'it closes without the server');
  for (const [s, what] of [[await portal(), 'a page in a browser'], [await alone(), 'the own page of the game'], [await alone({ more: APP }), 'and there never, whatever runs it']]) { assert.equal(s.hub.canQuit, false, what); s.hub.quit(); s.raw({ games: 'quit' }); await wait(60); assert.deepEqual([s.page.closed, s.game.closed], [0, 0], what); }

  // only the game itself, from its own address: not another page that came into its frame, not another window
  const moved = await portal({ app: true }), other = windowAt(GAME + '/', { parent: moved.page }); other.box.parent.postMessage({ games: 'quit' }, HOME); moved.game.box.location = new URL(EVIL + '/'); moved.raw({ games: 'quit' }); await wait(60); assert.equal(moved.page.closed, 0);
});

test('quit is in the overlay of the app too, for games that have none', async () => {
  const overlay = s => s.page.box.document.body.children[0]; for (const app of [true, false]) { const s = await portal({ app }); s.raw({ games: 'overlay' }); await until(() => overlay(s).innerHTML, 'the overlay'); assert.equal(overlay(s).innerHTML.includes('data-do="quit"'), app); }
  const s = await hosting(); s.raw({ games: 'overlay' }); await until(() => overlay(s).innerHTML, 'the overlay'); overlay(s).press('quit'); await until(() => s.left.length, 'the window closes'); assert.deepEqual(s.left, [0], 'an open lobby is closed first here too');
});

test('an old page and an old game', async () => {
  // a page from before: it says nothing about quit and owner
  const page = windowAt(HOME + '/play/?g=last-post'), game = windowAt(GAME + '/', { parent: page }); page.box.addEventListener('message', e => { if (e.data.games === 'hello') view(page, game).postMessage({ games: 'welcome', player: { id: ann.id, name: 'Ann', username: 'ann', signedIn: true }, lobby: null, online: true }, GAME); });
  game.run(sdkJs(config)); const hub = await game.box.GamesSDK.init({ game: 'last-post' }); assert.deepEqual([hub.inPortal, hub.canQuit, hub.easyqa, hub.player.name], [true, false, null, 'Ann']); hub.quit(); await wait(30); assert.deepEqual(game.said.map(m => m.games), ['hello']);
  // a game from before: it hears what it always heard
  const s = await portal({ who: ann, app: true, init: false }), got = []; s.game.box.addEventListener('message', e => got.push(e.data)); s.raw({ games: 'hello', game: 'last-post', version: '1' }); await until(() => got.length, 'welcome'); assert.deepEqual([got[0].games, got[0].player.id, got[0].player.name, got[0].lobby, got[0].online], ['welcome', ann.id, 'ann', null, true]);
});

test('only the owner of exactly this game hears that it is theirs', async () => {
  for (const open of [portal, alone]) for (const [who, name, yes] of [[ann, 'the owner', true], [bob, 'another player', false], [null, 'a guest', false]]) {
    const s = await open({ who }); if (who) await until(() => s.hub.player.signedIn, name); else await until(() => s.hub.hasOverlay, name); assert.deepEqual([s.hub.player.owner, !!s.hub.easyqa], [yes, yes], name);
    if (!yes) for (const fn of ['easyqa_numbers', 'easyqa_allow', 'easyqa_get', 'easyqa_device', 'easyqa_accounts', 'my_games', 'toString']) assert.equal((await force(s, fn, { p_slug: 'last-post', p_code: 'WDJB-MJHT' })).error.status, 403, name + ' ' + fn);
  }
  // the page of Ann, put on the site a second time by Eve. The page says that it is last-post, so Eve is not its owner
  const copy = await portal({ who: eve, slug: 'copy' }); assert.deepEqual([copy.hub.player.name, copy.hub.player.owner, copy.hub.easyqa], ['eve', false, null]); assert.equal((await force(copy, 'easyqa_numbers', {})).error.status, 403); const annThere = await portal({ who: ann, slug: 'copy' }); assert.equal(annThere.hub.player.owner, false);
  // on the domain of somebody else a browser keeps the account away. If one does not, there is still nothing for the owner: other people may have pages there
  const s = await alone({ who: ann, name: 'far', at: 'https://far.example' }); await until(() => s.hub.player.signedIn, 'the account'); assert.deepEqual([s.hub.player.owner, s.hub.easyqa], [false, null]); assert.equal((await force(s, 'easyqa_numbers', {})).error.status, 403);
});

test('a website with the overlay of a game in it hears nothing', async () => {
  const s = await alone({ who: ann, at: EVIL, init: false }), got = []; s.game.box.addEventListener('message', e => got.push(e.data)); for (const m of [{ games: 'hello', game: 'last-post' }, { games: 'call', id: 1, fn: 'easyqa_numbers' }, { games: 'call', id: 2, fn: 'easyqa_allow', args: { p_code: 'WDJB-MJHT' } }, { games: 'quit' }]) s.raw(m); await wait(150); assert.deepEqual(got, []); assert.deepEqual(s.page.said, []);
});

test('somebody signs in while the game runs, and the owner is asked for again', async () => {
  const s = await portal(), heard = []; s.hub.on('player', p => heard.push(p.name + (p.owner ? ', owner' : ''))); assert.equal(s.hub.player.name, 'Guest');
  await signsIn(s.page, ann); await until(() => s.hub.player.owner, 'Ann is the owner'); assert.deepEqual(heard, ['ann', 'ann, owner']); assert.ok(s.hub.easyqa);
  await signsIn(s.page, bob); await until(() => s.hub.player.name === 'bob', 'Bob'); await wait(80); assert.deepEqual([s.hub.player.owner, s.hub.easyqa], [false, null], 'without a sign-out in between'); assert.equal((await force(s, 'easyqa_numbers', {})).error.status, 403);
  // no answer to the question whose game it is: it is asked again, here a little sooner
  const { fetch: real, setTimeout: clock } = s.page.box; let lost = 0; s.page.box.fetch = (u, o) => String(u).endsWith('/game_get') && lost++ < 2 ? Promise.reject(new TypeError('offline')) : real(u, o); s.page.box.setTimeout = (f, ms, ...a) => clock(f, ms === 5000 ? 20 : ms, ...a);
  await signsIn(s.page, ann); await until(() => s.hub.player.owner, 'Ann again'); assert.equal(lost, 3); await s.page.box.site.auth.signOut({ scope: 'local' }); await until(() => s.hub.player.name === 'Guest', 'a guest'); await wait(80); assert.deepEqual([s.hub.player.owner, s.hub.easyqa], [false, null]);
});

test('the numbers and the sign-in of EasyQA, in the game of the owner', async () => {
  const s = await portal({ who: ann }), qa = s.hub.easyqa; assert.deepEqual(plain(await qa.numbers()), { linked: false }); assert.deepEqual(plain(await qa.allow('WDJB-MJHT')), { ok: false, why: 'unlinked' });
  await pretend(db, { name: 'Last Post' }); const state = new URL((await rpc(ann.id, 'easyqa_start')).url).searchParams.get('state'); await rpc(ann.id, 'easyqa_finish', { p_code: CODE, p_state: state });
  const n = plain(await qa.numbers()); assert.deepEqual(Object.keys(n).sort(), ['linked', 'name', 'project', 'state', 'stats', 'stats_at']); assert.deepEqual([n.linked, n.state, n.project, n.name, n.stats.reports], [true, 'ok', PROJECT, 'Last Post', 3]);
  assert.equal(s.page.toasts(), ''); assert.deepEqual(plain(await qa.allow('WDJB-MJHT')), { ok: true }); assert.match(s.page.toasts(), /Last Post<\/b> signed you in to EasyQA/, 'the site says it, not the game');
  // the game asks for another game: the page puts in its own
  const other = await force(s, 'easyqa_numbers', { p_slug: 'copy' }); assert.equal(other.value.project, PROJECT); const all = JSON.stringify(s.page.said); assert.ok(!all.includes('studio.example') && !all.includes('eqa_pat_'), 'no email address, no token');

  // whatever goes wrong: no error, only a no, so the game shows the code
  const told = (status, code = 'x') => db.query("update extensions.answers set status = $1, body = $2 where uri like '%/device-sessions'", [status, JSON.stringify({ code })]), allow = async () => plain(await qa.allow('WDJB-MJHT')); await told(404, 'not_found'); assert.deepEqual(await allow(), { ok: false, why: 'refused' }, 'EasyQA is older than this'); await told(403, 'missing_scope'); assert.deepEqual(await allow(), { ok: false, why: 'old' }); assert.equal((await rpc(ann.id, 'easyqa_get', { p_slug: 'last-post' })).old, true);
  for (const bad of ['', undefined, null, {}, 'nonsense']) assert.deepEqual(plain(await qa.allow(bad)), { ok: false, why: 'silent' }); await db.query('alter function public.easyqa_device(text, text) rename to easyqa_later'); assert.deepEqual(await allow(), { ok: false, why: 'silent' }, 'the database is older than this');
});
