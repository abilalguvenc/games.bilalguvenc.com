// The numbers of a game from easyqa.io, only for its owner. Every game has its own link, so each can belong to another EasyQA account.
import { day, html } from './html.js';
import { $, act, api, onForm, put, question, toast } from './core.js';

const APP = 'https://app.easyqa.io', out = (href, text, cls = 'button') => html`<a class="${cls}" href="${href}" target="_blank" rel="noopener">${text}</a>`;
const num = v => typeof v === 'number' ? v.toLocaleString('en') : null;

// asks for an account first, then for the token. Gives what the server says, or null
const link = (slug, title) => new Promise(done => {
  const d = document.createElement('dialog'); let r = null; document.body.append(d); d.onclose = () => { d.remove(); done(r); };
  const first = () => put(d, html`<div class="ask"><h2>Do you have an EasyQA account?</h2><p>Any account will do. It can have another email address than the one here, and every game can use a different one.</p><div class="row"><button type="button" class="button go" data-do="have">Yes, link it</button><button type="button" class="button" data-do="make">Create one</button><button type="button" class="button" data-do="no">Cancel</button></div></div>`);
  const second = fresh => { put(d, html`<form><h2>Link ${title}</h2><ol>${fresh ? html`<li>${out(APP + '/sign-up', 'Create your account', '')} and a project for the game. Then come back here.</li>` : ''}
    <li>Open ${out(APP + '/account/tokens', 'Access tokens', '')} on EasyQA${fresh ? '' : ', signed in with the account of this project'}, and press <b>New token</b>.</li><li>What it may do: <b>Choose scopes</b>, and tick <b>See projects</b>, <b>Read feedback</b>, <b>Read crashes</b> and <b>Read analytics</b>.</li><li>Projects: only the one of this game. Expires after: <b>365 days</b>, or you link it again sooner.</li><li>Copy the token and paste it here.</li></ol>
    <label>Access token<input name="token" type="password" autocomplete="off" spellcheck="false" placeholder="eqa_pat_" required></label><small>It can only read, and only this project. This site keeps it on its server, asks for the numbers with it and shows them to nobody but you.</small><p class="error" role="alert"></p><div class="row"><button class="button go">Link</button><button type="button" class="button" data-do="no">Cancel</button></div></form>`);
    onForm($('form', d), async f => { r = await api('easyqa_link', { p_slug: slug, p_token: f.token }); d.close(); }); $('input', d).focus(); };
  act(d, { have: () => second(false), make: () => { window.open(APP + '/sign-up', '_blank', 'noopener'); second(true); }, no: () => d.close() }); first(); d.showModal();
});

export async function easyqa(el, slug, title) {
  let s; try { s = await api('easyqa_get', { p_slug: slug }); } catch (e) { put(el, e.status === 404 ? '' : html`<p class="dim">${e.message}</p>`); return; }   // 404: the database does not know EasyQA yet
  const draw = () => {
    if (!s.linked) return put(el, html`<section class="qa"><header><h2>EasyQA</h2><span class="dim">Only you see this</span></header><p>See the feedback, crashes and players of ${title} here, and open its EasyQA project with one click.</p><div class="row"><button type="button" class="button" data-do="qalink">Link EasyQA</button></div></section>`);
    const at = APP + '/projects/' + s.project, n = s.stats || {}, soon = s.expires_at && new Date(s.expires_at) - Date.now() < 14 * 864e5;
    const facts = [[num(n.reports), 'New feedback', '/feedback'], [num(n.crashes), 'Open crashes', '/crashes'], [num(n.sessions), 'Sessions, 7 days', '/analytics'], [num(n.players), 'Players, 7 days', '/analytics'], [typeof n.minutes === 'number' ? Math.round(n.minutes) + ' min' : null, 'Average session', '/analytics'], [typeof n.crash_free === 'number' ? (Math.floor(n.crash_free * 1000) / 10) + '%' : null, 'Without a crash', '/crashes']].filter(f => f[0] !== null);
    put(el, html`<section class="qa"><header><h2>EasyQA</h2><span class="dim">Only you see this</span></header>
      ${s.state === 'refused' ? html`<p class="note">EasyQA no longer accepts the link. The token was removed or has expired. Link it again.</p>` : s.state === 'silent' ? html`<p class="note">EasyQA does not answer right now.${s.stats_at ? ' These are the last numbers.' : ''}</p>` : soon ? html`<p class="note">The token ends on ${day(s.expires_at)}. Link again with a new one before that.</p>` : ''}
      ${facts.length ? html`<ul class="qan">${facts.map(([v, t, to]) => html`<li><a href="${at + to}" target="_blank" rel="noopener"><b>${v}</b><span>${t}</span></a></li>`)}</ul>` : ''}
      <div class="row">${out(at, 'Open ' + (s.name || 'the project') + ' on EasyQA', 'button go')}<button type="button" class="quiet" data-do="qalink">Link another project</button><button type="button" class="quiet" data-do="qaoff">Unlink</button></div>${s.account ? html`<p class="small dim">Linked with ${s.account}. EasyQA asks you to sign in there if you are not.</p>` : ''}</section>`);
  };
  if (!el.dataset.on) { el.dataset.on = '1'; act(el, {
    qalink: async () => { const r = await link(slug, title); if (r) { s = r; draw(); toast(title + ' is linked with EasyQA.'); } },
    qaoff: async () => { if (!await question('Unlink EasyQA?', html`<p>The numbers disappear from this site. Your project on EasyQA stays as it is. You can also revoke the token there, under Access tokens.</p>`, 'Unlink', 'bad')) return; s = await api('easyqa_unlink', { p_slug: slug }); draw(); },
  }); }
  draw();
}
