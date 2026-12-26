// The page around a running game. The game sits in its own frame, on its own address, and cannot reach this page or the account.
import { html, icon } from './html.js';
import * as V from './views.js';
import { $, act, api, connected, CONFIG, desk, me, onMe, oops, params, put } from './core.js';
import { serve } from './overlay.js';
import { gone } from './pages.js';

// Browsers keep a page in a frame for some minutes, and two players need the same version. So ask when the game was changed last and make that a part of its address: a new version comes at once, an old one is not loaded again
const newest = async url => { try { const r = await fetch(url, { method: 'HEAD', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(4000) }), t = Date.parse(r.headers.get('last-modified')); if (r.ok && t) { const u = new URL(url); u.searchParams.set('v', (t / 1000).toString(36)); return u.href; } } catch { /* this server does not say: take it as it is */ } return url; };

export async function play() {
  const slug = params.get('g') || ''; let g;
  try { g = connected ? await api('game_get', { p_slug: slug }) : (await fetch('/catalog.json').then(r => r.json())).find(x => x.slug === slug); } catch (e) { document.body.classList.remove('playing'); return e.status === 404 ? gone(e.message) : oops(e); } if (!g) { document.body.classList.remove('playing'); return gone('There is no game here.'); }
  const url = new URL(g.url), origin = url.origin; if (!/^https?:$/.test(url.protocol) || origin === location.origin) { document.body.classList.remove('playing'); return gone('This game has no address of its own.'); }
  document.title = g.title + ' · ' + CONFIG.site.name;
  put($('main'), html`<div class="playtop"><a href="/game/${g.slug}/" class="quiet" aria-label="Back to the page of the game">${icon('back')}</a><b>${g.title}</b><span id="version"></span><span id="room"></span><span class="gap"></span><span id="hint"></span><button type="button" class="button" data-do="mute" hidden></button><button type="button" class="button" data-do="overlay">${icon('people')}<span>Friends</span><kbd>Shift Tab</kbd></button><button type="button" class="button" data-do="full">${icon('full')}<span>Full screen</span></button></div><div id="frame"></div>`);
  const f = document.createElement('iframe'); f.title = g.title; f.allow = 'autoplay; fullscreen; gamepad; clipboard-write; screen-wake-lock' + (g.mic ? '; microphone' : ''); f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-pointer-lock allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-orientation-lock');
  const hint = () => put($('#hint'), me || !connected ? '' : html`<a href="/signin/?next=/account/" target="_blank">Sign in to keep playtime and achievements</a>`);
  // A page cannot silence a frame from another address, so the game does it. The button is there as soon as the game says that it can. This browser keeps the choice for all games
  let muted = false; try { muted = localStorage.getItem('muted') === '1'; } catch { /* then it starts with sound */ }
  const keepMute = on => { muted = on; try { localStorage.setItem('muted', on ? '1' : '0'); } catch { /* only until the page closes */ } }, mute = $('[data-do=mute]'), sound = (own = null) => { if (own !== null) keepMute(own); mute.hidden = false; mute.title = muted ? 'The game is silent, friends too' : ''; put(mute, html`${icon(muted ? 'silent' : 'sound')}<span>${muted ? 'Unmute' : 'Mute'}</span>`); mute.setAttribute('aria-label', muted ? 'Unmute' : 'Mute'); if (own === null) overlay.mute(muted); };
  const keys = () => { if ($('#overlay').hidden) f.focus(); };   // the game gets the keyboard as soon as it runs. A big one runs long before its page has loaded to the end
  const overlay = serve({ g, sound, quit: desk ? () => window.close() : null /* a browser does not let a page close its tab, and a game there needs no way out */, named: v => { put($('#version'), v); keys(); }, win: () => f.contentWindow, origin, code: params.get('lobby'), frame: f, changed: (r, mine) => put($('#room'), r ? html`<span class="by">Lobby</span><b>${r.code}</b>${mine ? '' : html`<span class="by">hosted by ${r.host.name}</span>`}${V.seats(r.players, r.max_players)}` : '') });
  act($('main'), { overlay: () => overlay.flip(), mute: () => { keepMute(!muted); sound(); f.focus(); }, full: async () => { const d = document.documentElement; if (document.fullscreenElement) { await document.exitFullscreen(); return; } await (d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : d.webkitRequestFullscreen()); f.focus(); } });
  document.addEventListener('fullscreenchange', () => put($('[data-do=full] span'), document.fullscreenElement ? 'Leave full screen' : 'Full screen'));
  if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) $('[data-do=full]').hidden = true;   // an iPhone has no full screen for pages. Held sideways, a phone hides the bar anyway, see style.css
  onMe(hint); hint(); f.onload = keys; f.src = await newest(g.url); $('#frame').append(f);
}
