#!/usr/bin/env node
// Puts a browser game on {{site}} and keeps it there. One file, needs only Node 18 or newer.
//   node games.mjs help
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CONFIG = '__CONFIG__';   // the address of the site, of its server, and the public key. Put in by the build
const DOCS = ['file', 'pictures', 'sdk', 'lobbies', 'achievements', 'hosting'], MARK = 'Build for {{host}}';
const HELP = [
  'node games.mjs setup               the docs into docs/games-site/, and a short note into AGENTS.md or CLAUDE.md',
  'node games.mjs update              the newest version of this file and of the docs',
  'node games.mjs login EMAIL         sends a code to this address. A new address gets an account',
  'node games.mjs code 123456         the code from the mail',
  'node games.mjs name USERNAME "Name"   how others see the person. Needed once',
  'node games.mjs whoami | logout',
  'node games.mjs check [ADDRESS]     what is wrong or missing here, and online if there is an address',
  'node games.mjs github NAME         makes a public repository and turns on GitHub Pages. Asks for --public first',
  'node games.mjs files [FOLDER]      writes files.json into the folder of the finished game, for the Windows app',
  'node games.mjs add [ADDRESS]       puts the game on the site, hidden. Prints its short name for the SDK',
  'node games.mjs publish [ADDRESS]   the same, and sends it to the review',
  'node games.mjs status              all games of this account',
].join('\n');

const say = (...a) => console.log(...a), stop = (text, code = 1) => { throw Object.assign(new Error(text), { plain: true, code }); };
const read = f => { try { return readFileSync(f, 'utf8'); } catch { return null; } };
const parse = t => JSON.parse(t.charCodeAt(0) === 0xfeff ? t.slice(1) : t);
const json = f => { const t = read(f); if (t === null) return null; try { return parse(t); } catch (e) { stop(f + ' cannot be read: ' + e.message); } };
const get = async (url, o = {}) => { try { return await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000), ...o }); } catch { return null; } };

// ---------- the account. The sign-in lies in the home folder, never in the project
const home = process.env.GAMES_HOME || path.join(os.homedir(), '.games-site'), sessionFile = path.join(home, 'session.json');
const load = () => { try { return JSON.parse(readFileSync(sessionFile, 'utf8')); } catch { return {}; } };
const save = s => { mkdirSync(home, { recursive: true, mode: 0o700 }); writeFileSync(sessionFile, JSON.stringify(s), { mode: 0o600 }); try { chmodSync(sessionFile, 0o600); } catch { /* Windows keeps the home folder private itself */ } };
const auth = async (at, body, token) => { const r = await get(CONFIG.api + '/auth/v1/' + at, { method: 'POST', headers: { apikey: CONFIG.key, 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }); if (!r) stop('The server does not answer. Check the internet connection.'); const b = await r.json().catch(() => ({})); return { ok: r.ok, status: r.status, body: b, why: b.msg || b.message || b.error_description || 'The server said ' + r.status + '.' }; };
const keep = b => save({ site: CONFIG.site, email: b.user && b.user.email, access: b.access_token, refresh: b.refresh_token, until: Date.now() + (b.expires_in - 60) * 1000 });
const token = async () => {
  const s = load(); if (!s.refresh || s.site !== CONFIG.site) stop('Nobody is signed in. Ask the person for their email address, then: node games.mjs login EMAIL');
  if (s.until > Date.now()) return s.access; const r = await auth('token?grant_type=refresh_token', { refresh_token: s.refresh });
  if (!r.ok) { if (r.status >= 500 || r.status === 429) stop(r.why); save({}); stop('The sign-in has ended. Sign in again: node games.mjs login EMAIL'); } keep(r.body); return r.body.access_token;
};
const api = async (fn, args = {}) => { const t = await token(), r = await get(CONFIG.api + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: CONFIG.key, 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify(args) }); if (!r) stop('The server does not answer. Check the internet connection.'); const b = await r.json().catch(() => null); if (!r.ok) stop((b && b.message) || 'The server said ' + r.status + '.'); return b; };
const person = async () => { const m = await api('me'); if (!m.named) stop('This account has no username yet. Ask the person which one they want, then: node games.mjs name USERNAME "Name"'); return m; };

async function login([mail]) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail || '')) stop('Which email address? node games.mjs login you@example.com');
  const r = await auth('otp', { email: mail, create_user: true }); if (!r.ok) stop(r.why); save({ ...load(), asked: mail });
  say('A code is on its way to ' + mail + '. It can be in the spam folder.\nAsk the person for it, or let them type it themselves: node games.mjs code 123456');
}
async function code([c]) {
  const s = load(); if (!s.asked) stop('First: node games.mjs login EMAIL'); if (!/^\d{6,10}$/.test(c || '')) stop('The code has only digits: node games.mjs code 123456');
  const r = await auth('verify', { type: 'email', email: s.asked, token: c }); if (!r.ok) stop(r.why + ' For a new code: node games.mjs login ' + s.asked);
  keep(r.body); const m = await api('me'); say('Signed in.' + (m.named ? ' The username is ' + m.username + '.' : '\nThis account is new. Ask the person which username they want: node games.mjs name USERNAME "Name"'));
}
async function name([user, ...rest]) {
  if (!/^[a-z0-9_]{3,20}$/i.test(user || '')) stop('A username has 3 to 20 letters, digits or _: node games.mjs name USERNAME "Name"');
  const old = await api('me'), m = await api('me_update', { p_name: rest.join(' ') || (old.named ? old.name : user), p_username: user, p_bio: old.bio || '', p_show_to: old.show_to }); say('The username is ' + m.username + ', the name is ' + m.name + '. Write "owner": "' + m.username + '" into games.json.');
}
async function whoami() { const m = await person(); say(m.username + ' (' + m.name + ')'); }
async function logout() { const s = load(); if (s.access) await auth('logout?scope=local', {}, s.access).catch(() => {}); rmSync(sessionFile, { force: true }); say('Signed out on this computer.'); }

// ---------- the docs
const fetchText = async at => { const r = await get(CONFIG.site + at); if (!r || !r.ok) stop(CONFIG.site + at + ' does not open.'); return r.text(); };
const NOTE = '<!-- games-site -->\n## {{host}}\nThis game belongs on {{site}}. What the site shows of it stands in games.json.\nThe docs are in docs/games-site/, read only the file you need: ' + DOCS.join(', ') + '.\nBefore a release: node games.mjs check\n<!-- /games-site -->';
async function setup() {
  mkdirSync('docs/games-site', { recursive: true }); for (const d of DOCS) writeFileSync('docs/games-site/' + d + '.md', await fetchText('/ai/' + d + '.md'));
  const claude = read('CLAUDE.md'), files = ['AGENTS.md', 'CLAUDE.md'].filter(f => existsSync(f)).filter((f, i, l) => !(f === 'CLAUDE.md' && l.length === 2 && claude.includes('AGENTS.md')));
  for (const f of files.length ? files : ['AGENTS.md']) { const t = read(f) || '', n = /<!-- games-site -->[\s\S]*?<!-- \/games-site -->/; writeFileSync(f, n.test(t) ? t.replace(n, () => NOTE) : (t.trimEnd() + '\n\n' + NOTE).trimStart() + '\n'); say(f + ' has a short note.'); }
  say('docs/games-site/ is ready: ' + DOCS.join(', ') + '. Read a file when you need it, not all at once.');
}
async function update() { const t = await fetchText('/games.mjs'); if (!t.startsWith('#!/usr/bin/env node')) stop('The site did not send the tool.'); writeFileSync(fileURLToPath(import.meta.url), t); say('games.mjs is the newest version.'); await setup(); }

// ---------- check
// the size of a picture, from its first bytes
const size = f => {
  const b = readFileSync(f); if (b.length < 30) return null;
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)]; if (b.toString('latin1', 0, 3) === 'GIF') return [b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') { const k = b.toString('latin1', 12, 16); if (k === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]; if (k === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
  if (b.readUInt16BE(0) === 0xffd8) for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m === 0xff) { i++; continue; } if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; if (m === 1 || (m >= 0xd0 && m <= 0xd8)) { i += 2; continue; } i += 2 + b.readUInt16BE(i + 2); }
  return null;
};
// also on Windows a path has to be written exactly like the file
const exact = f => { let at = '.'; for (const part of f.split('/')) { let l; try { l = readdirSync(at); } catch { return false; } if (!l.includes(part)) return false; at += '/' + part; } return true; };
const SKIP = new Set(['node_modules', '.git', '.next', '.svelte-kit', 'coverage', 'vendor', 'Library', 'Temp', 'games-site']);
const sources = (dir = '.', out = []) => { for (const e of readdirSync(dir, { withFileTypes: true })) { if (out.length > 4000) break; const p = path.join(dir, e.name); if (e.isDirectory()) { if (!SKIP.has(e.name)) sources(p, out); } else if (/\.(html?|[cm]?[jt]sx?|vue|svelte)$/i.test(e.name) && e.name !== 'games.mjs' && statSync(p).size < 3e6) out.push(p); } return out; };
const slugOf = t => { const from = 'çğıöşüÇĞİÖŞÜáàâäãéèêëíìîïóòôõúùûñß', to = 'cgiosucgiosuaaaaaeeeeiiiioooouuuns'; const s = [...t].map(c => { const i = from.indexOf(c); return i < 0 ? c : to[i] || ''; }).join('').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32).replace(/^-+|-+$/g, ''); return s.length < 3 ? ('game-' + s).replace(/-+$/, '') : s; };
const text = v => typeof v === 'string' ? v.trim() : '', PICTURE = /^[A-Za-z0-9_-][A-Za-z0-9._/-]{0,200}\.(webp|jpg|jpeg|png|gif|avif|svg)$/i;

// FIX = the site will not take the game, TODO = a feature or a picture is missing, TIP = could be better
function look(me) {
  const out = [], fix = t => out.push('FIX   ' + t), todo = t => out.push('TODO  ' + t), tip = t => out.push('TIP   ' + t), f = json('games.json');
  if (!f) { fix('games.json is missing. See docs/games-site/file.md'); return { out, f: null }; }
  if (!text(f.owner)) fix('owner: is missing. It is the username on the site, see node games.mjs whoami'); else if (me && text(f.owner).toLowerCase() !== me) fix('owner: is ' + f.owner + ', but ' + me + ' is signed in.');
  if (text(f.title).length < 2) fix('title: is missing.'); else if (text(f.title).length > 60) fix('title: is longer than 60 letters.');
  if (!text(f.tagline)) fix('tagline: is missing.'); else if (text(f.tagline).length > 160) fix('tagline: is longer than 160 letters.');
  const about = Array.isArray(f.description) ? f.description.join('\n') : text(f.description); if (about.trim().length < 40) fix('description: is missing or shorter than 40 letters.'); else if (about.length > 8000) fix('description: is longer than 8000 letters.'); else if (about.length < 300) tip('description: is short. Say what one does, how it feels, and how it is played.');
  const n = f.players || {}; if (!Number.isInteger(n.min) || !Number.isInteger(n.max) || n.min < 1 || n.max < n.min || n.max > 64) fix('players: write { "min": 1, "max": 4 }.');
  if (f.url !== undefined && !/^(https:\/\/|http:\/\/localhost(:\d+)?(\/|$))/.test(text(f.url))) fix('url: has to start with https://.'); if (/^http:/.test(text(f.url))) todo('url: localhost can be tested, but not published.');
  const pic = (key, p, need) => { const q = text(p).replace(/^(\.\/|\/)/, ''); if (!PICTURE.test(q) || q.includes('..')) { need(key + ': "' + p + '" is not the path of a picture, like docs/cover.jpg. Only letters, digits and . _ - / are possible.'); return null; } if (!exact(q)) { need(key + ': there is no file ' + q + '. Capital letters count.'); return null; } if (statSync(q).size > 1.5e6) tip(key + ': ' + q + ' has ' + (statSync(q).size / 1e6).toFixed(1) + ' MB. Under 0.5 MB it loads faster.'); return size(q); };
  if (!f.cover) fix('cover: is missing. See docs/games-site/pictures.md'); else { const s = pic('cover', f.cover, fix); if (s) { if (Math.abs(s[0] / s[1] - 16 / 9) > .03) todo('cover: is ' + s.join(' x ') + '. It has to be 16:9, like 1280 x 720.'); else if (s[0] < 1200) todo('cover: is only ' + s.join(' x ') + '. Make it 1280 x 720 or larger.'); } }
  if (!f.icon) todo('icon: is missing. A square picture, 256 x 256 or larger.'); else { const s = pic('icon', f.icon, todo); if (s && (Math.abs(s[0] / s[1] - 1) > .02 || s[0] < 128)) todo('icon: is ' + s.join(' x ') + '. It has to be square and at least 128 wide.'); }
  const shots = Array.isArray(f.screenshots) ? f.screenshots : []; if (shots.length < 3) todo('screenshots: ' + shots.length + ' of at least 3. Real pictures of the running game.'); if (shots.length > 10) tip('screenshots: only the first ten are shown.'); for (const x of shots) { const s = pic('screenshots', x, todo); if (s && s[0] < 1000) tip('screenshots: ' + x + ' is only ' + s.join(' x ') + '.'); }
  if (!Array.isArray(f.tags) || !f.tags.length) todo('tags: are missing. Up to eight words like "puzzle".'); if (!text(f.needs)) tip('needs: say what people need, like "Works on phones too."');

  // the code
  const all = sources().map(p => [p, (read(p) || '').replace(/(^|[\s;{}])\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '')]), has = r => all.some(([, t]) => r.test(t)), name = slugOf(text(f.title)); let game = null; for (const [, t] of all) { const m = /GamesSDK\s*\.\s*init\s*\(\s*\{[^}]*?\bgame\s*:\s*['"]([^'"]+)['"]/.exec(t); if (m) { game = m[1]; break; } }
  if (!has(/\/sdk\/v1\.js/) || !has(/GamesSDK/)) todo('SDK: is not in the game. See docs/games-site/sdk.md');
  else {
    if (!has(/\.on\(\s*['"]overlay['"]/)) todo("SDK: the game does not stop while the overlay is open: hub.on('overlay', ...)"); if (!has(/\.on\(\s*['"]mute['"]/)) todo("SDK: the site has no mute button for the game: hub.on('mute', ...). Leave it only if the game has no sound.");
    if (!has(/\bcanQuit\b/)) tip('SDK: the Windows app of the site can close the game. Show Quit in the menu when hub.canQuit, never on the web. See docs/games-site/sdk.md');
    if (n.max > 1) { if (!has(/\.host\(/)) todo('SDK: the game is for ' + n.max + ' players, but opens no lobby. See docs/games-site/lobbies.md. If they play on one computer, say so in "needs".'); else if (!has(/joinCode/)) todo('SDK: invitations do nothing yet: hub.joinCode. See docs/games-site/lobbies.md'); else if (!has(/\.on\(\s*['"]join['"]/)) tip("SDK: with hub.on('join', ...) people join a lobby without a restart."); }
  }
  const list = Array.isArray(f.achievements) ? f.achievements : [], keys = list.map(a => a && a.key), tick = String.fromCharCode(96); if (f.achievements !== undefined && !Array.isArray(f.achievements)) fix('achievements: has to be a list.'); if (!list.length) todo('achievements: there are none. See docs/games-site/achievements.md'); if (list.length > 60) fix('achievements: a game can have 60.');
  for (const a of list) { if (!a || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(a.key || '')) fix('achievements: "' + (a && a.key) + '" is no key. Small letters, digits and -.'); else { if (!text(a.name)) fix('achievements: ' + a.key + ' needs a name.'); if (!all.some(([, t]) => ["'", '"', tick].some(q => t.includes(q + a.key + q)))) todo('achievements: nothing in the code unlocks ' + a.key + '.'); } } if (new Set(keys).size !== keys.length) fix('achievements: a key is there twice.');
  for (const [p, t] of all) for (const m of t.matchAll(/\.unlock\(\s*['"]([^'"]+)['"]/g)) if (!keys.includes(m[1])) todo('achievements: ' + p + ' unlocks ' + m[1] + ', which is not in games.json.');
  return { out, f, name, game };
}

// owner/name for GitHub, or the folder of games.json on the web
const github = t => { const m = /^(?:git@github\.com:|(?:(?:https?|ssh):\/\/)?(?:[^@/]+@)?(?:www\.)?github\.com\/)([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(t) || /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/.exec(t); return m ? m[1] + '/' + m[2] : null; };
const folder = t => { let s = t.replace(/[?#].*$/, '').replace(/\/(index\.html?|games\.json)$/i, '/'); if (!/^https?:/.test(s)) s = 'https://' + s; return s.endsWith('/') ? s : s + '/'; };
const online = async at => { const g = github(at); if (!g) { const r = await get(folder(at) + 'games.json'); return r && r.ok ? r.text() : null; } const a = await get('https://github.com/' + g + '/commits/HEAD.atom'), c = a && a.ok && /Grit::Commit\/([0-9a-f]{40})/.exec(await a.text()); if (!c) return null; const r = await get('https://raw.githubusercontent.com/' + g + '/' + c[1] + '/games.json'); return r && r.ok ? r.text() : null; };
const same = (a, b) => { try { return JSON.stringify(parse(a)) === JSON.stringify(parse(b)); } catch { return false; } };
const run = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', ...o }); return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || (r.error && r.error.message) || '').trim(), there: !r.error }; };
const git = (args, o) => run('git', args, o);
const places = (given, f) => given ? [given] : [github(git(['remote', 'get-url', 'origin']).out), /^https:/.test(text(f && f.url)) ? f.url : null].filter(Boolean);
async function where(given, f) {
  const l = places(given, f); if (!l.length) stop('Where is the game? node games.mjs publish ADDRESS, with https://github.com/you/your-game or the address of the page. If it is nowhere yet, see docs/games-site/hosting.md');
  const mine = read('games.json'); let old = null; for (const p of l) { const t = await online(p); if (t === null) continue; if (!mine || same(t, mine)) return p; old = p; }
  if (old) stop('The games.json at ' + old + ' is not the one in this folder. Push or upload first, then try again.'); return l[0];   // the site looks itself and says what is wrong
}
async function check([given]) {
  const s = load(); let me = null; if (s.refresh) try { me = (await api('me')).username; } catch { /* the check works without an account */ }
  const { out, f, name, game } = look(me); if (game && game !== name && !new RegExp('^' + name + '-\\d+$').test(game)) out.push("TODO  SDK: the code says { game: '" + game + "' }, but the short name is probably " + name + '. "status" shows it for a game that is on the site.');
  if (given && f) {
    const t = await online(given); if (t === null) out.push('FIX   online: there is no games.json at ' + given); else if (!same(t, read('games.json'))) out.push('FIX   online: the games.json there is older than the one here. Push or upload it.');
    const page = text(f.url) || (github(given) ? 'https://' + github(given).split('/')[0].toLowerCase() + '.github.io/' + github(given).split('/')[1] + '/' : folder(given)), r = await get(page); if (!r || !r.ok) out.push('FIX   online: ' + page + ' does not open.');
    else if (r.headers.get('x-frame-options') || (/frame-ancestors/i.test(r.headers.get('content-security-policy') || '') && !r.headers.get('content-security-policy').includes(new URL(CONFIG.site).host))) out.push('FIX   online: ' + page + ' forbids other sites to show it. Remove X-Frame-Options, or allow ' + CONFIG.site + ' in frame-ancestors.');
    if (!github(given)) for (const p of [f.cover, f.icon, ...(Array.isArray(f.screenshots) ? f.screenshots : [])].filter(x => text(x))) { const q = await get(folder(given) + p.replace(/^(\.\/|\/)/, ''), { method: 'HEAD' }); if (!q || !q.ok || /text\/html/.test(q.headers.get('content-type') || '')) out.push('FIX   online: the picture ' + p + ' is not there.'); }
  }
  say(out.length ? out.join('\n') : 'Everything is there.'); if (f && !game) say('The short name for the SDK will probably be ' + name + '. "add" says it for sure.');
  if (out.some(l => l.startsWith('FIX'))) process.exitCode = 1;
}

// ---------- files.json: what belongs to the game. With it the Windows app loads everything at once, and later only what has changed
const listFiles = dir => {
  const out = {}, walk = at => { for (const e of readdirSync(path.join(dir, at), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) { const p = at + e.name; if (e.name.startsWith('.') || e.name === 'node_modules' || ['files.json', 'games.mjs'].includes(p)) continue; if (e.isDirectory()) walk(p + '/'); else if (e.isFile()) { const b = readFileSync(path.join(dir, p)); out[p] = { hash: createHash('sha256').update(b).digest('hex'), size: b.length }; } } }; walk('');
  writeFileSync(path.join(dir, 'files.json'), JSON.stringify({ files: out }) + '\n'); return Object.keys(out).length;
};
async function files([dir = '.']) { if (!existsSync(path.join(dir, 'index.html'))) stop('There is no index.html in ' + dir + '. Name the folder of the finished game: node games.mjs files dist'); say(path.join(dir, 'files.json') + ' names ' + listFiles(dir) + ' files. Upload it with the game, and write it again after every change.'); }

// ---------- on the site
const STATES = { draft: 'is hidden, only the owner sees it', pending: 'waits for its review. A person looks at every new game', published: 'is on the site', hidden: 'was taken down' };
const show = (g, game) => {
  say(g.title + ' ' + STATES[g.status] + '.' + (g.note ? ' Note: ' + g.note : '') + '\n  Page:  ' + CONFIG.site + '/game/' + g.slug + '/\n  Play:  ' + CONFIG.site + '/play/?g=' + g.slug + '\n  Short name for the SDK: ' + g.slug);
  for (const p of g.problems || []) say('FIX   ' + p); for (const p of g.hints || []) say('TODO  ' + p); if (game && game !== g.slug) say("TODO  The code says GamesSDK.init({ game: '" + game + "' }), but the short name is " + g.slug + '. Change the code.');
};
async function put(given) {
  const m = await person(), { out, f, game } = look(m.username), bad = out.filter(l => l.startsWith('FIX')); if (bad.length) stop(bad.join('\n')); let g = await api('game_add', { p_repo: await where(given, f) });
  if ((g.problems || []).some(p => p.includes('does not open'))) { await new Promise(ok => setTimeout(ok, 3000)); g = await api('game_refresh', { p_slug: g.slug }); }   // the first call to a new address is sometimes too slow
  return { g, game, left: out.filter(l => l.startsWith('TODO')) };
}
async function add([given]) { const { g, game } = await put(given); show(g, game); if ((g.problems || []).length) process.exitCode = 1; }
async function publish([given]) {
  let { g, game, left } = await put(given); if ((g.problems || []).length) { show(g, game); stop('It cannot be published yet.'); }
  if (g.status === 'draft') g = await api('game_show', { p_slug: g.slug, p_on: true }); show(g, game); for (const l of left) say(l);
}
async function status() { await person(); const l = await api('my_games'); if (!l.length) say('No games yet.'); for (const g of l) show(g); }

// ---------- GitHub, with its own tool gh
const GH = process.env.GAMES_GH ? JSON.parse(process.env.GAMES_GH) : ['gh', ...(process.platform === 'win32' ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe')] : [])].filter(c => run(c, ['--version']).there).slice(0, 1);
const gh = (args, o) => run(GH[0], [...GH.slice(1), ...args], o);
const SECRET = /(^|\/)(\.env(\.(?!example$|sample$)[^/]*)?|[^/]*\.(pem|key|p12|pfx|keystore|jks)|id_(rsa|ed25519|ecdsa)|[^/]*(credentials|service-account)[^/]*\.json|\.npmrc)$/i;
const must = (r, what) => { if (!r.ok) stop(what + '\n' + (r.err || r.out)); return r.out; };
async function githubPages(args) {
  const flag = f => args.includes(f), value = f => { const i = args.indexOf(f); return i < 0 ? null : args[i + 1]; }, f = json('games.json'), dir = value('--folder'), only = flag('--only-build'), name = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--folder') || slugOf(text(f && f.title) || path.basename(process.cwd()));
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(name)) stop('A repository has a name of letters, digits and . _ -'); if (!f) stop('First write games.json, see docs/games-site/file.md'); if (!git(['--version']).there) stop('git is missing: https://git-scm.com/downloads'); if (only && !dir) stop('--only-build needs --folder, the folder with the finished game, like --folder dist'); if (dir && !existsSync(path.join(dir, 'index.html'))) stop('There is no index.html in ' + dir + '. Build the game first.'); if (!dir && !existsSync('index.html')) stop('There is no index.html in the main folder. If the game is built, name the folder: --folder dist');
  if (!GH.length) {
    const how = process.platform === 'win32' ? ['winget', 'install', '--id', 'GitHub.cli', '-e', '--accept-source-agreements', '--accept-package-agreements'] : process.platform === 'darwin' ? ['brew', 'install', 'gh'] : null; if (!how) stop('The tool gh is missing. How to install it: https://github.com/cli/cli#installation');
    if (!flag('--install')) stop('The tool gh of GitHub is missing. Ask the person if it may be installed, then add --install. It runs: ' + how.join(' '), 2); say('Installing gh'); if (spawnSync(how[0], how.slice(1), { stdio: 'inherit' }).status !== 0) stop('gh could not be installed. By hand: https://cli.github.com'); say('gh is installed. Run the same command again.'); return;
  }
  if (!flag('--public')) stop('Everybody on the internet will be able to read ' + (only ? 'the finished game in ' + dir + ', games.json and the pictures, in a new repository ' + name + '. The source stays private.' : 'ALL files of this project, also the older versions in git' + (dir ? ', and the finished game in ' + dir : '') + '.\nTo show only the finished game: --folder dist --only-build') + '\nAsk the person. If they agree, run it again with --public.', 2);
  if (!gh(['auth', 'status', '--hostname', 'github.com']).ok) { say('The person has to sign in to GitHub now: open the address below, type the code and allow it. No account yet? https://github.com/signup'); if (spawnSync(GH[0], [...GH.slice(1), 'auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'], { stdio: ['ignore', 'inherit', 'inherit'] }).status !== 0) stop('The sign-in to GitHub did not work. The person can do it themselves in a terminal: gh auth login'); }
  const who = JSON.parse(must(gh(['api', 'user']), 'GitHub does not say who is signed in.')), mail = who.id + '+' + who.login + '@users.noreply.github.com', helper = ['-c', 'credential.helper=', '-c', 'credential.helper=!' + GH.map(x => '"' + x.replace(/\\/g, '/') + '"').join(' ') + ' auth git-credential'], remoteOf = r => process.env.GAMES_REMOTE ? process.env.GAMES_REMOTE + '/' + r + '.git' : 'https://github.com/' + r + '.git';
  const seen = r => { const v = gh(['repo', 'view', r, '--json', 'visibility']); return v.ok ? JSON.parse(v.out).visibility.toUpperCase() : null; };
  // a folder becomes a branch of its own. Only a branch that this tool has made is ever replaced
  const send = (from, repo, branch) => {
    const url = remoteOf(repo), there = must(git([...helper, 'ls-remote', '--heads', url, branch]), 'The repository cannot be read.'), t = mkdtempSync(path.join(os.tmpdir(), 'games-')); try {
      const g = (...a) => must(git([...helper, ...a], { cwd: t }), 'git ' + a[0] + ' did not work.'); g('init', '-q'); g('checkout', '-q', '-b', branch); if (there) { g('fetch', '-q', '--depth', '1', url, branch); if (!g('log', '-1', '--format=%s', 'FETCH_HEAD').startsWith(MARK)) stop('The branch ' + branch + ' of ' + repo + ' has something else in it. Choose another name.'); }
      cpSync(from, t, { recursive: true, filter: s => path.basename(s) !== '.git' && path.basename(s) !== 'node_modules' }); listFiles(t); if (only) for (const p of ['games.json', f.cover, f.icon, ...(Array.isArray(f.screenshots) ? f.screenshots : [])].filter(x => text(x)).map(x => x.replace(/^(\.\/|\/)/, ''))) { if (p.includes('..') || !existsSync(p)) stop('There is no file ' + p + '.'); cpSync(p, path.join(t, p)); } writeFileSync(path.join(t, '.nojekyll'), '');
      g('-c', 'core.autocrlf=false', 'add', '-A'); const bad = g('ls-files').split('\n').filter(p => SECRET.test(p)); if (bad.length) stop('These files look secret and must not be public: ' + bad.join(', ')); g('-c', 'user.name=' + who.login, '-c', 'user.email=' + mail, 'commit', '-q', '-m', MARK); g('push', '-q', '--force', url, branch);
    } finally { rmSync(t, { recursive: true, force: true }); } };
  let repo = who.login + '/' + name, branch = 'main';
  if (only) { const v = seen(repo); if (v && v !== 'PUBLIC') stop(repo + ' exists and is private. Choose another name.'); if (!v) must(gh(['repo', 'create', repo, '--public']), 'The repository could not be made.'); send(dir, repo, 'main'); }
  else {
    const top = git(['rev-parse', '--show-toplevel']), fresh = !top.ok; if (top.ok && git(['rev-parse', '--show-prefix']).out) stop('This folder is a part of the repository ' + top.out + '. Go there, or use --folder with --only-build.');
    if (fresh) { must(git(['init', '-q']), 'git init did not work.'); git(['checkout', '-q', '-b', 'main']); if (!existsSync('.nojekyll')) writeFileSync('.nojekyll', ''); if (existsSync('node_modules') && !/node_modules/.test(read('.gitignore') || '')) writeFileSync('.gitignore', ((read('.gitignore') || '').trimEnd() + '\nnode_modules/\n').trimStart()); }
    const files = [...new Set((git(['ls-files']).out + '\n' + git(['ls-files', '-o', '--exclude-standard']).out).split('\n'))], bad = files.filter(p => SECRET.test(p)); if (bad.length) stop('These files look secret and must not be public: ' + bad.join(', ') + '. Put them into .gitignore. If they are in git already, use --folder with --only-build.');
    if (!git(['config', 'user.email']).out) { git(['config', 'user.name', who.login]); git(['config', 'user.email', mail]); }
    if (!git(['rev-parse', '--verify', 'HEAD']).ok) { must(git(['add', '-A']), 'git add did not work.'); must(git(['commit', '-q', '-m', 'First version']), 'git commit did not work.'); } else if (git(['status', '--porcelain']).out) stop('There are changes that are not committed. Commit them first.');
    branch = git(['branch', '--show-current']).out || 'main'; const origin = git(['remote', 'get-url', 'origin']); if (origin.ok) { repo = github(origin.out); if (!repo) stop('This project lives at ' + origin.out + '. The site can read games.json from the page of the game instead, see docs/games-site/hosting.md. Or use --folder with --only-build.'); if (seen(repo) !== 'PUBLIC') stop(repo + ' is private. To show only the finished game: --folder dist --only-build'); must(git([...helper, 'push', '-q', 'origin', 'HEAD:' + branch]), 'The push did not work.'); }
    else { if (seen(repo)) stop(repo + ' exists already. Choose another name.'); must(gh(['repo', 'create', repo, '--public']), 'The repository could not be made.'); must(git(['remote', 'add', 'origin', remoteOf(repo)]), 'git remote did not work.'); must(git([...helper, 'push', '-q', '-u', 'origin', 'HEAD:' + branch]), 'The push did not work.'); }
    if (dir) { send(dir, repo, 'gh-pages'); branch = 'gh-pages'; }
  }
  const body = { input: JSON.stringify({ build_type: 'legacy', source: { branch, path: '/' } }) }, at = 'repos/' + repo + '/pages', old = gh(['api', at]);
  if (!old.ok) must(gh(['api', '-X', 'POST', at, '--input', '-'], body), 'GitHub Pages could not be turned on.'); else { const p = JSON.parse(old.out); if (p.build_type === 'workflow') say('GitHub Pages is built by a workflow of this repository, so it stays as it is.'); else if (!p.source || p.source.branch !== branch) stop('GitHub Pages of ' + repo + ' shows the branch ' + (p.source && p.source.branch) + ' already. Change it under Settings, Pages, if that is right.'); }
  const url = JSON.parse(must(gh(['api', at]), 'GitHub Pages does not answer.')).html_url; say('https://github.com/' + repo + '\nWaiting for ' + url + '. The first time takes some minutes.');
  if (!process.env.GAMES_GH) { const end = Date.now() + 480000; for (;;) { const r = await get(url); if (r && r.ok) break; if (Date.now() > end) stop('The page does not open yet. Look at https://github.com/' + repo + '/settings/pages and try again later.'); await new Promise(ok => setTimeout(ok, 8000)); } }
  say('The game is online: ' + url + '\nNext: node games.mjs publish ' + repo);
}

const DO = { setup, update, login, code, name, whoami, logout, check, files, github: githubPages, add, publish, status }, [cmd, ...rest] = process.argv.slice(2);
try { if (!cmd || /^(-h|--help|help)$/.test(cmd)) say(HELP); else if (!Object.hasOwn(DO, cmd)) stop('There is no command ' + cmd + '.\n\n' + HELP); else await DO[cmd](rest); } catch (e) { console.error(e.plain ? e.message : e); process.exitCode = Number.isInteger(e.code) ? e.code : 1; }
