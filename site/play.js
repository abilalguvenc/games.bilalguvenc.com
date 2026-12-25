// The page around a running game. The game sits in its own frame, on its own address, and cannot reach this page or the account.
import { html, icon } from './html.js';
import * as V from './views.js';
import { $, act, api, connected, CONFIG, me, onMe, oops, params, put } from './core.js';
import { serve } from './overlay.js';
import { gone } from './pages.js';

// Browsers keep a page in a frame for some minutes, and two players need the same version. So ask when the game was changed last and make that a part of its address: a new version comes at once, an old one is not loaded again
const newest = async url => { try { const r = await fetch(url, { method: 'HEAD', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(4000) }), t = Date.parse(r.headers.get('last-modified')); if (r.ok && t) { const u = new URL(url); u.searchParams.set('v', (t / 1000).toString(36)); return u.href; } } catch { /* this server does not say: take it as it is */ } return url; };

// Chrome on an iPhone is late with the new size after a turn, and does not always tell
const tall = () => document.documentElement.style.setProperty('--tall', innerHeight + 'px'), late = () => { for (const ms of [150, 500, 1200]) setTimeout(tall, ms); };
// Chrome on an iPhone often keeps the height it had upright after a turn, and paints the rest grey. It only works it out again for a new page, a change of the viewport tag or a scroll by hand.
// So: change the tag and change it back. If that was not enough, load the page again, or offer it when somebody is playing already. The same stands in glass.ts of Last Post
const short = () => innerWidth > innerHeight && Math.min(screen.width, screen.height) - innerHeight > 90 && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || ''), nap = ms => new Promise(r => setTimeout(r, ms));
let turns = 0, offer = null; const again = () => { try { sessionStorage.setItem('turned', Date.now()); } catch { return; } location.reload(); };
const heal = async () => {
  const my = ++turns, tag = $('meta[name=viewport]'); await nap(500); if (my !== turns) return;
  tag.content = 'width=device-width, initial-scale=1'; await nap(120); tag.content = 'width=device-width, initial-scale=1, viewport-fit=cover'; await nap(500); tall(); await nap(500); tall(); if (!short()) { offer?.remove(); offer = null; return; } if (my !== turns) return;
  let last = 0; try { last = +sessionStorage.getItem('turned') || 0; } catch { /* then it only offers */ } if (Date.now() - last > 20000 && navigator.userActivation && !navigator.userActivation.hasBeenActive) return again();   // nobody has touched the game yet
  if (offer) return; const b = offer = document.createElement('button'); b.type = 'button'; b.id = 'cut'; b.className = 'button go'; b.textContent = 'Picture cut off? Tap to load the game again'; b.onclick = again; document.body.append(b); await nap(15000); b.remove(); if (offer === b) offer = null;
};
// #size at the end of the address shows what the browser says about the screen, for a phone nobody here has
const sizes = () => {
  const e = document.createElement('pre'); e.id = 'size'; e.style.cssText = 'position:fixed;left:50%;top:0;z-index:99;margin:0;padding:4px 8px;font:12px/1.3 monospace;pointer-events:none'; document.body.append(e);
  setInterval(() => { const p = document.createElement('i'), px = v => { p.style.cssText = 'position:fixed;visibility:hidden;width:0;height:' + v; return Math.round(p.getBoundingClientRect().height); }; document.body.append(p); const f = $('iframe'), r = f && f.getBoundingClientRect(), v = visualViewport, d = document.documentElement;
    e.textContent = ['frame ' + (r ? [r.left, r.top, r.width, r.height].map(Math.round) : '-'), 'inner ' + [innerWidth, innerHeight], 'outer ' + [outerWidth, outerHeight], 'visual ' + [v.width, v.height, v.offsetTop].map(Math.round), 'page ' + [d.clientWidth, d.clientHeight, Math.round(scrollY)], 'dvh svh lvh ' + ['100dvh', '100svh', '100lvh'].map(px), 'notch t r b l ' + ['top', 'right', 'bottom', 'left'].map(s => px('env(safe-area-inset-' + s + ',0px)'))].join('\n'); p.remove(); }, 700);
};

export async function play() {
  tall(); late(); addEventListener('resize', tall); addEventListener('orientationchange', late); addEventListener('pageshow', late); if (location.hash === '#size') sizes(); if (/iPhone.*CriOS/.test(navigator.userAgent)) matchMedia('(orientation: landscape)').addEventListener('change', heal);
  const slug = params.get('g') || ''; let g;
  try { g = connected ? await api('game_get', { p_slug: slug }) : (await fetch('/catalog.json').then(r => r.json())).find(x => x.slug === slug); } catch (e) { document.body.classList.remove('playing'); return e.status === 404 ? gone(e.message) : oops(e); } if (!g) { document.body.classList.remove('playing'); return gone('There is no game here.'); }
  const url = new URL(g.url), origin = url.origin; if (!/^https?:$/.test(url.protocol) || origin === location.origin) { document.body.classList.remove('playing'); return gone('This game has no address of its own.'); }
  document.title = g.title + ' · ' + CONFIG.site.name;
  put($('main'), html`<div class="playtop"><a href="/game/${g.slug}/" class="quiet" aria-label="Back to the page of the game">${icon('back')}</a><b>${g.title}</b><span id="room"></span><span class="gap"></span><span id="hint"></span><button type="button" class="button" data-do="mute" hidden></button><button type="button" class="button" data-do="overlay">${icon('people')}<span>Friends</span><kbd>Shift Tab</kbd></button><button type="button" class="button" data-do="full">${icon('full')}<span>Full screen</span></button></div><div id="frame"></div>`);
  const f = document.createElement('iframe'); f.title = g.title; f.allow = 'autoplay; fullscreen; gamepad; clipboard-write; screen-wake-lock' + (g.mic ? '; microphone' : ''); f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-pointer-lock allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-orientation-lock');
  const hint = () => put($('#hint'), me || !connected ? '' : html`<a href="/signin/?next=/account/" target="_blank">Sign in to keep playtime and achievements</a>`);
  // A page cannot silence a frame from another address, so the game does it. The button is there as soon as the game says that it can. This browser keeps the choice for all games
  let muted = false; try { muted = localStorage.getItem('muted') === '1'; } catch { /* then it starts with sound */ }
  const keepMute = on => { muted = on; try { localStorage.setItem('muted', on ? '1' : '0'); } catch { /* only until the page closes */ } }, mute = $('[data-do=mute]'), sound = (own = null) => { if (own !== null) keepMute(own); mute.hidden = false; mute.title = muted ? 'The game is silent, friends too' : ''; put(mute, html`${icon(muted ? 'silent' : 'sound')}<span>${muted ? 'Unmute' : 'Mute'}</span>`); mute.setAttribute('aria-label', muted ? 'Unmute' : 'Mute'); if (own === null) overlay.mute(muted); };
  const overlay = serve({ g, sound, win: () => f.contentWindow, origin, code: params.get('lobby'), frame: f, changed: (r, mine) => put($('#room'), r ? html`<span class="by">Lobby</span><b>${r.code}</b>${mine ? '' : html`<span class="by">hosted by ${r.host.name}</span>`}${V.seats(r.players, r.max_players)}` : '') });
  act($('main'), { overlay: () => overlay.show(), mute: () => { keepMute(!muted); sound(); f.focus(); }, full: async () => { const d = document.documentElement; await (d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : d.webkitRequestFullscreen()); f.focus(); } });
  if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) $('[data-do=full]').hidden = true;   // an iPhone has no full screen for pages. Held sideways, a phone hides the bar anyway, see style.css
  onMe(hint); hint(); f.onload = () => { if ($('#overlay').hidden) f.focus(); }; f.src = await newest(g.url); $('#frame').append(f);
}
