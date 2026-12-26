// The whole site on your own computer, with its own database. No Supabase needed.   npm run dev
//   http://localhost:8420  the site. Sign in with any email address: no mail is sent, the code stands here in the terminal
//   http://localhost:8421  the starter game from examples/starter
// The first account becomes the admin. Delete the folder .local to begin again.
import { createServer } from 'node:http';
import { createReadStream, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { FONTS, aiFiles, appJs, readConfig, root, sdkJs, styleCss } from './site.mjs';
import { createBackend, mirror } from './local-backend.mjs';
import { catalog } from './setup-sql.mjs';
import { makePages } from './pages.mjs';

const port = +(process.env.PORT || 8420), gamePort = port + 1, home = 'http://localhost:' + port, dir = process.env.DATA === 'memory' ? null : path.join(root, '.local', 'db'); if (dir) mkdirSync(path.dirname(dir), { recursive: true });
// Windows lets two servers share a port, and then the browser talks to the wrong one
for (const p of [port, gamePort]) if (await fetch('http://localhost:' + p, { signal: AbortSignal.timeout(1500) }).then(() => true, e => e.name === 'TimeoutError')) { console.error('Something else runs on port ' + p + ' already. Choose another one: PORT=9000 npm run dev'); process.exit(1); }
const B = await createBackend({ dir, internet: async db => { for (const g of catalog()) await mirror(db, g.repo); } }), config = readConfig(); config.supabase = { url: home, key: 'local' }; config.site.url = home;
await B.db.exec("insert into app.games (slug, developer, title, tagline, about, url, tags, min_players, max_players, status, published_at) values ('starter', 'example', 'Starter', 'Dots that chase each other. The example for the SDK.', 'Only here on your computer. The code is in examples/starter.', 'http://localhost:" + gamePort + "/', array['example'], 1, 4, 'published', now()) on conflict (slug) do update set url = excluded.url; insert into app.achievements (game_id, key, name, about) select id, 'first-dot', 'First dot', 'Eat a dot.' from app.games where slug = 'starter' on conflict do nothing");
if (process.env.LASTPOST_URL) await B.db.query("update app.games set url = $1 where slug = 'last-post'", [process.env.LASTPOST_URL]);

const TYPES = { '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.ts': 'text/plain', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const file = (req, res, base, at) => { const p = path.join(base, path.normalize(decodeURIComponent(at))); if (!p.startsWith(base)) return false; let s; try { s = statSync(p); } catch { return false; } if (!s.isFile()) return false; const type = TYPES[path.extname(p)] || 'application/octet-stream', m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); if (m) { const a = +m[1], b = m[2] ? +m[2] : s.size - 1; res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': 'bytes ' + a + '-' + b + '/' + s.size, 'content-length': b - a + 1 }); createReadStream(p, { start: a, end: b }).pipe(res); } else { res.writeHead(200, { 'content-type': type, 'content-length': s.size, 'accept-ranges': 'bytes' }); createReadStream(p).pipe(res); } return true; };
const text = (res, type, body, status = 200) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'access-control-allow-origin': '*' }); res.end(body); };

createServer(async (req, res) => {
  try {
    if (await B.handle(req, res)) { if (/^\/auth\/v1\/(signup|verify)/.test(req.url)) await firstIsAdmin(); return; } const at = new URL(req.url, home).pathname;
    if (at === '/app.js') return text(res, TYPES['.js'], await appJs(config, false)); if (at === '/style.css') return text(res, TYPES['.css'], styleCss()); if (at === '/sdk/v1.js') return text(res, TYPES['.js'], sdkJs(config));
    if (at === '/desktop.json') return text(res, 'application/json', JSON.stringify({ api: home, key: 'local' })); const ai = aiFiles(config)[at]; if (ai) return text(res, at.endsWith('.mjs') ? TYPES['.js'] : 'text/markdown; charset=utf-8', ai);
    if (FONTS[at]) { res.writeHead(200, { 'content-type': 'font/woff2' }); return createReadStream(FONTS[at]).pipe(res); }
    if (/\.\w+$/.test(at) && file(req, res, path.join(root, 'site'), at)) return;
    const games = await Promise.all((await B.rpc(null, 'games_list')).map(g => B.rpc(null, 'game_get', { p_slug: g.slug }))), pages = makePages({ config, games }), page = pages[at.endsWith('/') ? at : at + '/'];
    if (page && !at.endsWith('/')) { res.writeHead(301, { location: at + '/' }); return res.end(); } text(res, TYPES['.html'], (page || pages['/404.html'])(), page ? 200 : 404);
  } catch (e) { console.error(e); if (!res.headersSent) text(res, 'text/plain', String(e.stack), 500); }
}).listen(port, () => console.log('The site:     ' + home));
// the profile is made with the first call, so this waits for it
const firstIsAdmin = async () => { const l = (await B.db.query('select id from auth.users order by created_at limit 2')).rows; if (l.length === 1) { await B.rpc(l[0].id, 'me'); await B.db.query('update app.profiles set is_admin = true where id = $1', [l[0].id]); console.log('The first account is the admin.'); } };
createServer((req, res) => { const at = new URL(req.url, home).pathname; if (at === '/') return text(res, TYPES['.html'], readFileSync(path.join(root, 'examples/starter/index.html'), 'utf8').replaceAll('https://games.bilalguvenc.com', home)); if (!file(req, res, path.join(root, 'examples/starter'), at)) text(res, 'text/plain', 'not here', 404); }).listen(gamePort, () => console.log('Starter game: http://localhost:' + gamePort));
