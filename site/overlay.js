// A running game and this site. Used by the page around a game (/play/) and by the hidden frame which the SDK puts into a game on its own address (/overlay/).
// What a game may do is on the list below: it asks with a message, this page calls the server for it, always in the name of this one game.
// Shift and Tab open the overlay over the game: the own lobby, open lobbies, friends and achievements.
import { hours, html, icon } from './html.js';
import * as V from './views.js';
import { $, act, api, connected, CONFIG, lastWord, me, myId, onForm, onJoin, onMe, params, playing, put, toast } from './core.js';

const MAY = new Set(['lobby_open', 'lobby_list', 'lobby_join', 'lobby_update', 'lobby_send', 'lobby_poll', 'lobby_leave', 'lobby_take', 'achievement_unlock']), NAMED = new Set(['lobby_open', 'lobby_list', 'achievement_unlock']);
const SEE = [['public', 'Everybody'], ['friends', 'Friends only'], ['private', 'Only with the link']], family = host => host.split('.').slice(-2).join('.');

// win = gives the window of the game, frame = its frame when it sits in this page, inside = this page sits in the game, changed = the lobby is another one, sound = the game says it can be muted
export function serve({ g, win, origin, code = null, frame = null, inside = false, changed = () => {}, sound = () => {}, named = () => {} }) {
  const open = new Set(), asked = new Set(), last = {}, el = document.createElement('div'); let live = !inside, room = null, ticket = null, on = false, timer = 0, all = false;   // open = tickets of this game, ticket = the one that runs our own lobby
  // a browser keeps the account away from a frame on somebody else's site
  const near = !inside || family(new URL(origin).hostname) === family(location.hostname);
  el.id = 'overlay'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Friends and lobbies'); document.body.append(el);
  const player = () => me ? { id: myId, name: me.name, username: me.username, signedIn: true } : { id: null, name: 'Guest', username: null, signedIn: false }, tell = m => win()?.postMessage(m, origin);
  // Which lobby the player is in. The host's own calls bring the news. A guest talks straight to the host and asks the server nothing any more, so this page asks for them
  let guest = null, pin = null, watch = 0, turn = 0, seen = 0; const gone = new Set();   // guest = the ticket we came in with, pin = the lobby the game says we are in, gone = tickets that are over
  const setRoom = (r, t) => { room = r; ticket = t; changed(r, !!t); if (on) drawRoom(); follow(5000); };
  const look = async (next = 5000) => {
    const c = pin || room?.code; if (!c || ticket) return; let r = null; const same = () => !ticket && c === (pin || room?.code);
    try { r = await api('lobby_find', { p_code: c }); } catch (e) { if (!same()) return; if (e.status !== 404) return follow(5000); pin = null; } if (!same() && r) return; if (r && r.game.slug !== g.slug) { pin = null; r = null; } setRoom(r, null); follow(next);
  };
  const follow = ms => { clearTimeout(watch); if ((pin || room) && !ticket && (!inside || on)) watch = setTimeout(() => { if (document.hidden) follow(5000); else void look(); }, ms); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) follow(0); });
  const none = () => { pin = guest = null; if (room) setRoom(null, null); };

  async function call(fn, args) {
    if (!MAY.has(fn)) throw Object.assign(new Error('A game may not call ' + fn + '.'), { status: 403 }); const a = {}; for (const [k, v] of Object.entries(args || {})) if (/^p_[a-z]+$/.test(k)) a[k] = v; if (NAMED.has(fn)) a.p_game = g.slug;
    const t = a.p_ticket, my = ++turn; if (fn === 'lobby_leave') { gone.add(t); if (t === ticket) none(); else if (t === guest) { guest = null; if (!pin) none(); } }
    let r; try { r = await api(fn, a); } catch (e) { if (e.status === 410 && t) { open.delete(t); gone.add(t); if (t === ticket || (t === guest && !pin)) none(); } throw e; }
    if (fn === 'lobby_open' || fn === 'lobby_take') { open.add(r.ticket); asked.clear(); pin = guest = null; seen = my; setRoom(r.lobby, r.ticket); } else if (fn === 'lobby_join') { open.add(r.ticket); pin = null; guest = r.ticket; setRoom(r.lobby, null); }
    else if (fn === 'lobby_update') { if (!gone.has(t)) { open.add(t); if (my > seen) { seen = my; setRoom(r, t); } } }   // answers can overtake each other, the last question counts
    else if (fn === 'lobby_leave') open.delete(t);
    else if (fn === 'achievement_unlock' && r.new) toast(html`<span class="won">${icon('medal')}<span><b>${r.name}</b><br>${r.about}</span></span>`, { ms: 7000 }); return r;
  }

  // ---------- what the overlay shows
  const set = (id, h) => { const s = String(h); if (last[id] === s) return; last[id] = s; put($('#' + id, el), h); };   // only what is new, so nobody loses the button they are on
  const joinB = (slug, c, text = 'Join') => slug === g.slug ? html`<button type="button" class="button go" data-do="join" data-code="${c}">${text}</button>` : html`<a class="button go" target="_blank" href="${V.playLink(slug, c)}">${text}</a>`;
  const drawRoom = () => { if (g.max_players > 1) set('o-room', !room ? html`<p class="dim">No lobby is open. Open one in the game, then you can invite people from here.</p>` : html`<p class="row"><b class="code">${room.code}</b>${V.seats(room.players, room.max_players)}${ticket ? '' : html`<span class="dim">hosted by ${room.host.name}</span>`}</p>
    ${ticket ? html`<div class="seg" role="group" aria-label="Who can join">${SEE.map(([v, t]) => html`<button type="button" data-do="see" data-see="${v}" aria-pressed="${String(room.visibility === v)}">${t}</button>`)}</div>` : ''}
    <div class="copy"><input readonly value="${location.origin + '/join/?c=' + room.code}" aria-label="Link to the lobby"><button type="button" class="button" data-do="copy">Copy</button></div>`); };
  const drawLobbies = async () => {
    if (g.max_players < 2) return; const l = (await api('lobby_list', all ? {} : { p_game: g.slug })).filter(x => !x.mine && x.code !== room?.code);
    set('o-lobbies', l.length ? html`<ul class="slots">${l.map(x => html`<li><div><b>${all ? x.game.title : x.host.name}</b><small>${[all && x.host.name, x.friend && 'your friend', x.detail || (x.state === 'playing' ? 'Playing' : 'Waiting')].filter(t => t).join(', ')}</small></div>${V.seats(x.players, x.max_players)}${x.players >= x.max_players ? html`<span class="button off">Full</span>` : joinB(x.game.slug, x.code)}</li>`)}</ul>` : html`<p class="dim">Nobody else is waiting right now.</p>`);
  };
  const drawFriends = async () => {
    set('o-me', me ? html`${V.face(me)}<b>${me.name}</b>` : '');
    if (!me) { set('o-friends', near ? html`<p class="dim">Sign in to see your friends, to invite them, and to keep your playtime and achievements.</p><a class="button go" href="/signin/?next=/account/" target="_blank">Sign in</a>` : html`<p class="dim">Your account does not reach this page. Open the game on ${CONFIG.site.name} to play with it.</p><a class="button go" href="${V.playLink(g.slug)}" target="_blank">Open it there</a>`); return; }
    if (!$('#o-people', el)) { set('o-friends', html`<div id="o-people"></div><form class="line" id="o-add"><label>Add a friend by username<input name="user" required maxlength="21" autocapitalize="off" spellcheck="false" autocomplete="off"></label><button class="button">Send</button><p class="error" role="alert"></p></form>`); delete last['o-people']; onForm($('#o-add', el), async f => { const r = await api('friend_request', { p_username: f.user }); toast(r.state === 'friends' ? 'You are friends now.' : 'Request sent.'); $('#o-add', el).reset(); await drawFriends(); }); }
    const f = await api('friends_list'), b = (d, p, t, cls = '') => html`<button type="button" class="button ${cls}" data-do="${d}" data-user="${p.username}">${t}</button>`, sent = p => asked.has(p.username) ? html`<span class="button off">Invited</span>` : b('ask', p, 'Invite');
    set('o-people', html`<ul class="people">${f.incoming.map(p => html`<li class="person">${V.face(p)}<div><b>${p.name}</b><small>wants to be your friend</small></div>${b('yes', p, 'Accept', 'go')}</li>`)}${f.friends.map(p => html`<li class="person">${V.face(p)}<div><b>${p.name}</b><small>${V.doing(p)}</small></div>${p.lobby && p.lobby.code !== room?.code ? joinB(p.lobby.game.slug, p.lobby.code) : ''}${room && p.lobby?.code !== room.code ? sent(p) : ''}</li>`)}</ul>${f.friends.length ? '' : html`<p class="dim">No friends here yet. Your own username is ${me.username}.</p>`}`);
  };
  const drawGame = async () => {
    const n = await api('game_get', { p_slug: g.slug }), got = n.achievements.filter(a => a.at).length; set('o-time', n.me?.seconds ? 'You have played ' + hours(n.me.seconds) : '');
    if (n.achievements.length) { set('o-got', me ? got + ' of ' + n.achievements.length : String(n.achievements.length)); set('o-medals', html`<ul class="medals">${[...n.achievements].sort((a, b) => !!b.at - !!a.at).map(V.achievement)}</ul>`); }
  };
  const refresh = async (whole = false) => {
    await look(); if (!on) return; drawRoom();
    const say = id => e => set(id, html`<p class="dim">${e.message}</p>`); await Promise.all([drawLobbies().catch(say('o-lobbies')), drawFriends().catch(say('o-friends')), whole && drawGame().catch(e => console.warn(e.message))]);
  };

  // ---------- open and closed
  const under = () => $('#frame') || $('#main');   // the bar over a game stays in use
  const show = async () => {
    if (on) return; on = true; for (const k of Object.keys(last)) delete last[k]; if (document.fullscreenElement && !document.fullscreenElement.contains(el)) await document.exitFullscreen().catch(() => {});
    put(el, html`<header><h2>${g.title}</h2><span id="o-time" class="dim"></span><span class="gap"></span><span id="o-me"></span><button type="button" class="button go" data-do="close">Back to the game<kbd>Shift Tab</kbd></button></header>
      <div class="panes">${g.max_players > 1 ? html`<section><h3>Your lobby</h3><div id="o-room"></div><header><h3>Open lobbies</h3><button type="button" class="quiet" data-do="all">${all ? 'Only this game' : 'All games'}</button></header><div id="o-lobbies"><p class="wait">Looking for lobbies</p></div></section>` : ''}
      <section><h3>Friends</h3><div id="o-friends"></div></section>${g.achievements?.length ? html`<section><header><h3>Achievements</h3><span id="o-got" class="dim"></span></header><div id="o-medals"></div></section>` : ''}</div>
      <nav aria-label="More">${[['/', 'Store'], ['/lobbies/', 'Lobbies'], ['/library/', 'Library'], ['/friends/', 'Friends'], ['/game/' + g.slug + '/', 'Page of this game']].map(([h, t]) => html`<a href="${h}" target="_blank">${t}</a>`)}</nav>`);
    el.hidden = false; under().inert = true; tell({ games: 'overlay', on: true }); $('[data-do=close]', el).focus({ preventScroll: true }); timer = setInterval(refresh, 10000); await refresh(true);
  };
  const hide = () => { if (!on) return; on = false; el.hidden = true; under().inert = false; clearInterval(timer); tell({ games: 'overlay', on: false }); frame?.focus(); size(); };
  const enter = c => { hide(); tell({ games: 'join', code: c }); };
  act(el, {
    close: hide, all: async b => { all = !all; b.textContent = all ? 'Only this game' : 'All games'; await drawLobbies(); }, join: b => enter(b.dataset.code),
    copy: async b => { await navigator.clipboard.writeText($('input', b.parentElement).value); b.textContent = 'Copied'; }, ask: async b => { await api('invite_send', { p_username: b.dataset.user, p_code: room.code }); asked.add(b.dataset.user); await drawFriends(); }, yes: async b => { await api('friend_answer', { p_username: b.dataset.user, p_yes: true }); await drawFriends(); },
    see: async b => { const v = b.dataset.see; if (v === 'friends' && !me) { toast('Sign in first. Then your friends can see your lobby.'); return; } const r = await api('lobby_update', { p_ticket: ticket, p_visibility: v }); setRoom(r, ticket); tell({ games: 'lobby', lobby: r }); if (r.visibility !== v) toast('You opened this lobby before you signed in. Open it again in the game, then only your friends see it.'); },
  });
  el.addEventListener('click', e => { if (e.target === el) hide(); });
  addEventListener('keydown', e => { if (e.key === 'Tab' && e.shiftKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); if (e.repeat) return; if (on) hide(); else if (!inside) void show(); } else if (e.key === 'Escape' && on && !$('dialog[open]')) { e.preventDefault(); hide(); } });
  // inside a game only the short messages are to be seen while the overlay is closed: the frame is as high as they are
  $('#toasts').addEventListener('click', () => { if (!on) frame?.focus(); });
  const shelf = $('#toasts'), size = () => { if (inside && !on) tell({ games: 'frame', h: shelf.childElementCount ? shelf.offsetHeight + 32 : 0 }); }; if (inside) { new ResizeObserver(size).observe(shelf); new MutationObserver(size).observe(shelf, { childList: true }); }   // a hidden frame has no sizes, so the first message is only noticed by the second one

  const greet = () => { tell({ games: 'welcome', player: player(), lobby: code, online: connected }); const had = code; code = null; return had; };
  addEventListener('message', async e => {
    if (e.source !== win() || e.origin !== origin || !e.data || typeof e.data !== 'object') return; const d = e.data;
    if (d.games === 'hello') { named(typeof d.version === 'string' ? d.version.trim().slice(0, 20) : ''); for (const t of open) { gone.add(t); lastWord('lobby_leave', { p_ticket: t }); } open.clear(); none();   /* the game starts (again): its old lobby is over */ if (!live) { live = true; if (me) playing(g.slug); } if (greet()) history.replaceState(null, '', V.playLink(g.slug)); }
    else if (d.games === 'overlay' || d.games === 'invite') void show();
    else if (d.games === 'sound') sound(typeof d.on === 'boolean' ? d.on : null);   // on = they changed it in the game itself
    else if (d.games === 'passed') { open.delete(d.ticket); gone.add(d.ticket); if (d.ticket === ticket) none(); }   // the lobby goes on with another host: leaving it must not close it
    else if (d.games === 'in') { if (ticket) return; if (!/^[A-Za-z0-9]{4,12}$/.test(d.code || '')) none(); else { pin = d.code; if (room?.code === pin) follow(1200); else void look(1200); } }   // the host tells the server at the same moment, so ask a little later once more
    else if (d.games === 'go' && !inside && /^[A-Za-z0-9]{4,12}$/.test(d.code)) location.href = V.playLink(g.slug, d.code);   // the game cannot change the lobby by itself: start it again with the code
    else if (d.games === 'call') try { tell({ games: 'answer', id: d.id, value: await call(d.fn, d.args) }); } catch (x) { tell({ games: 'answer', id: d.id, error: { message: x.message, status: x.status || 0 } }); }
  });
  addEventListener('pagehide', () => { for (const t of open) lastWord('lobby_leave', { p_ticket: t }); });
  onJoin((slug, c) => { if (slug === g.slug) enter(c); else window.open(V.playLink(slug, c), '_blank'); });
  onMe(() => { tell({ games: 'player', player: player() }); if (me && live) playing(g.slug); if (on) void refresh(true); }); if (me && live) playing(g.slug);   // live = the game has answered. Somebody else's page around this one stays without an answer
  return { show, flip: () => on ? hide() : show(), greet, mute: on => tell({ games: 'mute', on }) };
}

// the page /overlay/: it is empty until the game asks for it. Only the address the game is registered with gets an answer, the browser sees to that
export async function inside() {
  if (window.parent === window) { location.replace('/'); return; } if (!connected) return; const g = await api('game_get', { p_slug: params.get('g') || '' });
  serve({ g, win: () => window.parent, origin: new URL(g.url).origin, inside: true }).greet();
}
