-- A game lives in its public GitHub repository. The file games.json in its main folder says everything the site shows, and nobody can change that here.
-- Here one only adds the repository, publishes, hides and reads it again. The database reads GitHub itself, so nobody can send it something else.
-- Run once, after 20261226000000_easyqa_account.sql.

create extension if not exists http with schema extensions;

alter table app.games
  add column repo       text unique,                      -- owner/name
  add column commit     text not null default '',         -- what the site shows comes from this commit
  add column icon       text not null default '',
  add column problems   text[] not null default '{}',     -- the game cannot be published with them
  add column hints      text[] not null default '{}',     -- left out, but no reason to wait
  add column checked_at timestamptz,
  add column passed_url text not null default '',         -- the address an admin has looked at
  add column passed_mic boolean not null default false;
update app.games set passed_url = url, passed_mic = mic where status = 'published';

drop function public.game_save(text, jsonb, boolean);
drop policy "people upload pictures into their own folder" on storage.objects;
drop function public.may_upload(text);

-- one look at the internet: { status, body, at }. status 0 = no answer, at = where it was sent on to
create function app.web(p_method text, p_url text) returns jsonb language plpgsql set search_path = '' as $$
declare r extensions.http_response;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '2500');
  r := extensions.http(row(p_method, p_url, array[]::extensions.http_header[], null, null)::extensions.http_request);
  return jsonb_build_object('status', r.status, 'body', case when p_method = 'GET' and r.status = 200 then r.content end,
    'at', (select h.value from unnest(r.headers) with ordinality h(field, value, n) where lower(h.field) = 'location' order by h.n desc limit 1));
exception when others then return '{"status": 0}'::jsonb;
end $$;

-- helpers for a file that somebody wrote by hand: whatever stands in it, they do not fail
create function app.word(j jsonb, p_max int) returns text language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'string' then app.line(j #>> '{}', p_max) else '' end $$;
create function app.list(j jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end $$;
create function app.whole(j jsonb, p_else int) returns int language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'number' then least(64, greatest(1, trunc((j #>> '{}')::numeric)))::int else p_else end $$;

-- https://github.com/owner/name, with whatever is behind it, or owner/name
create function app.repo_name(p text) returns text language plpgsql immutable set search_path = '' as $$
declare m text[];
begin
  m := regexp_match(trim(coalesce(p, '')), '^(?:(?:https?://)?(?:www\.)?github\.com/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:[/?#].*)?$');
  if m is null or m[2] in ('.', '..') then perform app.fail(400, 'This is not the address of a repository. It looks like https://github.com/you/your-game.'); end if;
  return m[1] || '/' || m[2];
end $$;

-- the newest commit and its games.json: { state, commit, file }. state: ok, silent (GitHub does not answer), gone, none (no file), broken (no JSON)
create function app.repo_file(p_repo text) returns jsonb language plpgsql set search_path = '' as $$
declare r jsonb; c text; f jsonb;
begin
  r := app.web('GET', 'https://github.com/' || p_repo || '/commits/HEAD.atom');
  if (r ->> 'status')::int = 404 then return '{"state": "gone"}'; end if;
  c := substring(r ->> 'body' from 'Grit::Commit/([0-9a-f]{40})');
  if c is null then return '{"state": "silent"}'; end if;
  r := app.web('GET', 'https://raw.githubusercontent.com/' || p_repo || '/' || c || '/games.json');
  if (r ->> 'status')::int = 404 then return jsonb_build_object('state', 'none', 'commit', c); end if;
  if (r ->> 'status')::int <> 200 then return '{"state": "silent"}'; end if;
  begin f := ltrim(r ->> 'body', chr(65279))::jsonb; exception when others then return jsonb_build_object('state', 'broken', 'commit', c, 'why', sqlerrm); end;
  if jsonb_typeof(f) <> 'object' then return jsonb_build_object('state', 'broken', 'commit', c, 'why', 'It has to begin with {.'); end if;
  return jsonb_build_object('state', 'ok', 'commit', c, 'file', f);
end $$;

create function app.repo_says(p jsonb) returns text language sql immutable set search_path = '' as $$
  select case p ->> 'state' when 'gone' then 'GitHub has no public repository with this address, or it is empty.' when 'none' then 'There is no file games.json in the main folder of the repository.'
    when 'broken' then 'games.json cannot be read. ' || left(p ->> 'why', 200) when 'silent' then 'GitHub does not answer right now. Try again in a minute.' end $$;

-- a picture in the repository: { url } or { why }. p_look: ask GitHub whether it is there
create function app.repo_picture(p_repo text, p_commit text, p_path jsonb, p_look boolean) returns jsonb language plpgsql set search_path = '' as $$
declare f text := regexp_replace(coalesce(case when jsonb_typeof(p_path) = 'string' then p_path #>> '{}' end, ''), '^(\./|/)', ''); u text; s int;
begin
  if f !~ '^[A-Za-z0-9_-][A-Za-z0-9._/-]{0,200}\.(webp|jpg|jpeg|png|gif|avif|svg|WEBP|JPG|JPEG|PNG|GIF|AVIF|SVG)$' or f ~ '\.\.' then
    return jsonb_build_object('why', '"' || app.line(coalesce(p_path #>> '{}', ''), 80) || '" is not the path of a picture in the repository, like docs/cover.jpg. Letters, digits and . _ - / are fine.'); end if;
  u := 'https://raw.githubusercontent.com/' || p_repo || '/' || p_commit || '/' || f;
  if p_look then
    s := (app.web('HEAD', u) ->> 'status')::int;
    if s = 404 then return jsonb_build_object('why', 'The file ' || f || ' is not in the repository. Capital letters count.'); end if;
    if s <> 200 then return '{"silent": true}'; end if;
  end if;
  return jsonb_build_object('url', u);
end $$;

-- reads a game from its repository. false = GitHub did not answer, then nothing changes.
-- A game that is online keeps its last good version until the file is right again
create function app.repo_read(p_id bigint) returns boolean language plpgsql set search_path = '' as $$
declare
  g app.games; was app.games; r jsonb; f jsonb; x jsonb; p jsonb; bad text[] := '{}'; hint text[] := '{}'; keys text[] := '{}'; s text; n int := 0; t0 timestamptz := clock_timestamp(); boss boolean; clean boolean := true;
  link constant text := '^https://[^[:space:]<>"''@/]+\.[a-z][a-z0-9-]+(:[0-9]+)?(/[^[:space:]<>"'']*)?$';
begin
  select * into g from app.games where id = p_id and repo is not null; if not found then return false; end if;
  was := g; r := app.repo_file(g.repo);
  if r ->> 'state' = 'silent' then update app.games set checked_at = clock_timestamp() where id = g.id; return false; end if;
  if r ->> 'state' <> 'ok' then update app.games set problems = array[app.repo_says(r)], hints = '{}', checked_at = clock_timestamp() where id = g.id; return true; end if;
  f := r -> 'file'; g.commit := r ->> 'commit'; g.source_url := 'https://github.com/' || g.repo;

  if g.owner is not null and not exists (select 1 from app.profiles where id = g.owner and username = lower(app.word(f -> 'owner', 40))) then
    bad := bad || format('owner: has to be the username of the person who added the game, %s.', (select username from app.profiles where id = g.owner)); end if;

  s := app.word(f -> 'title', 60); if char_length(s) < 2 then bad := bad || 'title: is missing.'::text; else g.title := s; end if;
  g.tagline := app.word(f -> 'tagline', 160); if g.tagline = '' then bad := bad || 'tagline: is missing. One line that sums the game up.'::text; end if;
  g.about := left(trim(case jsonb_typeof(f -> 'description') when 'string' then f ->> 'description' when 'array' then (select string_agg(l, E'\n' order by i) from jsonb_array_elements_text(f -> 'description') with ordinality q(l, i)) else '' end), 8000);
  g.about := coalesce(g.about, ''); if char_length(g.about) < 40 then bad := bad || 'description: is missing or shorter than 40 letters.'::text; end if;
  if jsonb_typeof(f #> '{players,min}') is distinct from 'number' or jsonb_typeof(f #> '{players,max}') is distinct from 'number' then bad := bad || 'players: is missing. Write { "min": 1, "max": 4 }.'::text; end if;
  g.min_players := app.whole(f #> '{players,min}', 1); g.max_players := app.whole(f #> '{players,max}', g.min_players);
  if g.max_players < g.min_players then bad := bad || 'players: max is smaller than min.'::text; g.max_players := g.min_players; end if;

  -- without an address it is the page that GitHub Pages makes for the repository
  s := app.word(f -> 'url', 301); if s = '' then s := case when lower(split_part(g.repo, '/', 2)) = lower(split_part(g.repo, '/', 1)) || '.github.io' then 'https://' || lower(split_part(g.repo, '/', 2)) || '/' else 'https://' || lower(split_part(g.repo, '/', 1)) || '.github.io/' || split_part(g.repo, '/', 2) || '/' end; end if;
  if s ~ '^http://localhost(:[0-9]+)?(/[^[:space:]<>"'']*)?$' then g.url := s; bad := bad || 'url: a game on localhost can be tested, but not published.'::text;
  elsif s !~* link or char_length(s) > 300 then bad := bad || 'url: has to start with https:// and be the page that starts the game.'::text;
  elsif s ~* '^https://games\.bilalguvenc\.com' then bad := bad || 'url: the game needs its own address, not one on this site.'::text;
  else
    p := app.web('HEAD', s);
    if app.word(f -> 'url', 301) = '' and p ->> 'at' ~* link then s := p ->> 'at'; end if;   -- a repository with its own domain
    g.url := s;
    if (p ->> 'status')::int not between 200 and 299 and (p ->> 'status')::int not in (403, 405, 429, 501) then bad := bad || format('url: %s does not open%s. Is GitHub Pages turned on? For another address, write it into url.', s, case when p ->> 'status' = '0' then '' else ' (' || (p ->> 'status') || ')' end); end if;
  end if;

  if f -> 'cover' is null or f -> 'cover' = 'null' then bad := bad || 'cover: is missing. A picture in 16:9.'::text;
  else p := app.repo_picture(g.repo, g.commit, f -> 'cover', true); if p ? 'silent' then return false; end if; if p ? 'why' then bad := bad || ('cover: ' || (p ->> 'why')); else g.cover := p ->> 'url'; end if; end if;
  g.icon := ''; if f -> 'icon' is not null then p := app.repo_picture(g.repo, g.commit, f -> 'icon', true); g.icon := coalesce(p ->> 'url', ''); if p ? 'why' then hint := hint || ('icon: ' || (p ->> 'why')); end if; end if;
  g.shots := '{}'; if f -> 'screenshots' is not null and jsonb_typeof(f -> 'screenshots') <> 'array' then hint := hint || 'screenshots: has to be a list, like ["docs/one.jpg", "docs/two.jpg"].'::text; end if;
  if jsonb_array_length(app.list(f -> 'screenshots')) > 10 then hint := hint || 'screenshots: only the first ten are shown.'::text; end if;
  for x in select e from jsonb_array_elements(app.list(f -> 'screenshots')) with ordinality q(e, i) order by i limit 10 loop
    p := app.repo_picture(g.repo, g.commit, x, clock_timestamp() - t0 < interval '4 seconds');   -- the whole answer has eight seconds
    if p ? 'why' then hint := hint || ('screenshots: ' || (p ->> 'why')); elsif p ? 'url' then g.shots := g.shots || (p ->> 'url'); end if;
  end loop;
  s := app.word(f -> 'trailer', 200); g.video := coalesce(substring(s from '^(?:https?://)?(?:www\.|m\.)?(?:youtu\.be/|youtube\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/))([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])'), '');
  if s <> '' and g.video = '' then hint := hint || 'trailer: is not the address of a YouTube video.'::text; end if;

  g.developer := coalesce(nullif(app.word(f -> 'developer', 40), ''), (select nullif(name, '') from app.profiles where id = g.owner), split_part(g.repo, '/', 1)); g.needs := app.word(f -> 'needs', 120); g.mic := f -> 'microphone' = 'true'::jsonb; g.mic := coalesce(g.mic, false);
  g.support_url := app.word(f -> 'donate', 301); if g.support_url <> '' and (g.support_url !~* link or char_length(g.support_url) > 300) then hint := hint || 'donate: has to start with https://.'::text; g.support_url := ''; end if;
  g.tags := coalesce((select array_agg(distinct q.t) from (select lower(app.word(e, 20)) as t from jsonb_array_elements(app.list(f -> 'tags')) with ordinality l(e, i) order by i limit 8) q where q.t <> ''), '{}');

  -- the game stays as it was while something important is missing and people can see it
  if was.status in ('published', 'pending') and bad <> '{}' then update app.games set problems = bad, hints = hint, checked_at = clock_timestamp() where id = g.id; return true; end if;

  -- the address and the microphone are what a player trusts us with, so a change of those is looked at again
  boss := coalesce((select is_admin and not is_banned from app.profiles where id = g.owner), false);
  if g.status = 'published' then
    if boss or g.owner is null then g.passed_url := g.url; g.passed_mic := g.mic; elsif g.url <> g.passed_url or (g.mic and not g.passed_mic) then g.status := 'pending'; end if;
  end if;
  update app.games set commit = g.commit, developer = g.developer, title = g.title, tagline = g.tagline, about = g.about, url = g.url, cover = g.cover, icon = g.icon, shots = g.shots, video = g.video, tags = g.tags, min_players = g.min_players, max_players = g.max_players,
    needs = g.needs, mic = g.mic, support_url = g.support_url, source_url = g.source_url, status = g.status, passed_url = g.passed_url, passed_mic = g.passed_mic, updated_at = case when g.commit <> was.commit then now() else updated_at end where id = g.id;

  if f -> 'achievements' is not null then
    if jsonb_typeof(f -> 'achievements') <> 'array' then hint := hint || 'achievements: has to be a list.'::text; clean := false; end if;
    for x in select e from jsonb_array_elements(app.list(f -> 'achievements')) with ordinality q(e, i) order by i loop
      n := n + 1; if n > 60 then hint := hint || 'achievements: a game can have 60.'::text; clean := false; exit; end if;
      s := case when jsonb_typeof(x) = 'object' then coalesce(x ->> 'key', '') else '' end;
      if s !~ '^[a-z0-9][a-z0-9-]{0,39}$' then hint := hint || format('achievements: number %s needs a key of small letters, digits and -.', n); clean := false; continue; end if;
      if app.word(x -> 'name', 60) = '' then hint := hint || format('achievements: %s needs a name.', s); clean := false; continue; end if;
      if s = any (keys) then hint := hint || format('achievements: %s is there twice.', s); continue; end if;
      keys := keys || s;
      insert into app.achievements (game_id, key, name, about, secret, sort) values (g.id, s, app.word(x -> 'name', 60), app.word(x -> 'about', 160), coalesce(x -> 'secret' = 'true'::jsonb, false), n)
        on conflict (game_id, key) do update set name = excluded.name, about = excluded.about, secret = excluded.secret, sort = excluded.sort;
    end loop;
    -- what players have unlocked goes with an achievement, so a slip in the file deletes none
    if clean then delete from app.achievements where game_id = g.id and key <> all (keys); end if;
  end if;
  update app.games set problems = bad, hints = hint, checked_at = clock_timestamp() where id = g.id;
  return true;
end $$;

-- the clock: every game now and then. An unchanged repository costs one question
create function app.repos_read() returns void language plpgsql set search_path = '' as $$
declare g record; t0 timestamptz := clock_timestamp(); r jsonb;
begin
  for g in select id, repo, commit, problems from app.games where repo is not null and status <> 'hidden' order by checked_at nulls first limit 40 loop
    exit when clock_timestamp() - t0 > interval '40 seconds';
    if g.problems = '{}' then
      r := app.web('GET', 'https://github.com/' || g.repo || '/commits/HEAD.atom');
      if substring(r ->> 'body' from 'Grit::Commit/([0-9a-f]{40})') = g.commit then update app.games set checked_at = clock_timestamp() where id = g.id; continue; end if;
    end if;
    begin perform app.repo_read(g.id); exception when others then update app.games set checked_at = clock_timestamp() where id = g.id; raise warning 'game %: %', g.id, sqlerrm; end;
  end loop;
end $$;

create function app.my_game(p_slug text) returns app.games language plpgsql set search_path = '' as $$
declare g app.games; u uuid := app.need_user();
begin
  select * into g from app.games where slug = p_slug and (owner = u or app.is_admin());
  if not found then perform app.fail(404, 'You have no game with this address.'); end if;
  return g;
end $$;

-- p_repo: the address on GitHub. The file has to name the person who adds it, so nobody can publish the game of somebody else
create function public.game_add(p_repo text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); me text; g app.games; r jsonb; s text; n int := 1; name text := app.repo_name(p_repo); says text;
begin
  perform app.slow('game_read', 60, 3600);
  select username into me from app.profiles where id = u; select * into g from app.games where lower(repo) = lower(name);
  if found and g.owner = u then perform app.repo_read(g.id); select * into g from app.games where id = g.id; return app.game_full(g); end if;
  if (select count(*) from app.games where owner = u) >= 20 then perform app.fail(403, 'One account can have 20 games.'); end if;
  r := app.repo_file(name); if r ->> 'state' <> 'ok' then perform app.fail(case when r ->> 'state' = 'silent' then 502 else 400 end, app.repo_says(r)); end if;
  says := lower(app.word(r #> '{file,owner}', 40));
  if says = '' then perform app.fail(400, format('games.json does not say whose game it is. Write "owner": "%s" into it.', me)); end if;
  if says <> me then perform app.fail(403, format('games.json says the game belongs to %s. You are %s here.', says, me)); end if;
  if g.id is not null then
    -- it is here already and the file names somebody new. Without an owner it came with the site and stays online
    update app.games set status = case when owner is null or status = 'hidden' then status else 'draft' end, passed_url = case when owner is null then passed_url else '' end, owner = u where id = g.id;
  else
    s := trim(both '-' from left(regexp_replace(lower(translate(coalesce(nullif(app.word(r #> '{file,title}', 60), ''), split_part(name, '/', 2)), 'çğıöşüÇĞİÖŞÜáàâäãéèêëíìîïóòôõúùûñß', 'cgiosucgiosuaaaaaeeeeiiiioooouuuns')), '[^a-z0-9]+', '-', 'g'), 32));
    if char_length(s) < 3 then s := trim(both '-' from 'game-' || s); end if; says := s;
    while exists (select 1 from app.games where slug = s) loop n := n + 1; s := says || '-' || n; end loop;
    insert into app.games (slug, owner, developer, title, url, repo, status) values (s, u, me, left(rpad(split_part(name, '/', 2), 2, '-'), 60), 'https://github.com/' || name, name, 'draft') returning * into g;
  end if;
  if not app.repo_read(g.id) then perform app.fail(502, 'GitHub does not answer right now. Try again in a minute.'); end if;
  select * into g from app.games where id = g.id; return app.game_full(g);
end $$;

create function public.game_refresh(p_slug text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g app.games := app.my_game(p_slug);
begin
  perform app.slow('game_read', 60, 3600);
  if g.repo is null then perform app.fail(400, 'This game has no repository.'); end if;
  if not app.repo_read(g.id) then perform app.fail(502, 'GitHub does not answer right now. Try again in a minute.'); end if;
  select * into g from app.games where id = g.id; return app.game_full(g);
end $$;

-- publish or hide. The game of somebody new waits for an admin, and again when its address changes
create function public.game_show(p_slug text, p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g app.games := app.my_game(p_slug);
begin
  if g.status = 'hidden' then perform app.fail(403, 'This game was taken down. ' || g.note); end if;
  if not p_on then g.status := 'draft';
  else
    if g.problems <> '{}' then perform app.fail(400, 'Something is missing in games.json. Change it on GitHub and read it again.'); end if;
    if g.url !~* '^https://' then perform app.fail(400, 'A game on localhost can only be tested. Put it online first.'); end if;
    if app.is_admin() then g.passed_url := g.url; g.passed_mic := g.mic; end if;
    g.status := case when g.url = g.passed_url and (g.passed_mic or not g.mic) then 'published' else 'pending' end;
  end if;
  update app.games set status = g.status, note = '', passed_url = g.passed_url, passed_mic = g.passed_mic, published_at = case when g.status = 'published' then coalesce(published_at, now()) else published_at end where id = g.id returning * into g;
  return app.game_full(g);
end $$;

create or replace function public.admin_game(p_slug text, p_status text, p_note text default '', p_featured int default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.need_admin();
  if p_status = 'published' and exists (select 1 from app.games where slug = p_slug and (problems <> '{}' or url !~* '^https://') and status <> 'published') then perform app.fail(400, 'Something is missing in games.json. The maker has to change it first.'); end if;
  update app.games set status = p_status, note = left(coalesce(p_note, ''), 500), featured = coalesce(p_featured, featured), passed_url = case when p_status = 'published' then url else passed_url end, passed_mic = case when p_status = 'published' then mic else passed_mic end,
    published_at = case when p_status = 'published' then coalesce(published_at, now()) else published_at end where slug = p_slug;
  return public.admin_queue();
end $$;

create or replace function app.game_card(g app.games) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'slug', g.slug, 'title', g.title, 'tagline', g.tagline, 'developer', g.developer, 'cover', g.cover, 'icon', g.icon, 'shots', to_jsonb(g.shots[1:4]), 'tags', to_jsonb(g.tags),
    'min_players', g.min_players, 'max_players', g.max_players, 'published_at', g.published_at, 'featured', g.featured, 'status', g.status,
    'up', (select count(*) from app.reviews r where r.game_id = g.id and r.up and not r.hidden),
    'down', (select count(*) from app.reviews r where r.game_id = g.id and not r.up and not r.hidden),
    'playing', (select count(*) from app.profiles p where p.play_game = g.id and p.play_at > now() - interval '75 seconds'),
    'lobbies', (select count(*) from app.lobbies l where l.game_id = g.id and l.visibility = 'public' and app.alive(l) and l.players < l.max_players)) $$;

revoke all on all functions in schema app from public, anon, authenticated;
revoke all on function public.game_add(text), public.game_refresh(text), public.game_show(text, boolean) from public, anon, authenticated;
grant execute on function public.game_add(text), public.game_refresh(text), public.game_show(text, boolean) to authenticated;

-- a game that was here before
update app.games set repo = 'abilalguvenc/LastPost' where slug = 'last-post';
select app.repo_read(id) from app.games where repo is not null;

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('games-read', '*/15 * * * *', 'select app.repos_read()');
  end if;
exception when others then raise notice 'No clock: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
