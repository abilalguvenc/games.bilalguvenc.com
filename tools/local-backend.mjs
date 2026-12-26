// A stand-in for Supabase on your own computer: a real Postgres (PGlite) with the real migration, and just enough of the web addresses around it.
// It speaks /rest/v1/rpc and /auth/v1 (email, with a code or a password). For development and tests, never for the internet.
import { PGlite } from '@electric-sql/pglite';
import { createHmac, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { migrations, seed } from './setup-sql.mjs';

// what a Supabase project has before our migration runs
const BEFORE = `
  create role anon nologin; create role authenticated nologin;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, secret text, created_at timestamptz not null default now());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub', '')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, type text, body bytea, unique (bucket_id, name)); alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated; grant insert on storage.objects to authenticated;
  create schema extensions; create type extensions.http_header as (field text, value text); create type extensions.http_request as (method text, uri text, headers extensions.http_header[], content_type text, content text); create type extensions.http_response as (status int, content_type text, headers extensions.http_header[], content text);
  create function extensions.http_header(text, text) returns extensions.http_header language sql as $$ select row($1, $2)::extensions.http_header $$; create function extensions.http_set_curlopt(text, text) returns boolean language sql as $$ select true $$;
  create table extensions.answers (uri text, token text, status int, body text, type text, frame text, asked int not null default 0, sent text, primary key (uri, token));
  create function extensions.http(q extensions.http_request) returns extensions.http_response language plpgsql as $$ declare r extensions.http_response; begin
    update extensions.answers set asked = asked + 1, sent = q.content where uri = q.uri and token = coalesce(substr(q.headers[1].value, 8), q.content::jsonb ->> 'code', q.content::jsonb ->> 'token', q.method) returning status, type, case when frame is not null then array[row('X-Frame-Options', frame)::extensions.http_header] end, body into r; if not found then r.status := case when q.uri like 'https://api.easyqa.io/%' then 401 else 404 end; r.content := '{}'; end if; if r.status = 0 then raise exception 'no answer'; end if; return r; end $$;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`;

// the internet of the database: EasyQA with one account and one project. TOKEN is what the code CODE is good for
export const TOKEN = 'eqa_pat_local0000000000000000000000000000000000', CODE = 'code-local', PROJECT = '00000000-0000-4000-8000-000000000001';
export const pretend = async (db, { token = TOKEN, code = CODE, email = 'you@studio.example', project = PROJECT, name = 'My game' } = {}) => { const at = 'https://api.easyqa.io/v1', put = (uri, key, body, status = 200) => db.query('insert into extensions.answers (uri, token, status, body) values ($1, $2, $3, $4) on conflict (uri, token) do update set status = excluded.status, body = excluded.body', [at + uri, key, status, JSON.stringify(body)]);
  await put('/connections/token', code, { token, scopes: ['projects:read', 'feedback:read', 'crashes:read', 'analytics:read', 'devices:approve'], expiresAt: '2027-12-26T00:00:00Z', user: { email } }); await put('/connections/revoke', token, null, 204);
  await put('/me', token, { user: { email }, memberships: { orgs: [], projects: [{ id: project, name, key: 'MG' }, { id: project.replace(/.$/, '9'), name: 'Another project', key: 'AP' }] } }); await put('/projects/' + project + '/counts', token, { newReports: 3, crashGroups: 0 }); await put('/projects/' + project + '/device-sessions', token, { approved: true, sessionId: project, role: 'owner' }); await put('/projects/' + project + '/analytics/overview', token, { sessions: { current: 128 }, players: { current: 41 }, avgSessionMinutes: 22.4, crashFree: { overall: { rate: 0.984 } } }); };

// GitHub with one repository: files = { 'games.json': {...}, 'docs/a.jpg': true }, pages = addresses that open
export const github = async (db, repo, files, { commit = 'a'.repeat(40), pages = [] } = {}) => { const put = (uri, method, status, body = null) => db.query('insert into extensions.answers (uri, token, status, body) values ($1, $2, $3, $4) on conflict (uri, token) do update set status = excluded.status, body = excluded.body', [uri, method, status, body]);
  await put('https://github.com/' + repo + '/commits/HEAD.atom', 'GET', 200, '<id>tag:github.com,2008:Grit::Commit/' + commit + '</id>'); for (const [f, v] of Object.entries(files)) await put('https://raw.githubusercontent.com/' + repo + '/' + commit + '/' + f, v === true ? 'HEAD' : 'GET', 200, v === true ? null : typeof v === 'string' ? v : JSON.stringify(v)); for (const p of pages) await put(p, 'HEAD', 200); };

// a game on its own address: files as above, beside the page
export const website = async (db, base, files, { frame = null } = {}) => { const put = (uri, method, status, body, type) => db.query('insert into extensions.answers (uri, token, status, body, type, frame) values ($1, $2, $3, $4, $5, $6) on conflict (uri, token) do update set status = excluded.status, body = excluded.body, type = excluded.type, frame = excluded.frame', [uri, method, status, body, type, frame]);
  await put(base, 'HEAD', 200, null, 'text/html'); for (const [f, v] of Object.entries(files)) await put(base + f, v === true || v === 'page' ? 'HEAD' : 'GET', 200, v === true || v === 'page' ? null : typeof v === 'string' ? v : JSON.stringify(v), v === true ? 'image/jpeg' : v === 'page' ? 'text/html' : 'application/json'); };

// The database here cannot reach the internet, so this fetches what it is about to ask for from the real one
export const mirror = async (db, text) => { const repo = await db.query('select app.repo_name($1) as r', [text]).then(q => q.rows[0].r, () => String(text)), web = /^https:/.test(repo); if (!web && !/^[\w-]+\/[\w.-]+$/.test(repo)) return;
  const look = async (uri, method) => { let status = 0, body = null, type = null, frame = null; try { const r = await fetch(uri, { method, signal: AbortSignal.timeout(8000) }); status = r.status; type = r.headers.get('content-type'); frame = r.headers.get('x-frame-options'); if (method === 'GET' && r.ok) body = await r.text(); } catch { /* no answer */ } await db.query('insert into extensions.answers (uri, token, status, body, type, frame) values ($1, $2, $3, $4, $5, $6) on conflict (uri, token) do update set status = excluded.status, body = excluded.body, type = excluded.type, frame = excluded.frame', [uri, method, status, body, type, frame]); return body; };
  const c = web || /Grit::Commit\/([0-9a-f]{40})/.exec(await look('https://github.com/' + repo + '/commits/HEAD.atom', 'GET') || '')?.[1]; if (!c) return; const raw = web ? repo : 'https://raw.githubusercontent.com/' + repo + '/' + c + '/'; let f; try { f = JSON.parse(await look(raw + 'games.json', 'GET')); } catch { return; } if (!f) return;
  const [by, name] = repo.split('/'), page = f.url || (web ? repo : name.toLowerCase() === by.toLowerCase() + '.github.io' ? 'https://' + name.toLowerCase() + '/' : 'https://' + by.toLowerCase() + '.github.io/' + name + '/');
  await Promise.all([...[f.cover, f.icon, ...(Array.isArray(f.screenshots) ? f.screenshots : [])].filter(p => typeof p === 'string').map(p => look(raw + p.replace(/^(\.\/|\/)/, ''), 'HEAD')), ...(/^https:/.test(page) ? [look(page, 'HEAD')] : [])]); };

const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

// internet: what has to be there before the first games are read
export async function createBackend({ dir = null, internet = null } = {}) {
  const db = dir ? new PGlite(dir) : new PGlite(); await db.waitReady;
  const there = (await db.query("select 1 from pg_namespace where nspname = 'app'")).rows.length > 0;
  if (!there) { await db.exec(BEFORE); if (internet) await internet(db); await db.exec(migrations().replace(/^create extension .*$/gm, '')); if (dir || process.env.DATA === 'memory') await pretend(db); await db.exec(seed()); }
  const key = randomBytes(32), refresh = new Map(), codes = new Map(), types = new Map();
  for (const f of (await db.query("select p.proname as name, p.proargnames as names, array(select format_type(t, null) from unnest(p.proargtypes) t) as types from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'")).rows) types.set(f.name, Object.fromEntries((f.names || []).slice(0, f.types.length).map((n, i) => [n, f.types[i]])));

  // one call of the API, as the person with this id, or as a guest
  const rpc = (user, fn, args = {}, headers = {}) => db.transaction(async tx => {
    const t = types.get(fn); if (!t) throw Object.assign(new Error('Could not find the function public.' + fn), { code: 'PGRST202' });
    const names = Object.keys(args); for (const n of names) if (!(n in t)) throw Object.assign(new Error('Could not find the function public.' + fn + ' with the parameter ' + n), { code: 'PGRST202' });
    await tx.query("select set_config('request.jwt.claims', $1, true), set_config('request.headers', $2, true)", [user ? JSON.stringify({ sub: user, role: 'authenticated' }) : '', JSON.stringify(headers)]);
    await tx.exec('set local role ' + (user ? 'authenticated' : 'anon'));
    const sent = JSON.stringify(args), list = names.map(n => n + ' => ' + (t[n] === 'jsonb' ? "($1::jsonb -> '" + n + "')" : "($1::jsonb ->> '" + n + "')::" + t[n]));
    return (await tx.query('select public.' + fn + '(' + list.join(', ') + ') as r' + (names.length ? '' : ' where $1::jsonb is not null'), [sent])).rows[0].r;
  });

  const token = user => { const now = Math.floor(Date.now() / 1000), body = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 }); return body + '.' + createHmac('sha256', key).update(body).digest('base64url'); };
  const read = t => { try { const [h, b, s] = t.split('.'), want = createHmac('sha256', key).update(h + '.' + b).digest(), got = Buffer.from(s, 'base64url'); if (got.length !== want.length || !timingSafeEqual(got, want)) return null; const c = JSON.parse(Buffer.from(b, 'base64url').toString()); return c.exp > Date.now() / 1000 ? c : null; } catch { return null; } };
  const person = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.created_at, created_at: u.created_at, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [] });
  const session = u => { const r = randomUUID(); refresh.set(r, u.id); return { access_token: token(u), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: r, user: person(u) }; };
  const hash = (p, salt = randomBytes(16).toString('hex')) => salt + ':' + scryptSync(p, salt, 32).toString('hex'), same = (p, h) => hash(p, h.split(':')[0]) === h;
  const byId = async id => (await db.query('select * from auth.users where id = $1', [id])).rows[0];
  const signUp = async (email, password) => (await db.query('insert into auth.users (email, secret) values ($1, $2) returning *', [email.toLowerCase(), hash(password)])).rows[0];

  // answers a request, or gives false if it is none of ours
  const handle = async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), at = url.pathname; if (!/^\/(rest|auth)\/v1\//.test(at)) return false;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, x-supabase-api-version', 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS' };
    const say = (status, body, type = 'application/json') => { res.writeHead(status, { ...cors, 'content-type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body); return true; };
    if (req.method === 'OPTIONS') return say(204, '', 'text/plain');
    const parts = []; for await (const c of req) parts.push(c); const raw = Buffer.concat(parts), json = () => { try { return JSON.parse(raw.toString() || '{}'); } catch { return {}; } };
    const bearer = (req.headers.authorization || '').replace(/^Bearer /i, ''), claims = bearer.includes('.') ? read(bearer) : null;
    try {
      if (at.startsWith('/rest/v1/rpc/')) { if (bearer.includes('.') && !claims) return say(401, { code: 'PGRST301', message: 'JWT expired' }); const fn = at.slice(13), args = json(); if (internet && fn === 'game_add') await mirror(db, args.p_repo); if (internet && fn === 'game_refresh') await mirror(db, (await db.query('select repo from app.games where slug = $1', [args.p_slug])).rows[0]?.repo); return say(200, await rpc(claims?.sub, fn, args, { 'x-forwarded-for': req.socket.remoteAddress })); }
      if (at === '/auth/v1/settings') return say(200, { external: { email: true, google: false, github: false, discord: false }, disable_signup: false, mailer_autoconfirm: true });
      if (at === '/auth/v1/signup') { const { email, password } = json(); if (!email || !password || password.length < 6) return say(422, { code: 'weak_password', msg: 'Password should be at least 6 characters.' }); if ((await db.query('select 1 from auth.users where email = $1', [email.toLowerCase()])).rows.length) return say(422, { code: 'user_already_exists', msg: 'User already registered' }); return say(200, session(await signUp(email, password))); }
      if (at === '/auth/v1/otp') { const b = json(), mail = String(b.email || '').toLowerCase(); if (!/^\S+@\S+$/.test(mail)) return say(400, { code: 'validation_failed', msg: 'Unable to validate email address: invalid format' }); if (b.create_user === false && !(await db.query('select 1 from auth.users where email = $1', [mail])).rows.length) return say(422, { code: 'otp_disabled', msg: 'Signups not allowed for otp' }); const c = String(randomInt(1e6)).padStart(6, '0'); codes.set(mail, c); if (internet) console.log('The code for ' + mail + ' is ' + c); return say(200, {}); }
      if (at === '/auth/v1/verify') { const b = json(), mail = String(b.email || '').toLowerCase(); if (b.type !== 'email' || !codes.has(mail) || codes.get(mail) !== b.token) return say(403, { code: 'otp_expired', msg: 'Token has expired or is invalid' }); codes.delete(mail); return say(200, session((await db.query('insert into auth.users (email) values ($1) on conflict (email) do update set email = excluded.email returning *', [mail])).rows[0])); }
      if (at === '/auth/v1/token') {
        const body = json(); if (url.searchParams.get('grant_type') === 'refresh_token') { const id = refresh.get(body.refresh_token), u = id && await byId(id); if (!u) return say(400, { code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }); refresh.delete(body.refresh_token); return say(200, session(u)); }
        const u = (await db.query('select * from auth.users where email = $1', [String(body.email).toLowerCase()])).rows[0]; return u?.secret && same(String(body.password), u.secret) ? say(200, session(u)) : say(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' });
      }
      if (at === '/auth/v1/logout') return say(204, '', 'text/plain');
      if (at === '/auth/v1/user') { const u = claims && await byId(claims.sub); return u ? say(200, person(u)) : say(401, { code: 'bad_jwt', msg: 'invalid claim' }); }
      return say(404, { message: 'The local stand-in does not know ' + at });
    } catch (e) { const c = String(e.code || ''); return say(/^PT\d{3}$/.test(c) ? +c.slice(2) : c === '42501' ? 401 : c === 'PGRST202' ? 404 : 400, { code: c, message: e.message, details: null, hint: null }); }
  };
  return { db, rpc, signUp, handle, codes, close: () => db.close() };
}
