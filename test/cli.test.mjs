// The command line tool from the first line to the review, with a site, a database and a GitHub that only exist here.   npm test
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createBackend, github, website } from '../tools/local-backend.mjs';
import { aiFiles, root } from '../tools/site.mjs';

const B = await createBackend({ internet: null }), tmp = mkdtempSync(path.join(os.tmpdir(), 'games-test-')); let files;
const server = createServer(async (req, res) => { if (await B.handle(req, res)) return; const t = files[req.url]; res.writeHead(t ? 200 : 404); res.end(t); }); await new Promise(ok => server.listen(0, '127.0.0.1', ok)); const site = 'http://127.0.0.1:' + server.address().port;
files = aiFiles({ site: { url: site }, supabase: { url: site, key: 'local' } }); after(async () => { server.close(); server.closeAllConnections(); await B.close(); rmSync(tmp, { recursive: true, force: true }); });
const env = { ...process.env, GAMES_HOME: path.join(tmp, 'home'), GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GAMES_GH: JSON.stringify([process.execPath, path.join(tmp, 'gh.mjs')]), GAMES_REMOTE: path.join(tmp, 'hub').replace(/\\/g, '/') }; writeFileSync(env.GIT_CONFIG_GLOBAL, '');
const at = dir => (...args) => new Promise(ok => { const p = spawn(process.execPath, ['games.mjs', ...args], { cwd: dir, env }); let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', code => ok({ code, out })); });
const project = (name, more = {}) => { const d = path.join(tmp, name); mkdirSync(d); writeFileSync(path.join(d, 'games.mjs'), files['/games.mjs']); for (const [f, t] of Object.entries(more)) { mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); writeFileSync(path.join(d, f), t); } return d; };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, env, encoding: 'utf8' }).trim();
// a PNG of this size, as far as anybody looks
const png = (w, h) => { const b = Buffer.alloc(64); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const FILE = { owner: 'mia', title: 'Dot Chase', tagline: 'Dots that chase each other.', description: 'You are a dot. Eat the small dots and run from the large ones.', cover: 'docs/cover.png', icon: 'docs/icon.png', screenshots: ['docs/1.png', 'docs/2.png', 'docs/3.png'], tags: ['arcade'], needs: 'A keyboard.', players: { min: 1, max: 4 }, achievements: [{ key: 'first-dot', name: 'First dot', about: 'Eat a dot.' }] };
const PICS = { 'docs/cover.png': png(1280, 720), 'docs/icon.png': png(512, 512), 'docs/1.png': png(1280, 720), 'docs/2.png': png(1280, 720), 'docs/3.png': png(1280, 720) }, starter = readFileSync(path.join(root, 'examples/starter/index.html'), 'utf8');
const dir = project('dot-chase', { 'index.html': '<h1>Dots</h1>', 'CLAUDE.md': '# Rules\nBe nice.\n' }), run = at(dir);

test('the guide and the docs are filled in', () => { assert.deepEqual(Object.keys(files).sort(), ['/ai.md', '/ai/achievements.md', '/ai/file.md', '/ai/hosting.md', '/ai/lobbies.md', '/ai/pictures.md', '/ai/sdk.md', '/games.mjs']); for (const [f, t] of Object.entries(files)) { assert.ok(!/\{\{|__CONFIG__/.test(t), f); if (f.endsWith('.md')) assert.ok(t.length < 4000, f + ' stays short'); } });

test('setup writes the docs and one short note', async () => {
  for (let i = 0; i < 2; i++) { const r = await run('setup'); assert.equal(r.code, 0, r.out); } const t = readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'); assert.match(t, /^# Rules\nBe nice\.\n/); assert.equal(t.split('docs/games-site/').length, 2, 'once'); assert.ok(!existsSync(path.join(dir, 'AGENTS.md'))); assert.ok(existsSync(path.join(dir, 'docs/games-site/sdk.md')));
});

test('an account with nothing but the mail', async () => {
  assert.equal((await run('status')).code, 1); assert.equal((await run('login', 'nobody')).code, 1); assert.equal((await run('login', 'mia@example.test')).code, 0); assert.match((await run('code', '000')).out, /only digits/);
  const c = B.codes.get('mia@example.test'), wrong = await run('code', c === '111111' ? '222222' : '111111'); assert.equal(wrong.code, 1); assert.match(wrong.out, /expired or is invalid/); const r = await run('code', c); assert.match(r.out, /This account is new/); assert.ok(!r.out.includes('eyJ')); assert.match((await run('whoami')).out, /no username yet/);
  assert.match((await run('name', 'Mia', 'Mia', 'M.')).out, /"owner": "mia"/); assert.equal((await run('whoami')).out.trim(), 'mia (Mia M.)');
  const f = path.join(env.GAMES_HOME, 'session.json'), s = JSON.parse(readFileSync(f, 'utf8')); writeFileSync(f, JSON.stringify({ ...s, until: 0 })); assert.equal((await run('whoami')).code, 0, 'a new token when the old one is over'); assert.notEqual(JSON.parse(readFileSync(f, 'utf8')).refresh, s.refresh); assert.equal(git(dir, 'init', '-q'), ''); assert.ok(!git(dir, 'status', '--porcelain', '-uall').includes('session'));  rmSync(path.join(dir, '.git'), { recursive: true });
});

test('check says what is missing until nothing is', async () => {
  assert.match((await run('check')).out, /games\.json is missing/); writeFileSync(path.join(dir, 'games.json'), JSON.stringify({ title: 'Dot Chase', owner: 'bob', cover: 'docs/Cover.png', players: { min: 1, max: 4 }, achievements: [{ key: 'first-dot', name: 'First dot' }] })); mkdirSync(path.join(dir, 'docs'), { recursive: true }); for (const [f, b] of Object.entries(PICS)) writeFileSync(path.join(dir, f), b); writeFileSync(path.join(dir, 'docs/cover.png'), png(1000, 1000));
  let r = await run('check'); assert.equal(r.code, 1); for (const t of ['owner: is bob', 'tagline: is missing', 'description: is missing', 'no file docs/Cover.png', 'TODO  icon', 'TODO  screenshots: 0', 'TODO  SDK: is not in the game', 'nothing in the code unlocks first-dot', 'probably be dot-chase']) assert.ok(r.out.includes(t), t + '\n' + r.out);
  writeFileSync(path.join(dir, 'games.json'), JSON.stringify(FILE)); assert.match((await run('check')).out, /cover: is 1000 x 1000/); writeFileSync(path.join(dir, 'docs/cover.png'), PICS['docs/cover.png']); writeFileSync(path.join(dir, 'index.html'), starter); r = await run('check'); assert.equal(r.code, 0, r.out); assert.deepEqual(r.out.match(/TODO.*/g).map(t => t.slice(0, 40)), ['TODO  SDK: the site has no mute button f', "TODO  SDK: the code says { game: 'starte"], 'the starter has no sound, a comment does not count');
  assert.ok(!r.out.includes('canQuit'), 'the starter has a Quit for the Windows app'); writeFileSync(path.join(dir, 'index.html'), starter.replace(/^.*hub\.canQuit.*$/m, '// hub.canQuit')); r = await run('check'); assert.equal(r.code, 0, 'only a tip'); assert.match(r.out, /^TIP   SDK: the Windows app [^\n]*hub\.canQuit, never on the web/m); writeFileSync(path.join(dir, 'index.html'), starter);
});

test('GitHub: asks first, then makes the repository and the page', async () => {
  mkdirSync(path.join(tmp, 'hub')); writeFileSync(path.join(tmp, 'gh.mjs'), "import { execFileSync } from 'node:child_process'; import { existsSync, readFileSync, writeFileSync } from 'node:fs'; const hub = process.env.GAMES_REMOTE, a = process.argv.slice(2), j = a.join(' '), out = v => console.log(JSON.stringify(v)), repo = r => hub + '/' + r + '.git', pages = r => hub + '/' + r.replace('/', '_') + '.json'; let m;\n" +
    "if (a[0] === '--version' || j.startsWith('auth status')) process.exit(0); if (j === 'api user') out({ login: 'mia-dev', id: 7 }); else if (j.startsWith('repo view')) { if (!existsSync(repo(a[2]))) process.exit(1); out({ visibility: a[2].includes('secret') ? 'PRIVATE' : 'PUBLIC' }); } else if (j.startsWith('repo create')) { if (!a.includes('--public')) process.exit(1); execFileSync('git', ['init', '-q', '--bare', repo(a[2])]); }\n" +
    "else if (m = /^api -X POST repos\\/(.+)\\/pages/.exec(j)) { writeFileSync(pages(m[1]), JSON.stringify({ ...JSON.parse(readFileSync(0, 'utf8')), html_url: 'https://mia-dev.github.io/' + m[1].split('/')[1] + '/' })); } else if (m = /^api repos\\/(.+)\\/pages$/.exec(j)) { if (!existsSync(pages(m[1]))) process.exit(1); process.stdout.write(readFileSync(pages(m[1]))); } else process.exit(9);\n");
  let r = await run('github', 'dot-chase'); assert.equal(r.code, 2); assert.match(r.out, /ALL files[\s\S]*Ask the person/); assert.ok(!existsSync(path.join(tmp, 'hub/mia-dev')));
  writeFileSync(path.join(dir, '.env'), 'KEY=1'); r = await run('github', 'dot-chase', '--public'); assert.equal(r.code, 1); assert.match(r.out, /look secret[^\n]*\.env/); assert.ok(!existsSync(path.join(tmp, 'hub/mia-dev'))); writeFileSync(path.join(dir, '.gitignore'), '.env\n');
  r = await run('github', 'dot-chase', '--public'); assert.equal(r.code, 0, r.out); assert.match(r.out, /https:\/\/mia-dev\.github\.io\/dot-chase\//); const bare = path.join(tmp, 'hub/mia-dev/dot-chase.git'), there = git(bare, 'ls-tree', '-r', '--name-only', 'main').split('\n'); assert.ok(there.includes('games.json') && there.includes('index.html') && !there.includes('.env')); assert.equal(git(bare, 'log', '-1', '--format=%ae', 'main'), '7+mia-dev@users.noreply.github.com');
});

test('only the finished game: the source stays here', async () => {
  const d = project('closed', { 'games.json': JSON.stringify(FILE), 'src/secret-idea.js': 'x', 'dist/index.html': starter, ...PICS }), go = at(d); assert.match((await go('github', 'closed-build', '--folder', 'dist', '--only-build')).out, /source stays private/); const bare = path.join(tmp, 'hub/mia-dev/closed-build.git'), list = () => git(bare, 'ls-tree', '-r', '--name-only', 'main').split('\n').sort();
  for (let i = 0; i < 2; i++) { const r = await go('github', 'closed-build', '--folder', 'dist', '--only-build', '--public'); assert.equal(r.code, 0, r.out); assert.deepEqual(list(), ['.nojekyll', 'files.json', 'games.json', 'index.html', ...Object.keys(PICS)].sort()); } assert.deepEqual(Object.keys(JSON.parse(git(bare, 'show', 'main:files.json')).files), ['index.html']); assert.ok(!existsSync(path.join(d, '.git')));
  const r = await go('github', 'dot-chase', '--folder', 'dist', '--only-build', '--public'); assert.equal(r.code, 1); assert.match(r.out, /something else in it/, 'never over the work of somebody'); assert.match(git(path.join(tmp, 'hub/mia-dev/dot-chase.git'), 'log', '-1', '--format=%s', 'main'), /First version/);
});

test('publish: on the site, and it waits for a person', async () => {
  const there = Object.fromEntries(['docs/cover.png', 'docs/icon.png', ...FILE.screenshots].map(f => [f, true])), R = 'mia-dev/dot-chase-test-only'; await github(B.db, R, { 'games.json': FILE, ...there }, { pages: ['https://mia-dev.github.io/dot-chase-test-only/'] });
  let r = await run('add', R); assert.equal(r.code, 0, r.out); assert.match(r.out, /is hidden/); assert.match(r.out, /Short name for the SDK: dot-chase\n/); assert.match(r.out, /The code says GamesSDK\.init\(\{ game: 'starter' \}\)/); writeFileSync(path.join(dir, 'index.html'), starter.replaceAll("'starter'", "'dot-chase'"));
  r = await run('publish', R); assert.equal(r.code, 0, r.out); assert.match(r.out, /waits for its review/); assert.ok(!/FIX|The code says/.test(r.out), r.out); assert.match((await run('status')).out, /Dot Chase waits/);
  const web = 'https://dots.example.test-only.example/'; await website(B.db, web, { 'games.json': { ...FILE, title: 'Dots Two' }, ...there }); r = await run('publish', web); assert.equal(r.code, 0, r.out); assert.match(r.out, /Dots Two waits/);
  assert.equal((await run('logout')).code, 0); assert.equal((await run('status')).code, 1);
});
