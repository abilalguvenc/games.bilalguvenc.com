// Only in the Windows app (folder desktop/): which games lie on this computer. The app puts window.desktopGames there, a browser has nothing of it.
import { html } from './html.js';
import { $, act, desk, oops, put, question, toast } from './core.js';
import { playLink } from './views.js';

const size = n => n < 1e6 ? 'less than 1 MB' : Math.round(n / 1e6).toLocaleString('en') + ' MB', per = p => 'Downloading, ' + Math.floor(p * 100) + '%';
const says = g => g.progress !== null ? per(g.progress) : g.running ? g.waiting ? 'Running. The new version comes when you close it' : 'Running' : 'On this computer, ' + size(g.size);
const does = { install: async b => { await desk.install(b.dataset.slug); }, shortcut: async b => { await desk.shortcut(b.dataset.slug); toast('It is on your desktop.'); }, remove: async b => { if (await question('Remove ' + b.dataset.title + ' from this computer?', html`<p>Your saves, playtime and achievements stay. You can download it again at any time.</p>`, 'Remove', 'bad')) await desk.remove(b.dataset.slug); } };
const b = (d, g, t) => html`<button type="button" class="button" data-do="${d}" data-slug="${g.slug}" data-title="${g.title}">${t}</button>`, tools = g => g.installed && g.progress === null && !g.running ? html`${b('shortcut', g, 'Desktop shortcut')}${b('remove', g, 'Remove')}` : '';
const watch = async (el, draw) => { act(el, does); let last = ''; const show = l => { const h = String(draw(l)); if (h !== last) { last = h; put(el, h); } }; desk.on(l => { if (el.isConnected) show(l); }); try { show(await desk.list()); } catch (e) { oops(e); } };

// The bar at the top is the title bar of the window: back, forward, what is being downloaded, and a new version of the app. An app before 0.2 has a bar of its own and no desk.bar
export function deskBar() {
  const w = desk.bar, top = $('header.site'); if (!w || !top) return; const el = document.createElement('div'); el.id = 'loads'; el.setAttribute('role', 'status'); $('#account').before(el); let ready = null, games = [], last = '';
  const draw = () => { const l = games.filter(g => g.progress !== null), h = String(html`${l.length ? html`<span>${l[0].title}${l.length > 1 ? ' and ' + (l.length - 1) + ' more' : ''}</span><b>${Math.floor(l[0].progress * 100)}%</b><progress max="1" value="${l[0].progress}" aria-label="Download"></progress>` : ''}${ready ? html`<button type="button" class="button go" data-win="restart">Restart to update</button>` : ''}`); if (h !== last) { last = h; put(el, h); } };
  top.addEventListener('click', e => { const b = e.target.closest('[data-win]'); if (b) w.press(b.dataset.win); });
  w.on(s => { $('[data-win=back]').disabled = !s.back; $('[data-win=forward]').disabled = !s.forward; ready = s.ready; draw(); }); desk.on(l => { games = l; draw(); }); desk.list().then(l => { games = l; draw(); }, () => {});
}
// on the page of a game, below the button to play
export function deskGame(g) { const p = $('.playbar p'); if (!desk || !p) return; p.textContent = 'Free. It opens in its own window and is always the newest version.'; const el = document.createElement('div'); el.className = 'row ondisk'; $('.playbar').after(el); void watch(el, l => { const x = l.find(y => y.slug === g.slug); return x ? html`<span class="dim">${says(x)}</span>${tools(x)}` : html`<span class="dim">Not on this computer yet</span>${b('install', g, 'Install')}`; }); }
// in the library, also for people without an account
export function deskLibrary() { const h = $('main h1'); if (!desk || !h) return; const el = document.createElement('section'); h.after(el); void watch(el, l => html`<h2>On this computer</h2>${l.length ? html`<ul class="people">${l.map(g => html`<li class="person"><div><b><a href="/game/${g.slug}/">${g.title}</a></b><small>${says(g)}</small></div><div class="row">${tools(g)}<a class="button go" href="${playLink(g.slug)}">Play</a></div></li>`)}</ul>` : html`<p class="dim">Nothing yet. A game is downloaded when you install it or play it for the first time.</p>`}`); }
