// Puts everything the database needs into one file: supabase/setup.sql. Paste it into the SQL editor of a new Supabase project once.
//   node tools/setup-sql.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const q = v => v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : Array.isArray(v) ? 'array[' + v.map(q).join(', ') + ']::text[]' : "'" + String(v).replace(/'/g, "''") + "'";

export const catalog = () => readdirSync(path.join(root, 'catalog')).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(path.join(root, 'catalog', f), 'utf8')));
export const migrations = () => readdirSync(path.join(root, 'supabase', 'migrations')).filter(f => f.endsWith('.sql')).sort().map(f => readFileSync(path.join(root, 'supabase', 'migrations', f), 'utf8')).join('\n');

// the games from catalog/. Running it again changes nothing that is there already
export const seed = () => catalog().map(g => {
  const f = { slug: g.slug, developer: g.developer, title: g.title, tagline: g.tagline, about: g.about, url: g.url, cover: g.cover, shots: g.shots, video: g.video, tags: g.tags, min_players: g.min_players, max_players: g.max_players, needs: g.needs, mic: g.mic, support_url: g.support_url, source_url: g.source_url, featured: g.featured, status: 'published', published_at: g.published_at };
  return 'insert into app.games (' + Object.keys(f).join(', ') + ')\n  values (' + Object.values(f).map(q).join(', ') + ')\n  on conflict (slug) do nothing;\n' +
    g.achievements.map((a, i) => 'insert into app.achievements (game_id, key, name, about, secret, sort) select id, ' + [a.key, a.name, a.about, a.secret, i + 1].map(q).join(', ') + ' from app.games where slug = ' + q(g.slug) + ' on conflict do nothing;').join('\n');
}).join('\n\n') + '\n';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(path.join(root, 'supabase', 'setup.sql'), '-- Made by tools/setup-sql.mjs. Do not change it here: change supabase/migrations and catalog.\n\nbegin;\n\n' + migrations() + '\n-- ------------------------------------------------------------------ the first games\n\n' + seed() + '\ncommit;\n');
  console.log('supabase/setup.sql is ready');
}
