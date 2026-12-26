// EasyQA in the account and on the games of their owner. The account is linked on a page of EasyQA with Allow; here a game only picks its project.
import { day, html } from './html.js';
import { $, act, api, me, oops, params, put, question, signIn, toast } from './core.js';

const APP = 'https://app.easyqa.io', out = (href, text, cls = 'button') => html`<a class="${cls}" href="${href}" target="_blank" rel="noopener">${text}</a>`;
const num = v => typeof v === 'number' ? v.toLocaleString('en') : null, soon = t => t && new Date(t) - Date.now() < 14 * 864e5;
const leave = async () => { const { url } = await api('easyqa_start'); sessionStorage.setItem('easyqa-back', location.pathname + location.search); location.href = url; };
const names = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l.at(-1);

// /easyqa/: EasyQA sends people back to here
export async function back() {
  const main = $('main'), code = params.get('code'), state = params.get('state'), no = params.get('error'); history.replaceState(null, '', '/easyqa/');
  const b = sessionStorage.getItem('easyqa-back') || '', to = /^\/(?![\/\\])/.test(b) ? b : '/account/#easyqa'; sessionStorage.removeItem('easyqa-back');
  const say = (title, text, button) => put(main, html`<div class="narrow"><h1>${title}</h1><p>${text}</p><div class="row">${button}</div></div>`), go = html`<a class="button go" href="${to}">Go on</a>`;
  if (no) return say('EasyQA is not linked', 'You pressed Cancel there. Nothing was shared.', go); if (!code || !state) { location.replace('/account/'); return; }
  if (!me) return say('You are not signed in here', 'Sign in on this site and link EasyQA again.', html`<a class="button go" href="/signin/?next=/account/">Sign in</a>`);
  try { const r = await api('easyqa_finish', { p_code: code, p_state: state }); say('EasyQA is linked', html`Your account is linked with <b>${r.email}</b>. ${r.games.length ? names(r.games) + (r.games.length > 1 ? ' have projects' : ' has a project') + ' with the same name there and shows its numbers now.' : 'Now choose the project of your game, on the page of the game.'}`, go); }
  catch (e) { say('EasyQA is not linked', e.message, html`<button type="button" class="button go" data-do="again">Try again</button><a class="button" href="${to}">Back</a>`); act(main, { again: async () => { const { url } = await api('easyqa_start'); sessionStorage.setItem('easyqa-back', to); location.href = url; } }); }
}

// the part of the account page
export async function easyqaAccounts(el) {
  let l, games; try { [l, games] = await Promise.all([api('easyqa_accounts'), api('my_games')]); } catch (e) { if (e.status !== 404) oops(e); return; } if (!games.length && !l.length) return;   // for people who publish games
  const draw = () => put(el, html`<h2>EasyQA</h2>${l.length ? html`<ul class="people">${l.map(a => html`<li class="person"><div><b>${a.email}</b><small>${a.games.length ? names(a.games) : 'No game yet. Choose the project on the page of your game.'}${soon(a.expires_at) ? ' · Ends on ' + day(a.expires_at) + ', link it again' : ''}</small></div><div class="row"><button type="button" class="button" data-do="qaleave" data-id="${a.id}" data-mail="${a.email}">Unlink</button></div></li>`)}</ul><p class="dim">A game of a company can use another account. Link that one too, then choose the project on the page of the game.</p>` : html`<p>Link your account on easyqa.io and see the feedback, crashes and players of your games here. You confirm it there, and can make an account on the way.</p>`}<p class="row"><button type="button" class="button ${l.length ? '' : 'go'}" data-do="qalink">${l.length ? 'Link another account' : 'Link EasyQA'}</button></p>`);
  act(el, { qalink: leave, qaleave: async b => { if (!await question('Unlink ' + b.dataset.mail + '?', html`<p>Its numbers disappear from this site, and this site can no longer read from it. Your projects on EasyQA stay as they are. If a game signed you in to EasyQA, you end that there, under Account, Sessions.</p>`, 'Unlink', 'bad')) return; const r = await api('easyqa_leave', { p_account: +b.dataset.id }); l = await api('easyqa_accounts'); draw(); toast(r.told ? 'Unlinked.' : html`Unlinked here. EasyQA did not answer, so please also revoke “games.bilalguvenc.com” under ${out(APP + '/account/tokens', 'Access tokens', '')} there.`, r.told ? {} : { ms: 0, buttons: [['Close']] }); } });
  draw(); if (location.hash === '#easyqa') el.scrollIntoView();
}

const choose = async (slug, title) => {
  const { projects, missing } = await api('easyqa_projects'), many = new Set(projects.map(p => p.account)).size > 1;
  const gap = missing.length ? html`<p class="note">${names(missing)} did not answer. If that stays so, link it again.</p>` : '';
  if (!projects.length) { if (await question('No project found', html`${gap || html`<p>There is no project in your EasyQA account yet. Make one there, or link another account.</p>`}`, 'Link another account')) await leave(); return null; }
  const f = await question('Which project is ' + title + '?', html`<label>Project on EasyQA<select name="p">${projects.map((p, i) => html`<option value="${i}" ${p.name.toLowerCase() === title.toLowerCase() ? html`selected` : ''}>${p.name}${many ? ' (' + p.email + ')' : ''}</option>`)}</select></label>${gap}<p class="small dim">Not in the list? <a href="/account/#easyqa">Link another EasyQA account</a></p>`, 'Choose');
  if (!f) return null; const p = projects[+f.p]; return api('easyqa_pick', { p_slug: slug, p_account: p.account, p_project: p.id });
};

// the box on the page of a game
export async function easyqa(el, slug, title) {
  let s; try { s = await api('easyqa_get', { p_slug: slug }); } catch (e) { put(el, e.status === 404 ? '' : html`<p class="dim">${e.message}</p>`); return; } if (!s.linked && s.accounts === undefined) return;   // the database is older than this page
  const draw = () => {
    if (!s.linked) return put(el, html`<section class="qa"><header><h2>EasyQA</h2><span class="dim">Only you see this</span></header><p>See the feedback, crashes and players of ${title} here, and open its EasyQA project with one click.</p><div class="row">${s.accounts ? html`<button type="button" class="button go" data-do="qapick">Choose the project</button>` : html`<button type="button" class="button go" data-do="qalink">Link EasyQA</button>`}</div></section>`);
    const at = APP + '/projects/' + s.project, n = s.stats || {};
    const facts = [[num(n.reports), 'New feedback', '/feedback'], [num(n.crashes), 'Open crashes', '/crashes'], [num(n.sessions), 'Sessions, 7 days', '/analytics'], [num(n.players), 'Players, 7 days', '/analytics'], [typeof n.minutes === 'number' ? Math.round(n.minutes) + ' min' : null, 'Average session', '/analytics'], [typeof n.crash_free === 'number' ? (Math.floor(n.crash_free * 1000) / 10) + '%' : null, 'Without a crash', '/crashes']].filter(f => f[0] !== null);
    const again = html` <button type="button" class="quiet" data-do="qalink">Link it again</button>`;
    put(el, html`<section class="qa"><header><h2>EasyQA</h2><span class="dim">Only you see this</span></header>
      ${s.state === 'refused' ? html`<p class="note">EasyQA no longer accepts the link with ${s.account}. It was ended there or is a year old.${again}</p>` : s.state === 'closed' ? html`<p class="note">${s.account} can no longer open this project. Choose another one.</p>` : s.state === 'silent' ? html`<p class="note">EasyQA does not answer right now.${s.stats_at ? ' These are the last numbers.' : ''}</p>` : s.old ? html`<p class="note">${title} cannot sign you in to EasyQA yet, the link is too old for that.${again}</p>` : soon(s.expires_at) ? html`<p class="note">The link ends on ${day(s.expires_at)}.${again}</p>` : ''}
      ${facts.length ? html`<ul class="qan">${facts.map(([v, t, to]) => html`<li><a href="${at + to}" target="_blank" rel="noopener"><b>${v}</b><span>${t}</span></a></li>`)}</ul>` : ''}
      <div class="row">${out(at, 'Open ' + (s.name || 'the project') + ' on EasyQA', 'button go')}<button type="button" class="quiet" data-do="qapick">Another project</button><button type="button" class="quiet" data-do="qaoff">Remove from this game</button></div><p class="small dim">From ${s.account}. <a href="/account/#easyqa">Linked accounts</a></p></section>`);
  };
  if (!el.dataset.on) { el.dataset.on = '1'; act(el, { qalink: leave,
    qapick: async () => { const r = await choose(slug, title); if (r) { s = r; draw(); toast(title + ' shows the numbers of ' + r.name + '.'); } },
    qaoff: async () => { s = await api('easyqa_unlink', { p_slug: slug }); draw(); },
  }); }
  draw();
}
