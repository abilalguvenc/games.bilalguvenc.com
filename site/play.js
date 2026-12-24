// The page around a running game. The game sits in its own frame, on its own address, and cannot reach this page or the account.
// What it may do is on the list below: it asks with a message, this page calls the server for it, always in the name of this one game.
import { count, html, icon } from './html.js';
import * as V from './views.js';
import { $, act, api, connected, CONFIG, lastWord, me, onMe, oops, params, playing, put, toast } from './core.js';
import { gone } from './pages.js';

const MAY = new Set(['lobby_open', 'lobby_list', 'lobby_join', 'lobby_update', 'lobby_send', 'lobby_poll', 'lobby_leave', 'achievement_unlock']), NAMED = new Set(['lobby_open', 'lobby_list', 'achievement_unlock']);

export async function play() {
  const slug = params.get('g') || ''; let code = params.get('lobby'), g;
  try { g = connected ? await api('game_get', { p_slug: slug }) : (await fetch('/catalog.json').then(r => r.json())).find(x => x.slug === slug); } catch (e) { document.body.classList.remove('playing'); return e.status === 404 ? gone(e.message) : oops(e); } if (!g) { document.body.classList.remove('playing'); return gone('There is no game here.'); }
  const url = new URL(g.url), origin = url.origin; if (!/^https?:$/.test(url.protocol) || origin === location.origin) { document.body.classList.remove('playing'); return gone('This game has no address of its own.'); }
  document.title = g.title + ' · ' + CONFIG.site.name; const open = new Map(); let room = null;   // open = ticket -> code of the lobbies this game runs
  put($('main'), html`<div class="playtop"><a href="/game/${g.slug}/" class="quiet" aria-label="Back to the page of the game">${icon('back')}</a><b>${g.title}</b><span id="room"></span><span class="gap"></span><span id="hint"></span>${g.max_players > 1 ? html`<button type="button" class="button" data-do="invite">${icon('people')}<span>Invite</span></button>` : ''}<button type="button" class="button" data-do="full">${icon('full')}<span>Full screen</span></button></div><div id="frame"></div><aside id="drawer" hidden></aside>`);
  const f = document.createElement('iframe'); f.title = g.title; f.allow = 'autoplay; fullscreen; gamepad; clipboard-write; screen-wake-lock' + (g.mic ? '; microphone' : ''); f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-pointer-lock allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-orientation-lock');
  const player = () => me ? { name: me.name, username: me.username, signedIn: true } : { name: 'Guest', username: null, signedIn: false }, tell = m => f.contentWindow?.postMessage(m, origin);
  const hint = () => put($('#hint'), me || !connected ? '' : html`<a href="/signin/?next=/account/" target="_blank">Sign in to keep playtime and achievements</a>`), showRoom = () => put($('#room'), room ? html`Lobby <b>${room.code}</b> ${V.seats(room.players, room.max_players)}` : '');
  const calls = { async call(fn, args) {
    if (!MAY.has(fn)) throw Object.assign(new Error('A game may not call ' + fn + '.'), { status: 403 }); const a = {}; for (const [k, v] of Object.entries(args || {})) if (/^p_[a-z]+$/.test(k)) a[k] = v; if (NAMED.has(fn)) a.p_game = g.slug;
    const r = await api(fn, a);
    if (fn === 'lobby_open') { open.set(r.ticket, r.lobby.code); room = r.lobby; showRoom(); } else if (fn === 'lobby_update' && open.has(a.p_ticket)) { room = r; showRoom(); } else if (fn === 'lobby_join') { open.set(r.ticket, null); room = r.lobby; showRoom(); } else if (fn === 'lobby_leave') { const c = open.get(a.p_ticket); open.delete(a.p_ticket); if (c && room?.code === c) { room = null; showRoom(); } }
    else if (fn === 'achievement_unlock' && r.new) toast(html`<span class="won">${icon('medal')}<span><b>${r.name}</b><br>${r.about}</span></span>`, { ms: 7000 }); return r;
  } };
  addEventListener('message', async e => {
    if (e.source !== f.contentWindow || e.origin !== origin || !e.data || typeof e.data !== 'object') return; const d = e.data;
    if (d.games === 'hello') { tell({ games: 'welcome', player: player(), lobby: code, online: connected }); if (code) { code = null; history.replaceState(null, '', V.playLink(g.slug)); } }
    else if (d.games === 'invite') invite();
    else if (d.games === 'call') try { tell({ games: 'answer', id: d.id, value: await calls.call(d.fn, d.args) }); } catch (x) { tell({ games: 'answer', id: d.id, error: { message: x.message, status: x.status || 0 } }); }
  });
  const drawer = $('#drawer'), shut = () => { drawer.hidden = true; f.focus(); };
  async function invite() {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}); drawer.hidden = false; const link = room && location.origin + '/join/?c=' + room.code;
    put(drawer, html`<header><h2>Invite</h2><button type="button" class="quiet" data-do="shut" aria-label="Close">${icon('close')}</button></header>${room ? html`<p>Send this link to anybody. It works as long as the lobby is open.</p><div class="copy"><input readonly value="${link}" aria-label="Link to the lobby"><button type="button" class="button go" data-do="copy">Copy</button></div><div id="invite-friends"></div>` : html`<p>There is no lobby yet. Open one in the game, then you can invite people from here.</p>`}`); $('.quiet', drawer).focus();
    if (room && me) { const l = (await api('friends_list')).friends; put($('#invite-friends'), html`<h3>Friends</h3>${l.length ? html`<ul class="people">${l.map(p => html`<li class="person">${V.face(p)}<div><b>${p.name}</b><small>${V.doing(p)}</small></div><button type="button" class="button" data-do="ask" data-user="${p.username}">Invite</button></li>`)}</ul>` : html`<p class="dim">You have no friends here yet. <a href="/friends/" target="_blank">Add some</a></p>`}`); } else if (room) put($('#invite-friends'), html`<p class="dim">Sign in to invite friends with one click.</p>`);
  }
  act(document.body, { invite, shut, copy: async b => { await navigator.clipboard.writeText($('input', b.parentElement).value); b.textContent = 'Copied'; }, ask: async b => { await api('invite_send', { p_username: b.dataset.user, p_code: room.code }); b.textContent = 'Invited'; b.disabled = true; }, full: async () => { await document.documentElement.requestFullscreen(); f.focus(); } });
  addEventListener('pagehide', () => { for (const t of open.keys()) lastWord('lobby_leave', { p_ticket: t }); });
  onMe(() => { hint(); tell({ games: 'player', player: player() }); if (me) playing(g.slug); }); hint(); if (me) playing(g.slug); f.onload = () => { if (drawer.hidden) f.focus(); }; f.src = g.url; $('#frame').append(f);
}
