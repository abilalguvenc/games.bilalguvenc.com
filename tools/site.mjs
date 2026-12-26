// What build and dev server share: the settings, the browser code in one file, the SDK with its address, the fonts.
import { build } from 'esbuild';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => readFileSync(path.join(root, f), 'utf8');
export const readConfig = () => {
  const c = JSON.parse(read('config.json')); c.supabase.url = (process.env.SUPABASE_URL || c.supabase.url || '').replace(/\/+$/, ''); c.supabase.key = process.env.SUPABASE_KEY || c.supabase.key || '';
  if (/^sb_secret_/.test(c.supabase.key) || (c.supabase.key.split('.').length === 3 && JSON.parse(Buffer.from(c.supabase.key.split('.')[1], 'base64url')).role === 'service_role')) throw new Error('config.json holds the SECRET key of Supabase. It would be on the internet for everybody. Take the publishable key.');
  return c;
};
export const appJs = async (config, minify = true) => (await build({ entryPoints: [path.join(root, 'site/app.js')], bundle: true, format: 'esm', target: 'es2022', minify, write: false, legalComments: 'none', define: { __CONFIG__: JSON.stringify(config) }, sourcemap: minify ? false : 'inline' })).outputFiles[0].text;
export const sdkJs = config => read('site/sdk/v1.js').replace("'__CONFIG__'", () => JSON.stringify(config.supabase));
// what an AI gets that puts a game here: the guide, the docs and the command line tool. site/ai/ai.md is /ai.md
export const aiFiles = config => {
  const fill = f => read('site/ai/' + f).replaceAll('{{site}}', config.site.url).replaceAll('{{host}}', new URL(config.site.url).host), out = { '/ai.md': fill('ai.md') };
  for (const f of readdirSync(path.join(root, 'site/ai'))) if (f.endsWith('.md') && f !== 'ai.md') out['/ai/' + f] = fill(f);
  out['/games.mjs'] = fill('games.mjs').replace("'__CONFIG__'", () => JSON.stringify({ site: config.site.url, api: config.supabase.url, key: config.supabase.key })); return out;
};
const font = f => path.join(root, 'node_modules/@fontsource-variable/archivo/files', f);
export const FONTS = { '/fonts/archivo.woff2': font('archivo-latin-wdth-normal.woff2'), '/fonts/archivo-ext.woff2': font('archivo-latin-ext-wdth-normal.woff2') };
export const styleCss = () => read('site/style.css');
export const isFile = p => existsSync(p);
