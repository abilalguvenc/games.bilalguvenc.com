// What the pages look like. Pure functions: the build uses them to write the pages search engines read, the browser to fill them with what is new.
import { ago, count, day, hours, html, icon, rating, raw, seatsText } from './html.js';

// pictures are either part of this site (/img/...) or in the storage (owner/name.webp)
let store = ''; export const useStore = url => { store = url ? url + '/storage/v1/object/public/media/' : ''; };
export const pic = p => !p ? '/img/no-cover.svg' : p.startsWith('/') ? p : store + p;

// the mark of this site: every seat in a lobby is a square, a free one is only an outline
export const seats = (n, max) => max > 8 ? html`<span class="seats many"><b>${n}</b>/${max}</span>` : html`<span class="seats" role="img" aria-label="${n} of ${max} seats taken">${Array.from({ length: max }, (_, i) => html`<i class="${i < n ? 'taken' : ''}"></i>`)}</span>`;
export const face = (p, big = false) => { let h = 7; for (const c of p.username || p.name) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; const hue = h % 360, on = i => h >>> (i % 24 + 4) & 1, cells = []; for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) if (on(y * 2 + x) || (y === 1 && x === 1)) cells.push(html`<path d="M${x} ${y}h1v1h-1zM${3 - x} ${y}h1v1h-1z"/>`); return html`<svg class="face ${big ? 'big' : ''}" viewBox="-.8 -.8 5.6 5.6" aria-hidden="true" style="--hue:${hue}">${cells}</svg>`; };
export const who = p => p.username ? html`<a href="/u/?n=${p.username}">${p.name}</a>` : html`${p.name} <span class="dim">guest</span>`;
export const score = g => { const r = rating(g.up, g.down); return html`<span class="score ${r.tone}">${r.text}</span>${r.n ? html` <span class="dim">${count(r.n, 'review')}</span>` : ''}`; };
export const tags = l => l.length ? html`<ul class="tags">${l.map(t => html`<li>${t}</li>`)}</ul>` : '';
export const nothing = (title, text, more = '') => html`<div class="nothing"><h3>${title}</h3><p>${text}</p>${more}</div>`;
export const playLink = (slug, code) => '/play/?g=' + slug + (code ? '&lobby=' + code : '');

// ---------- the store
export const feature = g => html`<section class="feature" aria-label="Featured game">
  <a class="stage" href="/game/${g.slug}/"><img src="${pic(g.cover)}" alt="${g.title}" width="1280" height="720" fetchpriority="high"></a>
  <div class="side">
    <h1><a href="/game/${g.slug}/">${g.title}</a></h1>
    <p>${g.tagline}</p>
    <div class="peek">${(g.shots || []).slice(0, 4).map(s => html`<button type="button" data-peek="${pic(s)}" aria-label="Show this picture"><img src="${pic(s)}" alt="" width="320" height="180" loading="lazy"></button>`)}</div>
    <p class="facts">${score(g)}<span>${seatsText(g)}</span>${live(g)}</p>
    <div class="go"><a class="button go" href="${playLink(g.slug)}">${icon('play')}Play free</a><a class="button" href="/game/${g.slug}/">About the game</a></div>
  </div>
</section>`;
const live = g => html`${g.playing ? html`<span class="live">${g.playing.toLocaleString('en')} playing now</span>` : ''}${g.lobbies ? html`<span class="live">${count(g.lobbies, 'open lobby', 'open lobbies')}</span>` : ''}`;
export const gameRow = g => html`<li class="game"><a class="thumb" href="/game/${g.slug}/" tabindex="-1" aria-hidden="true"><img src="${pic(g.cover)}" alt="" width="320" height="180" loading="lazy"></a>
  <div class="what"><h3><a href="/game/${g.slug}/">${g.title}</a></h3><p>${g.tagline}</p>${tags(g.tags)}</div>
  <div class="facts">${score(g)}<span>${seatsText(g)}</span>${live(g)}</div><a class="button go" href="${playLink(g.slug)}" aria-label="Play ${g.title}">Play</a></li>`;
export const gameList = l => html`<ul class="games">${l.map(gameRow)}</ul>`;

export const lobbyRow = (l, inGame = false) => { const full = l.players >= l.max_players; return html`<li class="lobby ${l.friend ? 'friend' : ''}">
  ${inGame ? '' : html`<a class="thumb" href="/game/${l.game.slug}/" tabindex="-1" aria-hidden="true"><img src="${pic(l.game.cover)}" alt="" width="160" height="90" loading="lazy"></a>`}
  <div class="what"><h3>${inGame ? l.title || l.host.name : html`<a href="/game/${l.game.slug}/">${l.game.title}</a>`}</h3><p>${!inGame && l.title ? html`${l.title}, ` : ''}hosted by ${who(l.host)}${l.friend ? html` <b class="tag">friend</b>` : ''}</p></div>
  <span class="detail">${l.detail || (l.state === 'playing' ? 'Playing' : 'Waiting')}<small>${l.state === 'playing' ? 'Running since ' : 'Opened '}${ago(l.created_at)}</small></span>
  ${seats(l.players, l.max_players)}
  ${l.mine ? html`<span class="button off">Yours</span>` : full ? html`<span class="button off">Full</span>` : html`<a class="button go" href="${playLink(l.game.slug, l.code)}">Join</a>`}
</li>`; };
export const lobbyList = (l, inGame) => html`<ul class="lobbies">${l.map(x => lobbyRow(x, inGame))}</ul>`;

export const home = games => { const top = games[0]; return html`
  ${top ? feature(top) : ''}
  <section class="board" id="lobbies"><header><h2>Open lobbies</h2><a href="/lobbies/">All lobbies</a></header><div id="lobby-list"><p class="wait">Looking for lobbies</p></div></section>
  <section id="all"><header><h2>All games</h2><div class="find" id="find" ${games.length < 5 ? raw('hidden') : ''}><input type="search" id="q" placeholder="Search" aria-label="Search games"><select id="sort" aria-label="Order"><option value="new">Newest</option><option value="score">Best rated</option><option value="live">Most played now</option><option value="name">Name</option></select></div></header><div id="game-list">${gameList(games)}</div></section>
  <section class="two"><div><h2>Put your game here</h2><p>If it runs in a browser, it can be here. Keep it on your own page, paste the address and add some pictures. Playtime works straight away. A few lines of code add lobbies, invites and achievements.</p><a class="button" href="/publish/">Publish a game</a></div>
  <div><h2>Free, all of it</h2><p>There is nothing to buy here, no ads and no paid extras. If you like what you play, you can support it with a donation.</p><a class="button" href="/support/">Support</a></div></section>`; };

// ---------- one game
export const about = text => { const out = []; let list = null, p = []; const flush = () => { if (p.length) out.push(html`<p>${p.join(' ')}</p>`); p = []; if (list) out.push(html`<ul>${list.map(x => html`<li>${x}</li>`)}</ul>`); list = null; };
  for (const l of text.split(/\r?\n/)) { const t = l.trim(); if (!t) flush(); else if (t.startsWith('## ')) { flush(); out.push(html`<h3>${t.slice(3)}</h3>`); } else if (t.startsWith('- ')) { if (p.length) flush(); (list ||= []).push(t.slice(2)); } else { if (list) flush(); p.push(t); } } flush(); return out; };
const stage = (g, i) => { const m = media(g)[i]; return m.video ? m.video.startsWith('/') ? html`<video controls playsinline preload="none" poster="${pic(g.cover)}" src="${m.video}"></video>` : html`<button type="button" class="film" data-do="film" aria-label="Play the trailer. It comes from YouTube"><img src="${pic(g.cover)}" alt="" width="1280" height="720">${icon('play')}</button>` : html`<img src="${pic(m.pic)}" alt="Picture ${i + 1} of ${g.title}" width="1280" height="720">`; };
export const media = g => [...(g.video ? [{ video: g.video }] : []), ...g.shots.map(s => ({ pic: s }))].concat(g.video || g.shots.length ? [] : [{ pic: g.cover }]);
export const gallery = (g, at = 0) => { const l = media(g); return html`<div class="stage">${stage(g, at)}</div>${l.length > 1 ? html`<div class="strip">${l.map((m, i) => html`<button type="button" data-shot="${i}" aria-label="${m.video ? 'Trailer' : 'Picture ' + (i + 1)}" ${i === at ? raw('aria-current="true"') : ''}><img src="${pic(m.pic || g.cover)}" alt="" width="160" height="90" loading="lazy">${m.video ? icon('play') : ''}</button>`)}</div>` : ''}`; };
export const achievement = a => html`<li class="${a.at ? 'got' : ''}">${icon(a.secret && !a.at ? 'lock' : 'medal')}<div><b>${a.name}</b><p>${a.about}</p></div><small>${a.at ? 'You, ' + ago(a.at) : a.share ? a.share + '% of players' : ''}</small></li>`;
export const review = r => html`<li class="review" data-id="${r.id}"><div class="by">${face(r.by)}<div>${who(r.by)}<small>${hours(r.seconds)} played</small></div></div><div><p class="vote ${r.up ? 'good' : 'bad'}">${icon('up', r.up ? '' : 'down')}${r.up ? 'Recommended' : 'Not recommended'}<small>${ago(r.at)}${r.edited ? ', edited' : ''}</small></p>${r.body ? html`<p class="body">${r.body}</p>` : ''}
  <p class="tools">${r.mine ? html`<span class="dim">Your review${r.helpful ? ', helpful for ' + r.helpful : ''}</span>` : html`<button type="button" class="quiet" data-do="helpful" data-id="${r.id}" aria-pressed="${r.voted ? 'true' : 'false'}">${icon('up')}Helpful ${r.helpful || ''}</button><button type="button" class="quiet" data-do="report" data-kind="review" data-target="${r.id}">Report</button>`}</p></div></li>`;
export const game = g => html`<article class="page-game" data-slug="${g.slug}">
  ${g.status !== 'published' && g.status ? html`<p class="note">Only you see this page. ${g.status === 'pending' ? 'The game waits for its review.' : g.status === 'hidden' ? 'The game was taken down.' : 'It is a draft.'} <a href="/publish/?edit=${g.slug}">Change it</a></p>` : ''}
  <header><h1>${g.title}</h1></header>
  <div class="top"><div class="gallery" id="gallery">${gallery(g)}</div>
    <aside><img class="cover" src="${pic(g.cover)}" alt="" width="640" height="360"><p>${g.tagline}</p>
      <dl><dt>Reviews</dt><dd><a href="#reviews">${score(g)}</a></dd><dt>Players</dt><dd>${seatsText(g)}</dd><dt>Made by</dt><dd>${g.developer}</dd>${g.published_at ? html`<dt>Here since</dt><dd>${day(g.published_at)}</dd>` : ''}${g.needs ? html`<dt>You need</dt><dd>${g.needs}</dd>` : ''}${g.source_url ? html`<dt>Source</dt><dd><a href="${g.source_url}" rel="noopener nofollow ugc" target="_blank">${g.source_url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}</a></dd>` : ''}</dl>${tags(g.tags)}</aside></div>
  <div class="playbar"><div><h2>Play ${g.title}</h2><p>Free, in your browser. Nothing to install.${g.mic ? ' Your browser asks before the game may use your microphone.' : ''}</p><p id="mine" class="dim">${g.me && g.me.seconds ? html`You have played ${hours(g.me.seconds)}.` : ''}</p></div><button type="button" class="button heart" data-do="favourite" aria-pressed="${g.me && g.me.favourite ? 'true' : 'false'}">${icon('heart')}<span>Favourite</span></button><a class="button go big" href="${playLink(g.slug)}">${icon('play')}Play</a></div>
  <div id="easyqa"></div>
  <div class="cols"><div>
    ${g.max_players > 1 ? html`<section class="board"><header><h2>Open lobbies</h2></header><div id="lobby-list"><p class="wait">Looking for lobbies</p></div></section>` : ''}
    <section class="about"><h2>About the game</h2>${about(g.about)}</section>
    <section id="reviews"><header><h2>Reviews</h2><select id="review-sort" aria-label="Order"><option value="helpful">Most helpful</option><option value="new">Newest</option></select></header><div id="my-review"></div><div id="review-list"><p class="wait">Loading reviews</p></div></section></div>
    <div>${g.achievements.length ? html`<section><header><h2>Achievements</h2><span class="dim">${g.me ? g.achievements.filter(a => a.at).length + ' of ' : ''}${g.achievements.length}</span></header><ul class="medals">${g.achievements.map(achievement)}</ul></section>` : ''}
    ${g.support_url ? html`<section><h2>Support this game</h2><p>${g.developer} takes donations on another page.</p><a class="button" href="${g.support_url}" rel="noopener nofollow ugc" target="_blank">Donate to ${g.developer}</a></section>` : ''}
    <section class="small"><button type="button" class="quiet" data-do="report" data-kind="game" data-target="${g.slug}">Report this game</button></section></div></div>
</article>`;

// ---------- people
export const libraryRow = g => html`<li class="game"><a class="thumb" href="/game/${g.slug}/" tabindex="-1" aria-hidden="true"><img src="${pic(g.cover)}" alt="" width="320" height="180" loading="lazy"></a><div class="what"><h3><a href="/game/${g.slug}/">${g.title}</a></h3><p>${g.last_played ? html`Played for ${hours(g.seconds)}, last ${ago(g.last_played)}` : 'Not played yet'}</p>${g.achievements ? html`<div class="bar" role="img" aria-label="${g.unlocked} of ${g.achievements} achievements"><i style="width:${100 * g.unlocked / g.achievements}%"></i></div><small class="dim">${g.unlocked} of ${count(g.achievements, 'achievement')}</small>` : ''}</div>${g.favourite ? html`<span class="fav" title="Favourite">${icon('heart')}</span>` : html`<span></span>`}<a class="button go" href="${playLink(g.slug)}" aria-label="Play ${g.title}">Play</a></li>`;
export const doing = p => p.playing ? html`<span class="live">Playing ${p.playing.title}</span>` : p.online ? html`<span class="on">Online</span>` : html`<span class="dim">Last seen ${ago(p.seen_at)}</span>`;
