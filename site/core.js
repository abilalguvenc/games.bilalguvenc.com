// The connection to the server, the person who is signed in, and what every page can say: short messages and questions.
import { AuthClient } from '@supabase/auth-js';
import { html, icon } from './html.js';
import { face, playLink } from './views.js';

export const CONFIG = __CONFIG__;   // config.json, put in by the build
export const connected = !!CONFIG.supabase.url;
export const desk = globalThis.desktopGames || null;   // only in the Windows app, see desk.js
export const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
export const put = (el, h) => { if (el) el.innerHTML = String(h); };
export const params = new URLSearchParams(location.search);

export class ApiError extends Error { constructor(m, status) { super(m); this.status = status; } }
export const auth = connected ? new AuthClient({ url: CONFIG.supabase.url + '/auth/v1', headers: { apikey: CONFIG.supabase.key }, storageKey: 'games-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: !['/easyqa/', '/desktop/'].includes(location.pathname) /* the code there is for EasyQA, or for the Windows app */, flowType: 'pkce' }) : null;
const bearer = async () => { const s = auth && (await auth.getSession()).data.session; return s ? { authorization: 'Bearer ' + s.access_token } : {}; };
export async function api(fn, args = {}) {
  if (!connected) throw new ApiError('The server of this site is not connected yet.', 0);
  let r; try { r = await fetch(CONFIG.supabase.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: CONFIG.supabase.key, 'content-type': 'application/json', ...await bearer() }, body: JSON.stringify(args) }); } catch { throw new ApiError('The server does not answer. Check your internet connection.', 0); }
  const body = await r.json().catch(() => null); if (!r.ok) throw new ApiError(body?.message || 'The server said ' + r.status + '.', r.status); return body;
}
// for a page that is just closing: no time to wait for anything
export const lastWord = (fn, args) => { if (connected) fetch(CONFIG.supabase.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: CONFIG.supabase.key, 'content-type': 'application/json' }, body: JSON.stringify(args), keepalive: true }).catch(() => {}); };

// ---------- short messages
const shelf = () => $('#toasts');
export function toast(h, { tone = '', ms = 6000, buttons = [] } = {}) {
  const el = document.createElement('div'); el.className = 'toast ' + tone; put(el, html`<div class="text">${h}</div>`); const row = document.createElement('div'); row.className = 'row', el.append(row);
  const go = () => el.remove(); for (const [t, fn, cls = ''] of buttons) { const b = document.createElement('button'); b.type = 'button'; b.className = 'button ' + cls; b.textContent = t; b.onclick = () => { go(); fn?.(); }; row.append(b); }
  shelf().append(el); if (ms) setTimeout(go, ms); return go;
}
export const oops = e => { console.error(e); toast(e.message || 'Something went wrong.', { tone: 'bad' }); };
// a question in a window. Gives the form back, or null
export const question = (title, body, yes, tone = 'go') => new Promise(ok => {
  const d = document.createElement('dialog'); put(d, html`<form method="dialog"><h2>${title}</h2>${body}<div class="row"><button class="button ${tone}" value="yes">${yes}</button><button class="button" value="no" formnovalidate>Cancel</button></div></form>`); document.body.append(d);
  d.onclose = () => { const f = d.returnValue === 'yes' ? Object.fromEntries(new FormData($('form', d))) : null; d.remove(); ok(f); }; d.showModal();
});
// buttons with data-do="name". A button cannot be pressed twice while it works
export const act = (root, does) => root.addEventListener('click', async e => { const b = e.target.closest('[data-do]'); if (!b || !root.contains(b) || !does[b.dataset.do]) return; e.preventDefault(); if (b.dataset.busy) return; b.dataset.busy = '1'; try { await does[b.dataset.do](b, e); } catch (x) { x.status === 401 && !me ? signIn() : oops(x); } finally { delete b.dataset.busy; } });
export const onForm = (form, fn) => form.addEventListener('submit', async e => { e.preventDefault(); const b = e.submitter || $('button', form); if (form.dataset.busy) return; form.dataset.busy = '1'; b && (b.disabled = true); const err = $('.error', form); put(err, ''); try { await fn(Object.fromEntries(new FormData(form)), b); } catch (x) { console.error(x); if (err) { put(err, html`${x.message}`); err.scrollIntoView({ block: 'nearest' }); } else oops(x); } finally { delete form.dataset.busy; b && (b.disabled = false); } });

// ---------- who is here
// myId = the number of the account. It stays when the username changes
export let me = null, myId = null; let game = null; const ears = [];
export const onMe = fn => { ears.push(fn); };
export const playing = slug => { game = slug; void beat(); };
export const signIn = () => { if ($('#overlay')) window.open('/signin/?next=/account/', '_blank'); else location.href = '/signin/?next=' + encodeURIComponent(location.pathname + location.search); };   // a running game is not left for it
let go = (slug, code) => { location.href = playLink(slug, code); }; export const onJoin = fn => { go = fn; };   // what happens when somebody accepts an invitation
export const report = async b => { if (!me) return signIn(); const f = await question('Report this', html`<label>What is wrong with it?<textarea name="why" rows="3" maxlength="500" required></textarea></label>`, 'Send', 'go'); if (!f) return; await api('report', { p_kind: b.dataset.kind, p_target: b.dataset.target, p_reason: f.why }); toast('Thank you. Somebody will look at it.'); };

function drawAccount() {
  const el = $('#account'); if (!el) return;
  const go = (href, i, t) => html`<a href="${href}">${icon(i)}${t}</a>`;
  put(el, me ? html`<button type="button" class="me" aria-expanded="false" aria-controls="menu" aria-label="${me.name}, your menu">${face(me)}<span>${me.name}</span>${icon('more')}</button><div id="menu" hidden><div class="head">${face(me)}<div><b>${me.name}</b><small>${me.username}</small></div></div>${go('/u/?n=' + me.username, 'person', 'Your profile')}${go('/account/', 'gear', 'Account')}${go('/publish/', 'pad', 'Your games')}${me.admin ? go('/admin/', 'shield', 'Admin') : ''}<button type="button" data-out>${icon('door')}Sign out</button></div>` : html`<a class="button" href="/signin/?next=${encodeURIComponent(location.pathname + location.search)}">Sign in</a>`);
}
// the menu under the own name, and the bar that turns solid as soon as something lies under it
function bar() {
  const top = $('header.site'), el = $('#account'); if (!top || !el) return; const stuck = () => top.classList.toggle('stuck', scrollY > 8); addEventListener('scroll', stuck, { passive: true }); stuck();
  const menu = () => $('#menu'), open = on => { const m = menu(); if (!m || m.hidden === !on) return; m.hidden = !on; $('.me', el).setAttribute('aria-expanded', String(on)); }, items = () => $$('#menu a, #menu button');
  el.addEventListener('click', async e => { if (e.target.closest('.me')) open(menu().hidden); else if (e.target.closest('[data-out]')) { await auth.signOut(); location.href = '/'; } });
  document.addEventListener('pointerdown', e => { if (!el.contains(e.target)) open(false); }); document.addEventListener('keydown', e => { if (e.key === 'Escape' && menu() && !menu().hidden) { open(false); $('.me', el).focus(); } }); el.addEventListener('focusout', e => { if (e.relatedTarget && !el.contains(e.relatedTarget)) open(false); });
  el.addEventListener('keydown', e => { const m = menu(); if (!m) return; const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step) return; e.preventDefault(); open(true); const l = items(), i = l.indexOf(document.activeElement); l[i < 0 ? (step > 0 ? 0 : l.length - 1) : (i + step + l.length) % l.length].focus(); });
}
const shown = new Set(JSON.parse(sessionStorage.getItem('invites') || '[]'));
function news(box) {
  const b = $('#requests'); if (b) { b.textContent = box.requests || ''; b.hidden = !box.requests; b.title = box.requests + ' friend requests'; }
  for (const i of box.invites) { const k = i.id + i.at; if (shown.has(k)) continue; shown.add(k); sessionStorage.setItem('invites', JSON.stringify([...shown].slice(-50)));
    toast(html`<b>${i.from.name}</b> invites you to <b>${i.lobby.game.title}</b>`, { ms: 60000, buttons: [['Join', () => go(i.lobby.game.slug, i.lobby.code), 'go'], ['Not now', () => api('invite_clear', { p_id: i.id }).catch(() => {})]] }); }
}
async function beat() { if (!me || document.hidden) return; try { news(await api('beat', game ? { p_game: game } : {})); } catch (e) { console.warn(e.message); } }
async function chooseName() {
  const d = document.createElement('dialog'); put(d, html`<form><h2>What should others call you?</h2><label>Name<input name="name" maxlength="24" required autocomplete="nickname"></label><label>Username<input name="user" pattern="[a-zA-Z0-9_]{3,20}" maxlength="20" required autocomplete="username" autocapitalize="off" spellcheck="false"><small>Friends find you with it. 3 to 20 letters, digits or _.</small></label><p class="error" role="alert"></p><div class="row"><button class="button go">Save</button></div></form>`); document.body.append(d); d.oncancel = e => e.preventDefault(); d.showModal();
  const f = $('form', d); let own = false; f.user.oninput = () => { own = true; }; f.elements.name.oninput = () => { if (!own) f.user.value = f.elements.name.value.toLowerCase().normalize('NFD').replace(/ı/g, 'i').replace(/[^a-z0-9_]/g, '').slice(0, 20); };
  onForm(f, async v => { me = await api('me_update', { p_name: v.name, p_username: v.user }); d.close(); d.remove(); drawAccount(); for (const g of ears) g(me); });
}
export async function loadMe() {
  const s = auth && (await auth.getSession()).data.session, was = me && myId; me = null; myId = s ? s.user.id : null;
  if (s) try { me = await api('me'); news(me.inbox); } catch (e) { if (e.status === 403) { oops(e); await auth.signOut({ scope: 'local' }); } else oops(e); }
  drawAccount(); if (me && !me.named && !$('dialog') && !document.body.classList.contains('inside')) void chooseName(); if (was !== (me && myId)) for (const f of ears) f(me); return me;   /* also when one account takes the place of another */
}
export const setMe = m => { me = m; drawAccount(); };
export async function start() {
  // somebody with an account does not see "Sign in" for a moment on every page
  let known = false; try { known = !!localStorage.getItem('games-auth'); } catch { /* a guest then */ }
  bar(); if (!auth || !known) drawAccount(); if (!auth) return; await loadMe(); setInterval(beat, 30000); document.addEventListener('visibilitychange', () => { if (!document.hidden) void beat(); });
  // signed in or out in another tab
  let id = (await auth.getSession()).data.session?.user.id; auth.onAuthStateChange((_, s) => { if (s?.user.id !== id) { id = s?.user.id; setTimeout(loadMe, 0); } });
}
