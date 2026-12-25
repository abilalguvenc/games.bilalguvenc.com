// Puts everything the database needs into one file: supabase/setup.sql. Paste it into the SQL editor of a new Supabase project once.
//   node tools/setup-sql.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const q = v => "'" + String(v).replace(/'/g, "''") + "'";

export const catalog = () => JSON.parse(readFileSync(path.join(root, 'catalog', 'games.json'), 'utf8'));
export const migrations = () => readdirSync(path.join(root, 'supabase', 'migrations')).filter(f => f.endsWith('.sql')).sort().map(f => readFileSync(path.join(root, 'supabase', 'migrations', f), 'utf8')).join('\n');

// the repositories in catalog/. What the site shows of them comes from their own games.json. Running it again changes nothing that is there already
export const seed = () => catalog().map(g => {
  const [by, name] = g.repo.split('/'), at = ' where slug = ' + q(g.slug);
  return 'insert into app.games (slug, developer, title, url, repo, featured) values (' + [g.slug, by, name, 'https://github.com/' + g.repo, g.repo].map(q).join(', ') + ', ' + +g.featured + ') on conflict do nothing;\n' +
    'select app.repo_read(id) from app.games' + at + " and commit = '';\n" +
    "update app.games set status = 'published', published_at = " + q(g.published_at) + ', passed_url = url, passed_mic = mic' + at + " and status = 'draft' and owner is null and commit <> '' and problems = '{}';";
}).join('\n\n') + '\n';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(path.join(root, 'supabase', 'setup.sql'), '-- Made by tools/setup-sql.mjs. Do not change it here: change supabase/migrations and catalog.\n\nbegin;\n\n' + migrations() + '\n-- ------------------------------------------------------------------ the first games\n\n' + seed() + '\ncommit;\n');
  console.log('supabase/setup.sql is ready');
}
