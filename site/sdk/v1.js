/* Games SDK, version 1. How to use it: https://games.bilalguvenc.com/developers/
 *
 *   <script src="https://games.bilalguvenc.com/sdk/v1.js"></script>
 *   const hub = await GamesSDK.init({ game: 'my-game', version: '1.0' });
 *
 * Inside games.bilalguvenc.com every call goes through the page around the game, which knows the player. The game never sees a password or a token.
 * On its own address the SDK puts a hidden frame of games.bilalguvenc.com into the game. It does the same as that page if the browser lets it reach the account.
 * Until it is there, and without it, the game talks to the lobby server directly, as a guest. Lobbies work everywhere.
 *
 * Shift and Tab open the overlay over the game: the own lobby, open lobbies, friends, achievements. Turn it off with init({ overlay: false }).
 */
(() => {
  'use strict';
  const CONFIG = '__CONFIG__', HOME = new URL(document.currentScript.src).origin;
  // These two only tell a browser its own address on the internet. Nothing of the game goes through them
  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }], MARK = String.fromCharCode(1);

  class GamesError extends Error { constructor(message, status = 0) { super(message); this.name = 'GamesError'; this.status = status; } }

  const rpc = async (fn, args, last = false) => {
    if (!CONFIG.url) throw new GamesError('The lobby server is not set up yet.');
    let r; try { r = await fetch(CONFIG.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: CONFIG.key, 'content-type': 'application/json' }, body: JSON.stringify(args), keepalive: last }); } catch { throw new GamesError('The lobby server does not answer. Check your internet connection.'); }
    const body = await r.json().catch(() => null); if (!r.ok) throw new GamesError(body && body.message || 'The lobby server said ' + r.status + '.', r.status); return body;
  };

  // What nobody listens to yet waits, so nothing gets lost between the connection and your first on()
  const events = () => {
    const ears = {}, late = {};
    return {
      has: name => !!(ears[name] && ears[name].length),
      on(name, fn) { (ears[name] ||= []).push(fn); const l = late[name]; if (l) { delete late[name]; queueMicrotask(() => { for (const a of l) fn(...a); }); } return () => { ears[name] = ears[name].filter(f => f !== fn); }; },
      say(name, ...a) { const l = ears[name]; if (l && l.length) for (const f of [...l]) try { f(...a); } catch (e) { console.error(e); } else { const q = late[name] ||= []; if (q.length < 500) q.push(a); } },
    };
  };
  const within = (p, ms, why) => new Promise((ok, no) => { const t = setTimeout(() => no(new GamesError(why)), ms); p.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); no(e); }); });
  const gathered = pc => new Promise(ok => { if (pc.iceGatheringState === 'complete') return ok(); const t = setTimeout(ok, 3000); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } }); });

  // The page around the game answers, or nobody does and the game runs on its own
  const knock = (game, version) => new Promise(ok => {
    if (window.parent === window) return ok(null);
    const done = v => { clearTimeout(t); removeEventListener('message', hear); ok(v); }, hear = e => { if (e.source === window.parent && e.origin === HOME && e.data && e.data.games === 'welcome') done(e.data); }, t = setTimeout(done, 2000, null);
    addEventListener('message', hear); window.parent.postMessage({ games: 'hello', game, version }, HOME);
  });

  async function init({ game, version = '', name = '', overlay = true } = {}) {
    if (!game) throw new GamesError('GamesSDK.init needs the short name of your game: { game: "my-game" }');
    const own = events(), w = await knock(game, version), inPortal = !!w, open = new Set(), rooms = new Set(); let port = w ? window.parent : null, linked = !!w, frame = null, up = false, player = w ? w.player : { id: null, name: name || 'Guest', username: null, signedIn: false, owner: false }, nr = 0; const asked = new Map(), won = new Set(); let here = null;
    const post = m => port.postMessage(m, HOME), now = (ev, ...a) => { if (ev.has(a[0])) ev.say(...a); };   // now: only for somebody who listens already
    // the hidden frame: away, a corner with a short message in it, or the whole picture
    let corner = 0; const look = () => { if (frame) frame.style.cssText = 'all:initial;position:fixed;border:0;margin:0;padding:0;max-width:none;max-height:none;background:none;color-scheme:dark;z-index:2147483647;' + (up ? 'display:block;left:0;top:0;width:100%;height:100%' : corner ? 'display:block;right:0;top:0;width:min(400px,100%);height:' + corner + 'px' : 'display:none'); };
    const back = () => { if (frame && document.activeElement === frame) { frame.blur(); window.focus(); } };   // the keys belong to the game again
    const cover = on => { if (up === on) return; up = on; look(); now(own, 'overlay', on); if (on && document.pointerLockElement) document.exitPointerLock(); if (!on) back(); };
    // the game hears of it first, so it can stop before it loses the mouse and the keys
    const show = (what = 'overlay') => { if (!linked) return false; if (frame && document.fullscreenElement && !document.fullscreenElement.contains(frame)) document.exitFullscreen().catch(() => {}); cover(true); if (frame) frame.focus(); post({ games: what }); return true; };
    if (overlay) addEventListener('keydown', e => { if (e.key !== 'Tab' || !e.shiftKey || e.ctrlKey || e.altKey || !linked) return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) show(); }, true);
    addEventListener('message', e => {
      if (!port || e.source !== port || e.origin !== HOME || !e.data) return; const d = e.data;
      if (d.games === 'answer') { const q = asked.get(d.id); if (!q) return; asked.delete(d.id); if (d.error) q[1](new GamesError(d.error.message, d.error.status)); else q[0](d.value); }
      else if (d.games === 'player') { player = d.player; own.say('player', player); }
      else if (d.games === 'welcome' && frame && !linked) { linked = d.online; if (linked) { post({ games: 'hello', game }); if (here) at(here); } if (d.player.signedIn) { player = d.player; own.say('player', player); } }
      else if (d.games === 'overlay') cover(!!d.on);
      else if (d.games === 'mute') now(own, 'mute', !!d.on);
      else if (d.games === 'frame') { corner = Math.min(600, Math.max(0, +d.h || 0)); look(); if (!corner && !up) back(); }
      else if (d.games === 'lobby') { for (const r of rooms) if (r.room.code === d.lobby.code) { r.room.lobby = d.lobby; now(r.ev, 'update', d.lobby); } }
      else if (d.games === 'join') { back(); if (own.has('join')) own.say('join', d.code); else if (inPortal) post({ games: 'go', code: d.code }); else { const u = new URL(location.href); u.searchParams.set('lobby', d.code); location.href = u.href; } }
    });
    if (!w && overlay && CONFIG.url && /^https?:$/.test(location.protocol) && location.origin !== HOME) {
      const put = () => { frame = document.createElement('iframe'); frame.title = 'Friends and lobbies'; frame.tabIndex = -1; frame.allow = 'clipboard-write'; frame.src = HOME + '/overlay/?g=' + encodeURIComponent(game); look(); document.body.append(frame); port = frame.contentWindow; setTimeout(() => { if (!linked) { frame.remove(); frame = port = null; } }, 30000); };
      if (document.body) put(); else addEventListener('DOMContentLoaded', put);
    }
    const call = (fn, args) => linked ? new Promise((ok, no) => { asked.set(++nr, [ok, no]); post({ games: 'call', id: nr, fn, args }); }) : rpc(fn, args);
    addEventListener('pagehide', () => { for (const r of open) r.leave(true); });
    // the site shows which lobby the player is in. A host does not need it, a guest does: after joining, nobody asks the server any more
    const at = code => { here = code || null; if (linked) post({ games: 'in', code: here }); };

    // The post box of one lobby. hear gets every message, gone is called once when the lobby is closed
    const mail = (ticket, hear, gone, every, from = 0) => {
      let after = from, over = false, timer = 0, misses = 0;
      const turn = async () => {
        clearTimeout(timer); if (over) return;
        try { const r = await call('lobby_poll', { p_ticket: ticket, p_after: after }); misses = 0; for (const m of r.messages) { after = m.id; if (!over) hear(m); } }
        catch (e) { if (over) return; if (e.status === 410 || ++misses > 10) { over = true; gone(e); return; } }
        if (!over) timer = setTimeout(turn, every() * (1 + misses));
      };
      timer = setTimeout(turn, 0); return { get after() { return after; }, stop() { over = true; clearTimeout(timer); }, soon() { if (!over) { clearTimeout(timer); timer = setTimeout(turn, 50); } } };
    };
    // One other person at the far end of the post box. Texts only, until there is a direct line
    const makeLine = (id, who, send) => {
      const box = [], waiting = []; let shut = null;
      return {
        id, name: who.name, username: who.username || null, send,
        receive: (ms = 30000) => box.length ? Promise.resolve(box.shift()) : shut ? Promise.reject(shut) : new Promise((ok, no) => { const w = { ok, no, t: setTimeout(() => { waiting.splice(waiting.indexOf(w), 1); no(new GamesError('No answer came.')); }, ms) }; waiting.push(w); }),
        put(t) { const w = waiting.shift(); if (w) { clearTimeout(w.t); w.ok(t); } else box.push(t); },
        end(e) { shut = e; for (const w of waiting.splice(0)) { clearTimeout(w.t); w.no(e); } },
      };
    };

    // A direct line between two browsers: one channel that arrives for sure and in order, one that may lose something and never waits
    const makePlayer = (line, ice, heard, lost) => {
      const pc = new RTCPeerConnection({ iceServers: ice || ICE }), sure = pc.createDataChannel('sure', { negotiated: true, id: 1 }), fast = pc.createDataChannel('fast', { negotiated: true, id: 2, ordered: false, maxRetransmits: 0 });
      let up = false, down = false, at = 0, beat = 0; sure.binaryType = fast.binaryType = 'arraybuffer';
      const drop = () => { if (down) return; down = true; clearInterval(beat); try { if (sure.readyState === 'open') sure.send(MARK + 'bye'); } catch { /* nobody listens any more */ } setTimeout(() => pc.close(), 300); lost(p, up); };
      const p = {
        id: line.id, name: line.name, username: line.username,
        send(data, { fast: quick = false } = {}) { const c = quick ? fast : sure; if (c.readyState !== 'open' || (quick && c.bufferedAmount > 64000)) return false; c.send(data instanceof ArrayBuffer || ArrayBuffer.isView(data) ? data : JSON.stringify(data)); return true; },
        close: drop, get waiting() { return sure.bufferedAmount; },
      };
      const hear = e => { at = performance.now(); if (down) return; if (typeof e.data !== 'string') { heard(new Uint8Array(e.data), p); return; } if (e.data[0] === MARK) { if (e.data.slice(1) === 'bye') drop(); return; } let v; try { v = JSON.parse(e.data); } catch { return; } heard(v, p); };
      sure.onmessage = fast.onmessage = hear; sure.onclose = drop;
      const ready = new Promise((ok, no) => {
        const look = () => { if (sure.readyState !== 'open' || fast.readyState !== 'open' || up) return; up = true; at = performance.now(); beat = setInterval(() => { if (performance.now() - at > 20000) drop(); else try { sure.send(MARK); } catch { drop(); } }, 3000); ok(); };
        sure.onopen = fast.onopen = look; pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { no(new GamesError('The two computers did not find each other. A VPN or a strict router can be the reason.')); drop(); } };
      }); ready.catch(() => {});
      return { p, pc, ready, drop };
    };

    const base = (r, ev, isHost) => {
      const room = {
        code: r.lobby.code, link: HOME + '/join/?c=' + r.lobby.code, isHost, lobby: r.lobby, on: ev.on,
        // opens the overlay with the list of friends. Without it, it copies the link
        async invite() { if (show('invite')) return 'opened'; await navigator.clipboard.writeText(room.link); return 'copied'; },
      }; return room;
    };

    async function host({ maxPlayers = 2, title = '', detail = '', visibility = 'public', state = 'waiting', signalOnly = false, iceServers, name: as } = {}) {
      const r = await call('lobby_open', { p_game: game, p_name: as || player.name || name, p_title: title, p_max: maxPlayers, p_visibility: visibility, p_version: version, p_detail: detail, p_state: state });
      return run(r, { max: maxPlayers, count: 1, signalOnly, iceServers });
    }
    // Another player hands over the lobby. key = what their room.handOver() gave. The code, the link and the players stay, from now on this one is the host
    async function takeOver(key, { signalOnly = false, iceServers, name: as } = {}) {
      const [ticket, after] = String(key).split('.'), r = await call('lobby_take', { p_ticket: ticket, p_name: as || player.name || name });
      return run(r, { max: r.lobby.max_players, count: signalOnly ? r.lobby.players : 1, after: +after || 0, signalOnly, iceServers });
    }
    // everything the host of a lobby does
    function run(r, { max, count, after = 0, signalOnly, iceServers }) {
      const ev = events(), room = base(r, ev, true), lines = new Map(), players = new Map(), dialing = new Set(); let gone = false;
      const seats = () => { const n = 1 + players.size; if (!signalOnly && n !== count && !gone) room.update({ players: n }).catch(() => {}); };
      const dial = async line => {
        const no = why => line.send(JSON.stringify({ no: why })).catch(() => {}); if (1 + players.size + dialing.size >= max) { await no('This lobby is full.'); return; } dialing.add(line.id);
        const l = makePlayer(line, iceServers, (d, p) => ev.say('message', d, p), (p, was) => { dialing.delete(line.id); players.delete(line.id); lines.delete(line.id); if (was) { ev.say('leave', p); seats(); } });
        try { await l.pc.setLocalDescription(await l.pc.createOffer()); await gathered(l.pc); await line.send(JSON.stringify(l.pc.localDescription)); await l.pc.setRemoteDescription(JSON.parse(await line.receive())); await within(l.ready, 25000, 'The two computers did not find each other.'); dialing.delete(line.id); players.set(line.id, l); ev.say('player', l.p); seats(); } catch (e) { l.drop(); console.warn('A player could not join', e); }
      };
      const box = mail(r.ticket, m => {
        if (m.kind === 'join') { const line = makeLine(m.from, JSON.parse(m.data), t => call('lobby_send', { p_ticket: r.ticket, p_to: m.from, p_data: t })); lines.set(m.from, line); if (signalOnly) ev.say('guest', line); else void dial(line); }
        else { const line = lines.get(m.from); if (!line) return; if (m.kind === 'data') line.put(m.data); else { line.end(new GamesError('This player has left.')); lines.delete(m.from); } }
      }, e => { gone = true; open.delete(own); ev.say('closed', e); }, () => dialing.size || (signalOnly && lines.size && count < max) ? 900 : count >= max ? 15000 : 2000, after);
      const own = { leave(last) { if (gone) return; gone = true; rooms.delete(entry); box.stop(); (last && !inPortal ? rpc('lobby_leave', { p_ticket: r.ticket }, true) : call('lobby_leave', { p_ticket: r.ticket })).catch(() => {}); } }; open.add(own);
      const entry = { room, ev }; rooms.add(entry); Object.defineProperty(room, 'players', { get: () => [...players.values()].map(l => l.p) });
      return Object.assign(room, {
        send(data, o) { for (const l of players.values()) l.p.send(data, o); },
        async update({ players: n, maxPlayers: m, state: s, title: t, detail: d, visibility: v } = {}) { if (n !== undefined) count = n; if (m !== undefined) max = m; room.lobby = await call('lobby_update', { p_ticket: r.ticket, p_players: n ?? null, p_max: m ?? null, p_state: s ?? null, p_title: t ?? null, p_detail: d ?? null, p_visibility: v ?? null }); box.soon(); if (v && room.lobby.visibility !== v) throw new GamesError('This lobby was opened without an account. Open it again to have it for friends only.', 401); return room.lobby; },
        // gives the lobby to another player: send them the key, over your own line to them, and they call hub.takeOver(key). This room is over then, the lobby is not. The key is a secret
        handOver() { if (gone) throw new GamesError('This lobby is closed.', 410); gone = true; rooms.delete(entry); open.delete(own); box.stop(); if (linked) post({ games: 'passed', ticket: r.ticket }); return r.ticket + '.' + box.after; },
        // takes the lobby off the list. The players stay connected
        closeLobby() { own.leave(); open.delete(own); },
        close() { own.leave(); open.delete(own); for (const l of [...players.values()]) l.drop(); },
      });
    }

    async function join(code, { signalOnly = false, iceServers, name: as } = {}) {
      const r = await call('lobby_join', { p_code: code, p_name: as || player.name || name }), ev = events(), room = base(r, ev, false), line = makeLine(r.host, r.lobby.host, t => call('lobby_send', { p_ticket: r.ticket, p_data: t }));
      let done = false; const box = mail(r.ticket, m => { if (m.kind === 'data') line.put(m.data); }, e => { done = true; line.end(e); if (signalOnly) ev.say('closed', e); }, () => 700);
      const own = { leave(last) { if (done) return; done = true; box.stop(); (last && !inPortal ? rpc('lobby_leave', { p_ticket: r.ticket }, true) : call('lobby_leave', { p_ticket: r.ticket })).catch(() => {}); } }; open.add(own);
      const leave = () => { own.leave(); open.delete(own); };
      if (signalOnly) return Object.assign(room, { line, close: leave });
      const l = makePlayer(line, iceServers, (d, p) => ev.say('message', d, p), (p, was) => { if (was) { at(null); ev.say('closed', new GamesError('The connection to the host is gone.')); } });
      try {
        const offer = JSON.parse(await line.receive()); if (offer.no) throw new GamesError(offer.no, 409);
        await l.pc.setRemoteDescription(offer); await l.pc.setLocalDescription(await l.pc.createAnswer()); await gathered(l.pc); await line.send(JSON.stringify(l.pc.localDescription)); await within(l.ready, 25000, 'The two computers did not find each other. A VPN or a strict router can be the reason.');
      } catch (e) { l.drop(); leave(); throw e; }
      done = true; box.stop(); open.delete(own); at(room.code);   // from here on nobody needs the server any more
      addEventListener('pagehide', l.drop); return Object.assign(room, { host: l.p, send: (d, o) => l.p.send(d, o), close: l.drop });
    }

    // EasyQA in your own game: its numbers, and a sign-in for your feedback. It is there only for the owner of the game, the site and EasyQA check that themselves
    const canQuit = inPortal && !!w.quit, easyqa = {
      numbers: () => call('easyqa_numbers', {}),
      // code = what EasyQA gave your game to sign somebody in. Never throws and never takes long: whatever goes wrong, show the code, they can type it in at EasyQA
      async allow(code) { try { return await within(call('easyqa_allow', { p_code: String(code) }), 10000, 'No answer came.'); } catch (e) { console.warn('EasyQA: ' + e.message); return { ok: false, why: 'silent' }; } },
    };
    return {
      inPortal, online: inPortal ? w.online : !!CONFIG.url, get player() { return player; },
      // In the Windows app a game has a window of its own, and quit() closes it like the X does. A browser does not let a game do that: canQuit is false there, and quit() does nothing
      canQuit, quit() { if (canQuit) post({ games: 'quit' }); },
      get easyqa() { return linked && player.owner ? easyqa : null; },
      // whoever listens to 'mute' gets a mute button in the bar over the game, and hears at once how it stands
      on(name, fn) { const off = own.on(name, fn); if (name === 'mute' && inPortal) post({ games: 'sound' }); return off; },
      joinCode: inPortal ? w.lobby : new URLSearchParams(location.search).get('lobby') || null,
      lobbies: async ({ sameVersion = false } = {}) => (await call('lobby_list', { p_game: game })).filter(l => !sameVersion || l.version === version),
      host, join, takeOver,
      // opens the overlay, like Shift and Tab. false = it is not there (yet)
      overlay: () => show(), get hasOverlay() { return linked; },
      // only with your own network code: which lobby the player is in as a guest, null when they leave it
      inLobby: code => at(code),
      // for a mute switch of your own: the button in the bar over the game follows it
      mute(on) { if (inPortal) post({ games: 'sound', on: !!on }); },
      // true the first time, false if the player had it already or is not signed in. Never throws: a game must not stop because of an achievement
      // a game may call it in every round: the server is asked once for each player
      async unlock(key) { const k = player.id + ' ' + key; if (!linked || !player.signedIn || won.has(k)) return false; won.add(k); try { return (await call('achievement_unlock', { p_game: game, p_key: key })).new; } catch (e) { won.delete(k); console.warn('Achievement ' + key + ': ' + e.message); return false; } },
    };
  }
  window.GamesSDK = { init, GamesError, version: 1, home: HOME };
})();
