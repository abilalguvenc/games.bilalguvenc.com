// Builds the site into dist/. If the server is connected, every published game gets its own page for search engines and link previews.
//   node tools/build.mjs
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { FONTS, aiFiles, appJs, readConfig, root, sdkJs, styleCss } from './site.mjs';
import { makePages } from './pages.mjs';

const config = readConfig(), dist = path.join(root, 'dist'), put = (f, t) => { const p = path.join(dist, f); mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, t); };
const ask = async (fn, args = {}) => { const r = await fetch(config.supabase.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: config.supabase.key, 'content-type': 'application/json' }, body: JSON.stringify(args) }); if (!r.ok) throw new Error(fn + ' answered ' + r.status + ': ' + await r.text()); return r.json(); };

const games = []; if (config.supabase.url) { const list = await ask('games_list'); for (const g of list) games.push(await ask('game_get', { p_slug: g.slug })); }
rmSync(dist, { recursive: true, force: true }); mkdirSync(dist, { recursive: true });
cpSync(path.join(root, 'site/img'), path.join(dist, 'img'), { recursive: true }); for (const f of ['icon.svg', 'favicon.ico', 'apple-touch-icon.png', 'sdk/v1.d.ts']) cpSync(path.join(root, 'site', f), path.join(dist, f)); for (const [to, f] of Object.entries(FONTS)) cpSync(f, path.join(dist, to));
const js = await appJs(config), css = styleCss(), mark = createHash('sha1').update(js).update(css).digest('hex').slice(0, 8);
put('app.js', js); put('style.css', css); put('sdk/v1.js', sdkJs(config)); for (const [at, t] of Object.entries(aiFiles(config))) put(at, t); put('catalog.json', JSON.stringify(games.map(g => ({ up: 0, down: 0, status: 'published', ...g, me: null }))));
put('desktop.json', JSON.stringify({ api: config.supabase.url, key: config.supabase.key }));   // where the Windows app asks for a game
const pages = makePages({ config, games, mark }); for (const [at, make] of Object.entries(pages)) put(at.endsWith('/') ? at + 'index.html' : at, make());
const open = Object.keys(pages).filter(p => ['/', '/lobbies/', '/publish/', '/developers/', '/support/', '/privacy/'].includes(p) || p.startsWith('/game/'));
put('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + open.map(p => '  <url><loc>' + config.site.url + p + '</loc></url>').join('\n') + '\n</urlset>\n');
put('robots.txt', 'User-agent: *\nAllow: /\n\nSitemap: ' + config.site.url + '/sitemap.xml\n'); put('CNAME', new URL(config.site.url).hostname + '\n'); put('.nojekyll', '');
console.log('dist/ is ready: ' + Object.keys(pages).length + ' pages, ' + games.length + ' game' + (games.length === 1 ? '' : 's') + ', app.js ' + Math.round(js.length / 1024) + ' KB' + (config.supabase.url ? '' : '\nThe server is not connected yet. Put its address and publishable key into config.json.'));
