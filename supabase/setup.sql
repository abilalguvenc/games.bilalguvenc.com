-- Made by tools/setup-sql.mjs. Do not change it here: change supabase/migrations and catalog.

begin;

-- games.bilalguvenc.com: the whole database and API.
--
-- How it is built:
--   * All tables live in the schema "app". Supabase does not expose that schema, so nobody can read or write a table over the internet.
--   * The API is the set of functions in "public". Every one checks who is asking and gives back only what that person may see.
--   * Lobbies work without an account. Everything about a person needs one.
--
-- Errors use the codes PT4xx. PostgREST turns them into the HTTP status with the same number and passes the message on.

create schema if not exists app;
revoke all on schema app from public;

-- ------------------------------------------------------------------ tables

create table app.games (
  id           bigint generated always as identity primary key,
  slug         text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  owner        uuid references auth.users (id) on delete set null,
  developer    text not null check (char_length(developer) between 1 and 40),
  title        text not null check (char_length(title) between 2 and 60),
  tagline      text not null default '' check (char_length(tagline) <= 160),
  about        text not null default '' check (char_length(about) <= 8000),
  url          text not null check (char_length(url) <= 300),
  cover        text not null default '',
  shots        text[] not null default '{}',
  video        text not null default '',
  tags         text[] not null default '{}',
  min_players  int not null default 1 check (min_players >= 1),
  max_players  int not null default 1 check (max_players between 1 and 64),
  needs        text not null default '' check (char_length(needs) <= 120),
  mic          boolean not null default false,
  support_url  text not null default '',
  source_url   text not null default '',
  status       text not null default 'draft' check (status in ('draft', 'pending', 'published', 'hidden')),
  note         text not null default '',
  featured     int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  published_at timestamptz,
  check (min_players <= max_players)
);
create index on app.games (owner);

create table app.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  name       text not null check (char_length(name) between 1 and 24),
  bio        text not null default '' check (char_length(bio) <= 300),
  named      boolean not null default false,            -- false until the person has chosen a name
  show_to    text not null default 'everyone' check (show_to in ('everyone', 'friends')),
  is_admin   boolean not null default false,
  is_banned  boolean not null default false,
  created_at timestamptz not null default now(),
  seen_at    timestamptz not null default now(),
  play_game  bigint references app.games (id) on delete set null,
  play_at    timestamptz
);
create index on app.profiles (play_game, play_at);

create table app.library (
  user_id     uuid not null references app.profiles (id) on delete cascade,
  game_id     bigint not null references app.games (id) on delete cascade,
  favourite   boolean not null default false,
  seconds     int not null default 0,
  last_played timestamptz,
  primary key (user_id, game_id)
);
create index on app.library (game_id);

create table app.achievements (
  game_id bigint not null references app.games (id) on delete cascade,
  key     text not null check (key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name    text not null check (char_length(name) between 1 and 60),
  about   text not null default '' check (char_length(about) <= 160),
  secret  boolean not null default false,
  sort    int not null default 0,
  primary key (game_id, key)
);

create table app.unlocks (
  user_id uuid not null references app.profiles (id) on delete cascade,
  game_id bigint not null,
  key     text not null,
  at      timestamptz not null default now(),
  primary key (user_id, game_id, key),
  foreign key (game_id, key) references app.achievements (game_id, key) on delete cascade on update cascade
);
create index on app.unlocks (game_id, key);

-- one row for two people. accepted_at is empty while it is only a request
create table app.friends (
  from_id     uuid not null references app.profiles (id) on delete cascade,
  to_id       uuid not null references app.profiles (id) on delete cascade,
  asked_at    timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create unique index friends_pair on app.friends (least(from_id, to_id), greatest(from_id, to_id));
create index on app.friends (to_id);

create table app.blocks (
  user_id uuid not null references app.profiles (id) on delete cascade,
  target  uuid not null references app.profiles (id) on delete cascade,
  primary key (user_id, target)
);

create table app.reviews (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references app.profiles (id) on delete cascade,
  game_id    bigint not null references app.games (id) on delete cascade,
  up         boolean not null,
  body       text not null default '' check (char_length(body) <= 2000),
  seconds    int not null default 0,                    -- playtime when it was written
  hidden     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, game_id)
);
create index on app.reviews (game_id, created_at desc);

create table app.review_votes (
  user_id   uuid not null references app.profiles (id) on delete cascade,
  review_id bigint not null references app.reviews (id) on delete cascade,
  primary key (user_id, review_id)
);
create index on app.review_votes (review_id);

create table app.reports (
  id         bigint generated always as identity primary key,
  by_id      uuid references app.profiles (id) on delete set null,
  kind       text not null check (kind in ('game', 'review', 'player', 'lobby')),
  target     text not null,
  excerpt    text not null default '',                  -- what it said when it was reported
  reason     text not null default '' check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  done_at    timestamptz
);

create table app.lobbies (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  game_id     bigint not null references app.games (id) on delete cascade,
  host        uuid references app.profiles (id) on delete cascade,   -- empty for a guest
  host_name   text not null,
  title       text not null default '' check (char_length(title) <= 60),
  detail      text not null default '' check (char_length(detail) <= 60),
  version     text not null default '' check (char_length(version) <= 40),
  visibility  text not null default 'public' check (visibility in ('public', 'friends', 'private')),
  state       text not null default 'waiting' check (state in ('waiting', 'playing')),
  players     int not null default 1,
  max_players int not null default 2 check (max_players between 2 and 64),
  opened_by   text not null,
  created_at  timestamptz not null default now(),
  seen_at     timestamptz not null default now()
);
create index on app.lobbies (game_id, seen_at);
create index on app.lobbies (opened_by);

create table app.lobby_peers (
  id        bigint generated always as identity primary key,
  lobby_id  uuid not null references app.lobbies (id) on delete cascade,
  ticket    uuid not null unique default gen_random_uuid(),   -- the secret that proves who is talking
  is_host   boolean not null default false,
  user_id   uuid references app.profiles (id) on delete cascade,
  name      text not null,
  joined_at timestamptz not null default now()
);
create index on app.lobby_peers (lobby_id);

-- the post box of a lobby: what two browsers tell each other until they have a direct line
create table app.lobby_signals (
  id        bigint generated always as identity primary key,
  lobby_id  uuid not null references app.lobbies (id) on delete cascade,
  from_peer bigint not null,
  to_peer   bigint not null references app.lobby_peers (id) on delete cascade,
  kind      text not null check (kind in ('join', 'data', 'leave')),
  data      text not null default '' check (char_length(data) <= 16000),
  at        timestamptz not null default now()
);
create index on app.lobby_signals (to_peer, id);
create index on app.lobby_signals (lobby_id);

create table app.invites (
  id       bigint generated always as identity primary key,
  from_id  uuid not null references app.profiles (id) on delete cascade,
  to_id    uuid not null references app.profiles (id) on delete cascade,
  lobby_id uuid not null references app.lobbies (id) on delete cascade,
  at       timestamptz not null default now(),
  unique (from_id, to_id, lobby_id)
);
create index on app.invites (to_id);

create table app.hits (
  key    text not null,
  bucket timestamptz not null,
  n      int not null default 1,
  primary key (key, bucket)
);

-- a second lock on the door: even if the schema were exposed one day, there is no policy that lets anybody in
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t.tablename);
  end loop;
end $$;

-- ------------------------------------------------------------------ helpers, not reachable from outside

create function app.fail(p_status int, p_message text) returns void language plpgsql set search_path = '' as $$
begin raise exception using errcode = 'PT' || p_status, message = p_message; end $$;

-- who is asking: the account, or for guests a scrambled internet address. Only used to slow down floods
create function app.who() returns text language plpgsql stable set search_path = '' as $$
declare h json; ip text;
begin
  if auth.uid() is not null then return auth.uid()::text; end if;
  h := nullif(current_setting('request.headers', true), '')::json;
  ip := coalesce(h ->> 'cf-connecting-ip', trim(split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1)), '');
  return 'ip:' || md5('games' || ip);
end $$;

create function app.slow(p_what text, p_max int, p_seconds int) returns void language plpgsql set search_path = '' as $$
declare v int;
begin
  insert into app.hits as h (key, bucket) values (p_what || ' ' || app.who(), to_timestamp(floor(extract(epoch from now()) / p_seconds) * p_seconds))
    on conflict (key, bucket) do update set n = h.n + 1 returning n into v;
  if v > p_max then perform app.fail(429, 'That was a lot at once. Try again in a few minutes.'); end if;
end $$;

-- the person who is asking. Makes their profile the first time
create function app.need_user() returns uuid language plpgsql set search_path = '' as $$
declare u uuid := auth.uid(); banned boolean;
begin
  if u is null then perform app.fail(401, 'Sign in first.'); end if;
  select is_banned into banned from app.profiles where id = u;
  if not found then
    insert into app.profiles (id, username, name) values (u, 'player_' || substr(replace(u::text, '-', ''), 1, 12), 'New player') on conflict (id) do nothing;
  elsif banned then perform app.fail(403, 'This account is closed.');
  end if;
  return u;
end $$;

create function app.is_admin() returns boolean language sql stable set search_path = '' as $$
  select coalesce((select is_admin and not is_banned from app.profiles where id = auth.uid()), false) $$;

create function app.need_admin() returns void language plpgsql set search_path = '' as $$
begin if not app.is_admin() then perform app.fail(403, 'Only for admins.'); end if; end $$;

-- a name or title in one line, without control characters and without the invisible ones that turn text around
create function app.line(p text, p_max int) returns text language sql immutable set search_path = '' as $$
  select trim(left(trim(regexp_replace(coalesce(p, ''), '([[:cntrl:][:space:]]|[\x200b-\x200f]|[\x202a-\x202e]|[\x2066-\x2069])+', ' ', 'g')), p_max)) $$;

create function app.new_code() returns text language plpgsql volatile set search_path = '' as $$
declare abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; hex text; c text;
begin
  loop
    hex := replace(gen_random_uuid()::text, '-', ''); c := '';
    for i in 0..5 loop c := c || substr(abc, 1 + ('x' || substr(hex, i * 2 + 1, 2))::bit(8)::int % 31, 1); end loop;
    exit when not exists (select 1 from app.lobbies where code = c);
  end loop;
  return c;
end $$;

create function app.are_friends(a uuid, b uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from app.friends where accepted_at is not null and ((from_id = a and to_id = b) or (from_id = b and to_id = a))) $$;

create function app.is_blocked(a uuid, b uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from app.blocks where (user_id = a and target = b) or (user_id = b and target = a)) $$;

-- a lobby lives as long as its host is heard. Browsers slow hidden tabs down to one call a minute
create function app.alive(l app.lobbies) returns boolean language sql stable set search_path = '' as $$
  select l.seen_at > now() - interval '100 seconds' $$;

create function app.may_see_lobby(l app.lobbies, u uuid) returns boolean language sql stable set search_path = '' as $$
  select app.alive(l) and (l.host = u or (l.visibility = 'public' and (u is null or l.host is null or not app.is_blocked(u, l.host))) or (l.visibility = 'friends' and app.are_friends(l.host, u))) $$;

create function app.may_see_game(g app.games, u uuid) returns boolean language sql stable set search_path = '' as $$
  select g.status = 'published' or (u is not null and (coalesce(g.owner = u, false) or app.is_admin())) $$;

create function app.game_card(g app.games) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'slug', g.slug, 'title', g.title, 'tagline', g.tagline, 'developer', g.developer, 'cover', g.cover, 'shots', to_jsonb(g.shots[1:4]), 'tags', to_jsonb(g.tags),
    'min_players', g.min_players, 'max_players', g.max_players, 'published_at', g.published_at, 'featured', g.featured, 'status', g.status,
    'up', (select count(*) from app.reviews r where r.game_id = g.id and r.up and not r.hidden),
    'down', (select count(*) from app.reviews r where r.game_id = g.id and not r.up and not r.hidden),
    'playing', (select count(*) from app.profiles p where p.play_game = g.id and p.play_at > now() - interval '75 seconds'),
    'lobbies', (select count(*) from app.lobbies l where l.game_id = g.id and l.visibility = 'public' and app.alive(l) and l.players < l.max_players)) $$;

create function app.lobby_card(l app.lobbies) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'code', l.code, 'title', l.title, 'detail', l.detail, 'version', l.version, 'visibility', l.visibility, 'state', l.state,
    'players', l.players, 'max_players', l.max_players, 'created_at', l.created_at,
    'host', jsonb_build_object('name', l.host_name, 'username', (select p.username from app.profiles p where p.id = l.host)),
    'friend', app.are_friends(l.host, auth.uid()), 'mine', coalesce(l.host = auth.uid(), false),
    'game', (select jsonb_build_object('slug', g.slug, 'title', g.title, 'cover', g.cover) from app.games g where g.id = l.game_id)) $$;

-- p_near: friends and the person themself also see what they are doing right now
create function app.person(p app.profiles, p_near boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('username', p.username, 'name', p.name) || case when not p_near then '{}'::jsonb else jsonb_build_object(
    'online', p.seen_at > now() - interval '100 seconds', 'seen_at', p.seen_at,
    'playing', (select jsonb_build_object('slug', g.slug, 'title', g.title) from app.games g where g.id = p.play_game and p.play_at > now() - interval '75 seconds' and g.status = 'published'),
    'lobby', (select jsonb_build_object('code', l.code, 'players', l.players, 'max_players', l.max_players, 'game', (select jsonb_build_object('slug', g.slug, 'title', g.title) from app.games g where g.id = l.game_id))
              from app.lobbies l where l.host = p.id and l.visibility <> 'private' and app.alive(l) and l.players < l.max_players order by l.created_at desc limit 1)) end $$;

create function app.inbox(u uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'requests', (select count(*) from app.friends f where f.to_id = u and f.accepted_at is null),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'at', i.at, 'from', jsonb_build_object('username', p.username, 'name', p.name), 'lobby', app.lobby_card(l)) order by i.at desc)
      from app.invites i join app.lobbies l on l.id = i.lobby_id join app.profiles p on p.id = i.from_id
      where i.to_id = u and i.at > now() - interval '30 minutes' and app.alive(l)), '[]'::jsonb)) $$;

-- throws away what is over. Runs with every new lobby and, where pg_cron exists, every ten minutes
create function app.tidy() returns void language plpgsql set search_path = '' as $$
begin
  delete from app.lobbies where seen_at < now() - interval '5 minutes';
  delete from app.hits where bucket < now() - interval '1 day';
end $$;

-- ------------------------------------------------------------------ the store

create function public.games_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(app.game_card(g) order by g.featured desc, g.published_at desc), '[]'::jsonb) from app.games g where g.status = 'published' $$;

create function public.game_get(p_slug text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g app.games; u uuid := auth.uid(); people numeric;
begin
  select * into g from app.games where slug = p_slug;
  if not found or not app.may_see_game(g, u) then perform app.fail(404, 'There is no game here.'); end if;
  select count(*) into people from app.library l where l.game_id = g.id and l.last_played is not null;
  return app.game_card(g) || jsonb_build_object(
    'about', g.about, 'url', g.url, 'shots', to_jsonb(g.shots), 'video', g.video, 'needs', g.needs, 'mic', g.mic, 'support_url', g.support_url, 'source_url', g.source_url, 'updated_at', g.updated_at,
    'mine', coalesce(g.owner = u, false),
    'achievements', coalesce((select jsonb_agg(jsonb_build_object('key', a.key, 'secret', a.secret, 'at', x.at,
        'name', case when a.secret and x.at is null then 'Hidden achievement' else a.name end,
        'about', case when a.secret and x.at is null then 'Keep playing to find out.' else a.about end,
        'share', case when people > 0 then least(100, round(100 * (select count(*) from app.unlocks k where k.game_id = a.game_id and k.key = a.key) / people, 1)) else 0 end) order by a.sort, a.key)
      from app.achievements a left join app.unlocks x on x.game_id = a.game_id and x.key = a.key and x.user_id = u where a.game_id = g.id), '[]'::jsonb),
    'me', case when u is null then null else (select jsonb_build_object('favourite', coalesce(l.favourite, false), 'seconds', coalesce(l.seconds, 0),
        'review', (select jsonb_build_object('up', r.up, 'body', r.body, 'hidden', r.hidden) from app.reviews r where r.user_id = u and r.game_id = g.id))
      from (select 1) one left join app.library l on l.user_id = u and l.game_id = g.id) end);
end $$;

create function public.reviews_list(p_slug text, p_sort text default 'helpful', p_skip int default 0) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.j), '[]'::jsonb) from (
    select jsonb_build_object('id', r.id, 'by', jsonb_build_object('username', p.username, 'name', p.name), 'up', r.up, 'body', r.body, 'seconds', r.seconds, 'at', r.created_at, 'edited', r.updated_at > r.created_at + interval '1 minute',
      'helpful', v.n, 'voted', exists (select 1 from app.review_votes w where w.review_id = r.id and w.user_id = auth.uid()), 'mine', coalesce(r.user_id = auth.uid(), false)) as j
    from app.reviews r join app.games g on g.id = r.game_id join app.profiles p on p.id = r.user_id cross join lateral (select count(*) as n from app.review_votes w where w.review_id = r.id) v
    where g.slug = p_slug and g.status = 'published' and not r.hidden and not p.is_banned
    order by case when p_sort = 'helpful' then v.n end desc nulls last, r.created_at desc
    limit 20 offset greatest(0, p_skip)) x $$;

-- ------------------------------------------------------------------ lobbies: work with and without an account

create function public.lobby_list(p_game text default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(app.lobby_card(x.l)), '[]'::jsonb) from (
    select l from app.lobbies l join app.games g on g.id = l.game_id
    where g.status = 'published' and (p_game is null or g.slug = p_game) and app.may_see_lobby(l, auth.uid())
    order by app.are_friends(l.host, auth.uid()) desc, l.players < l.max_players desc, l.state = 'waiting' desc, l.created_at desc limit 100) x $$;

create function public.lobby_find(p_code text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l app.lobbies;
begin
  select * into l from app.lobbies where code = upper(trim(p_code));
  if not found or not app.alive(l) or (l.host is not null and auth.uid() is not null and app.is_blocked(l.host, auth.uid())) then perform app.fail(404, 'This lobby is closed.'); end if;
  return app.lobby_card(l);
end $$;

-- gives back the ticket of the host. Keep it secret: whoever has it runs the lobby
create function public.lobby_open(p_game text, p_name text default '', p_title text default '', p_max int default 2, p_visibility text default 'public', p_version text default '', p_detail text default '', p_state text default 'waiting')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); caller text := app.who(); g app.games; l app.lobbies; nm text; peer app.lobby_peers;
begin
  select * into g from app.games where slug = p_game and status <> 'hidden';
  if not found then perform app.fail(404, 'There is no game with this name.'); end if;
  if p_visibility is null or p_visibility not in ('public', 'friends', 'private') then perform app.fail(400, 'The visibility is public, friends or private.'); end if;
  perform app.slow('lobby_open', 30, 600); perform app.tidy();
  if u is not null then
    u := app.need_user(); select name into nm from app.profiles where id = u;
    delete from app.lobbies where host = u and game_id = g.id;   -- one lobby per person and game
  else
    nm := coalesce(nullif(app.line(p_name, 24), ''), 'Guest');
    if p_visibility = 'friends' then perform app.fail(401, 'Sign in to open a lobby for friends.'); end if;
    if (select count(*) from app.lobbies x where x.host is null and app.alive(x)) >= 500 then perform app.fail(429, 'There are too many guest lobbies right now. Sign in to open one.'); end if;
  end if;
  if (select count(*) from app.lobbies x where x.opened_by = caller and app.alive(x)) >= 6 then perform app.fail(429, 'You have too many open lobbies.'); end if;
  insert into app.lobbies (code, game_id, host, host_name, title, detail, version, visibility, state, max_players, opened_by)
    values (app.new_code(), g.id, u, nm, app.line(p_title, 60), app.line(p_detail, 60), app.line(p_version, 40), p_visibility, case when p_state = 'playing' then 'playing' else 'waiting' end, least(64, greatest(2, coalesce(p_max, 2))), caller) returning * into l;
  insert into app.lobby_peers (lobby_id, is_host, user_id, name) values (l.id, true, u, nm) returning * into peer;
  return jsonb_build_object('ticket', peer.ticket, 'peer', peer.id, 'lobby', app.lobby_card(l));
end $$;

create function public.lobby_update(p_ticket uuid, p_players int default null, p_max int default null, p_state text default null, p_title text default null, p_detail text default null, p_visibility text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l app.lobbies;
begin
  if p_visibility is not null and p_visibility not in ('public', 'friends', 'private') then perform app.fail(400, 'The visibility is public, friends or private.'); end if;
  update app.lobbies x set seen_at = now(), players = least(64, greatest(1, coalesce(p_players, x.players))), max_players = least(64, greatest(2, coalesce(p_max, x.max_players))), state = case when p_state in ('waiting', 'playing') then p_state else x.state end,
      title = case when p_title is null then x.title else app.line(p_title, 60) end, detail = case when p_detail is null then x.detail else app.line(p_detail, 60) end,
      visibility = case when p_visibility is null or (p_visibility = 'friends' and x.host is null) then x.visibility else p_visibility end
    from app.lobby_peers p where p.ticket = p_ticket and p.is_host and x.id = p.lobby_id returning x.* into l;
  if not found then perform app.fail(410, 'This lobby is closed.'); end if;
  return app.lobby_card(l);
end $$;

create function public.lobby_join(p_code text, p_name text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); l app.lobbies; nm text; peer app.lobby_peers; host_peer bigint;
begin
  perform app.slow('lobby_join', 60, 600);
  select * into l from app.lobbies where code = upper(trim(p_code)) for update;
  if not found or not app.alive(l) then perform app.fail(404, 'This lobby is closed.'); end if;
  if u is not null then u := app.need_user(); select name into nm from app.profiles where id = u; else nm := coalesce(nullif(app.line(p_name, 24), ''), 'Guest'); end if;
  if u is not null and l.host is not null and app.is_blocked(l.host, u) then perform app.fail(404, 'This lobby is closed.'); end if;
  if l.players >= l.max_players then perform app.fail(409, 'This lobby is full.'); end if;
  if (select count(*) from app.lobby_peers p where p.lobby_id = l.id and not p.is_host and p.joined_at > now() - interval '1 minute') >= 20 then perform app.fail(429, 'Too many people are joining at once. Try again in a minute.'); end if;
  select id into host_peer from app.lobby_peers where lobby_id = l.id and is_host;
  insert into app.lobby_peers (lobby_id, user_id, name) values (l.id, u, nm) returning * into peer;
  insert into app.lobby_signals (lobby_id, from_peer, to_peer, kind, data) values (l.id, peer.id, host_peer, 'join', jsonb_build_object('name', nm, 'username', (select username from app.profiles where id = u))::text);
  if u is not null then delete from app.invites where lobby_id = l.id and to_id = u; end if;
  return jsonb_build_object('ticket', peer.ticket, 'peer', peer.id, 'host', host_peer, 'lobby', app.lobby_card(l));
end $$;

-- guests write to the host, the host writes to one guest
create function public.lobby_send(p_ticket uuid, p_data text, p_to bigint default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p app.lobby_peers; target bigint;
begin
  select * into p from app.lobby_peers where ticket = p_ticket;
  if not found then perform app.fail(410, 'This lobby is closed.'); end if;
  if char_length(p_data) > 16000 then perform app.fail(413, 'This message is too long. The limit is 16000 characters.'); end if;
  select id into target from app.lobby_peers where lobby_id = p.lobby_id and is_host = not p.is_host and (not p.is_host or id = p_to);
  if target is null then perform app.fail(404, 'This player has left.'); end if;
  if (select count(*) from app.lobby_signals where to_peer = target) >= 200 then perform app.fail(429, 'The other side does not pick up its messages.'); end if;
  insert into app.lobby_signals (lobby_id, from_peer, to_peer, kind, data) values (p.lobby_id, p.id, target, 'data', coalesce(p_data, ''));
  return '{"ok": true}'::jsonb;
end $$;

-- gives what came in after message number p_after, and tells the server that you are still there
create function public.lobby_poll(p_ticket uuid, p_after bigint default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p app.lobby_peers; l app.lobbies;
begin
  select * into p from app.lobby_peers where ticket = p_ticket;
  if found then select * into l from app.lobbies where id = p.lobby_id; end if;
  if l.id is null or (not p.is_host and not app.alive(l)) then perform app.fail(410, 'This lobby is closed.'); end if;
  if p.is_host and l.seen_at < now() - interval '10 seconds' then update app.lobbies set seen_at = now() where id = l.id; end if;
  if p_after > 0 then delete from app.lobby_signals where to_peer = p.id and id <= p_after; end if;
  return jsonb_build_object('players', l.players, 'max_players', l.max_players, 'messages', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'from', s.from_peer, 'kind', s.kind, 'data', s.data) order by s.id)
    from (select * from app.lobby_signals where to_peer = p.id and id > p_after order by id limit 50) s), '[]'::jsonb));
end $$;

create function public.lobby_leave(p_ticket uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p app.lobby_peers;
begin
  select * into p from app.lobby_peers where ticket = p_ticket;
  if found and p.is_host then delete from app.lobbies where id = p.lobby_id;
  elsif found then
    insert into app.lobby_signals (lobby_id, from_peer, to_peer, kind) select p.lobby_id, p.id, h.id, 'leave' from app.lobby_peers h where h.lobby_id = p.lobby_id and h.is_host;
    delete from app.lobby_peers where id = p.id;
  end if;
  return '{"ok": true}'::jsonb;
end $$;

-- ------------------------------------------------------------------ me

create function public.me() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user();
begin
  update app.profiles set seen_at = now() where id = u;
  return (select jsonb_build_object('username', p.username, 'name', p.name, 'bio', p.bio, 'named', p.named, 'show_to', p.show_to, 'admin', p.is_admin, 'inbox', app.inbox(u)) from app.profiles p where p.id = u);
end $$;

create function public.me_update(p_name text, p_username text, p_bio text default '', p_show_to text default 'everyone') returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); nm text := app.line(p_name, 24); un text := lower(trim(coalesce(p_username, '')));
begin
  if nm = '' then perform app.fail(400, 'Type a name.'); end if;
  if un !~ '^[a-z0-9_]{3,20}$' then perform app.fail(400, 'The username needs 3 to 20 letters, digits or _.'); end if;
  if exists (select 1 from app.profiles where username = un and id <> u) then perform app.fail(409, 'Somebody already has this username.'); end if;
  update app.profiles set name = nm, username = un, bio = left(trim(coalesce(p_bio, '')), 300), show_to = case when p_show_to = 'friends' then 'friends' else 'everyone' end, named = true where id = u;
  return public.me();
exception when unique_violation then perform app.fail(409, 'Somebody already has this username.'); return null;
end $$;

-- the heartbeat of a signed-in page, about every 30 seconds. With a game it also counts the playtime: the time since the last beat, so nobody can send hours at once
create function public.beat(p_game text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); p app.profiles; g app.games; add int := 0; goes_on boolean;
begin
  select * into p from app.profiles where id = u for update;
  update app.profiles set seen_at = now() where id = u;
  if p_game is not null then
    select * into g from app.games where slug = p_game;
    if found and app.may_see_game(g, u) then
      goes_on := coalesce(p.play_game = g.id and p.play_at > now() - interval '75 seconds', false);
      if goes_on then add := floor(extract(epoch from now() - p.play_at)); end if;
      insert into app.library as l (user_id, game_id, seconds, last_played) values (u, g.id, add, now())
        on conflict (user_id, game_id) do update set seconds = l.seconds + excluded.seconds, last_played = now();
      update app.profiles set play_game = g.id, play_at = case when goes_on then p.play_at + make_interval(secs => add) else now() end where id = u;
    end if;
  end if;
  return app.inbox(u);
end $$;

create function public.library() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user();
begin
  return coalesce((select jsonb_agg(app.game_card(g) || jsonb_build_object('favourite', l.favourite, 'seconds', l.seconds, 'last_played', l.last_played,
      'achievements', (select count(*) from app.achievements a where a.game_id = g.id), 'unlocked', (select count(*) from app.unlocks k where k.game_id = g.id and k.user_id = u)) order by l.favourite desc, l.last_played desc nulls last)
    from app.library l join app.games g on g.id = l.game_id where l.user_id = u and app.may_see_game(g, u)), '[]'::jsonb);
end $$;

create function public.favourite_set(p_slug text, p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); g bigint;
begin
  select id into g from app.games where slug = p_slug and status = 'published';
  if g is null then perform app.fail(404, 'There is no game here.'); end if;
  insert into app.library (user_id, game_id, favourite) values (u, g, coalesce(p_on, false)) on conflict (user_id, game_id) do update set favourite = excluded.favourite;
  delete from app.library where user_id = u and game_id = g and not favourite and last_played is null;
  return jsonb_build_object('favourite', coalesce(p_on, false));
end $$;

create function public.achievement_unlock(p_game text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); a app.achievements; fresh boolean;
begin
  select x.* into a from app.achievements x join app.games g on g.id = x.game_id where g.slug = p_game and x.key = p_key and app.may_see_game(g, u);
  if not found then perform app.fail(404, 'This game has no achievement with the key ' || coalesce(p_key, '') || '.'); end if;
  insert into app.unlocks (user_id, game_id, key) values (u, a.game_id, a.key) on conflict do nothing; fresh := found;
  return jsonb_build_object('key', a.key, 'name', a.name, 'about', a.about, 'new', fresh);
end $$;

create function public.account_delete() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user();
begin
  update app.games set status = 'hidden', note = 'The account of the owner was deleted.' where owner = u;
  delete from auth.users where id = u;   -- everything else hangs on this row and goes with it
  return '{"ok": true}'::jsonb;
end $$;

-- ------------------------------------------------------------------ friends

create function public.friends_list() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user();
begin
  return jsonb_build_object(
    'friends', coalesce((select jsonb_agg(app.person(p, true) order by p.seen_at > now() - interval '100 seconds' desc, lower(p.name)) from app.friends f join app.profiles p on p.id = case when f.from_id = u then f.to_id else f.from_id end where f.accepted_at is not null and u in (f.from_id, f.to_id)), '[]'::jsonb),
    'incoming', coalesce((select jsonb_agg(app.person(p, false) order by f.asked_at desc) from app.friends f join app.profiles p on p.id = f.from_id where f.accepted_at is null and f.to_id = u), '[]'::jsonb),
    'outgoing', coalesce((select jsonb_agg(app.person(p, false) order by f.asked_at desc) from app.friends f join app.profiles p on p.id = f.to_id where f.accepted_at is null and f.from_id = u), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(app.person(p, false) order by p.username) from app.blocks b join app.profiles p on p.id = b.target where b.user_id = u), '[]'::jsonb));
end $$;

create function public.friend_request(p_username text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); t uuid; f app.friends;
begin
  perform app.slow('friend_request', 30, 3600);
  select id into t from app.profiles where username = lower(trim(leading '@' from trim(p_username))) and not is_banned;
  if t is null or app.is_blocked(u, t) then perform app.fail(404, 'Nobody has this username.'); end if;
  if t = u then perform app.fail(400, 'That is you.'); end if;
  select * into f from app.friends where (from_id = u and to_id = t) or (from_id = t and to_id = u);
  if found and f.accepted_at is not null then return '{"state": "friends"}'::jsonb; end if;
  if found and f.to_id = u then update app.friends set accepted_at = now() where from_id = t and to_id = u; return '{"state": "friends"}'::jsonb; end if;
  insert into app.friends (from_id, to_id) values (u, t) on conflict do nothing;
  return '{"state": "sent"}'::jsonb;
end $$;

create function public.friend_answer(p_username text, p_yes boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); t uuid;
begin
  select id into t from app.profiles where username = lower(p_username);
  if p_yes then update app.friends set accepted_at = now() where from_id = t and to_id = u and accepted_at is null; else delete from app.friends where from_id = t and to_id = u and accepted_at is null; end if;
  return public.friends_list();
end $$;

-- ends a friendship, or takes a request back
create function public.friend_remove(p_username text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); t uuid;
begin
  select id into t from app.profiles where username = lower(p_username);
  delete from app.friends where (from_id = u and to_id = t) or (from_id = t and to_id = u);
  delete from app.invites where (from_id = u and to_id = t) or (from_id = t and to_id = u);
  return public.friends_list();
end $$;

create function public.friend_block(p_username text, p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); t uuid;
begin
  select id into t from app.profiles where username = lower(p_username) and id <> u;
  if t is null then perform app.fail(404, 'Nobody has this username.'); end if;
  if p_on then perform public.friend_remove(p_username); insert into app.blocks (user_id, target) values (u, t) on conflict do nothing; else delete from app.blocks where user_id = u and target = t; end if;
  return public.friends_list();
end $$;

create function public.invite_send(p_username text, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); t uuid; l app.lobbies;
begin
  perform app.slow('invite_send', 60, 600);
  select id into t from app.profiles where username = lower(p_username);
  if t is null or not app.are_friends(u, t) then perform app.fail(403, 'You can only invite friends.'); end if;
  select * into l from app.lobbies where code = upper(trim(p_code));
  if not found or not app.alive(l) then perform app.fail(404, 'This lobby is closed.'); end if;
  insert into app.invites (from_id, to_id, lobby_id) values (u, t, l.id) on conflict (from_id, to_id, lobby_id) do update set at = now();
  return '{"ok": true}'::jsonb;
end $$;

create function public.invite_clear(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user();
begin delete from app.invites where id = p_id and to_id = u; return app.inbox(u); end $$;

create function public.profile_get(p_username text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); p app.profiles; f app.friends; is_near boolean; shown boolean;
begin
  select * into p from app.profiles where username = lower(trim(p_username)) and not is_banned;
  if not found or (u is not null and exists (select 1 from app.blocks where user_id = p.id and target = u)) then perform app.fail(404, 'Nobody has this username.'); end if;
  if u is not null then select * into f from app.friends where (from_id = u and to_id = p.id) or (from_id = p.id and to_id = u); end if;
  is_near := coalesce(p.id = u, false) or f.accepted_at is not null; shown := is_near or p.show_to = 'everyone';
  return app.person(p, is_near) || jsonb_build_object('bio', p.bio, 'since', p.created_at, 'open', shown,
    'state', case when p.id = u then 'me' when f.accepted_at is not null then 'friends' when f.from_id = u then 'sent' when f.to_id = u then 'asked' else 'none' end,
    'blocked', u is not null and exists (select 1 from app.blocks where user_id = u and target = p.id),
    'games', case when not shown then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('slug', g.slug, 'title', g.title, 'cover', g.cover, 'favourite', l.favourite, 'seconds', l.seconds, 'last_played', l.last_played,
        'achievements', (select count(*) from app.achievements a where a.game_id = g.id), 'unlocked', (select count(*) from app.unlocks k where k.game_id = g.id and k.user_id = p.id)) order by l.seconds desc)
      from app.library l join app.games g on g.id = l.game_id where l.user_id = p.id and g.status = 'published'), '[]'::jsonb) end,
    'unlocks', case when not shown then '[]'::jsonb else coalesce((select jsonb_agg(x.j) from (select jsonb_build_object('name', a.name, 'about', a.about, 'at', k.at, 'game', jsonb_build_object('slug', g.slug, 'title', g.title)) as j
      from app.unlocks k join app.achievements a on a.game_id = k.game_id and a.key = k.key join app.games g on g.id = k.game_id where k.user_id = p.id and g.status = 'published' order by k.at desc limit 12) x), '[]'::jsonb) end);
end $$;

-- ------------------------------------------------------------------ reviews and reports

create function public.review_save(p_slug text, p_up boolean, p_body text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); g app.games; played int;
begin
  perform app.slow('review_save', 20, 3600);
  select * into g from app.games where slug = p_slug and status = 'published';
  if not found then perform app.fail(404, 'There is no game here.'); end if;
  if p_up is null then perform app.fail(400, 'Say whether you recommend the game.'); end if;
  if g.owner = u then perform app.fail(403, 'You cannot review your own game.'); end if;
  select seconds into played from app.library where user_id = u and game_id = g.id;
  if coalesce(played, 0) < 300 then perform app.fail(403, 'Play the game for five minutes first, then write your review.'); end if;
  insert into app.reviews (user_id, game_id, up, body, seconds) values (u, g.id, p_up, left(trim(coalesce(p_body, '')), 2000), played)
    on conflict (user_id, game_id) do update set up = excluded.up, body = excluded.body, seconds = excluded.seconds, updated_at = now();
  return '{"ok": true}'::jsonb;
end $$;

create function public.review_delete(p_slug text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user();
begin delete from app.reviews r using app.games g where g.id = r.game_id and g.slug = p_slug and r.user_id = u and not r.hidden; return '{"ok": true}'::jsonb; end $$;

create function public.review_helpful(p_id bigint, p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); r app.reviews;
begin
  select * into r from app.reviews where id = p_id and not hidden;
  if not found then perform app.fail(404, 'This review is gone.'); end if;
  if r.user_id = u then perform app.fail(403, 'This is your own review.'); end if;
  if p_on then insert into app.review_votes (user_id, review_id) values (u, p_id) on conflict do nothing; else delete from app.review_votes where user_id = u and review_id = p_id; end if;
  return jsonb_build_object('helpful', (select count(*) from app.review_votes where review_id = p_id), 'voted', coalesce(p_on, false));
end $$;

create function public.report(p_kind text, p_target text, p_reason text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); says text;
begin
  perform app.slow('report', 20, 3600);
  says := case p_kind
    when 'game' then (select g.title || ': ' || g.tagline from app.games g where g.slug = p_target and g.status = 'published')
    when 'review' then (select p.username || ' on ' || g.title || ': ' || r.body from app.reviews r join app.profiles p on p.id = r.user_id join app.games g on g.id = r.game_id where r.id::text = p_target)
    when 'player' then (select p.username || ' (' || p.name || '): ' || p.bio from app.profiles p where p.username = p_target)
    when 'lobby' then (select l.host_name || ': ' || l.title || ' ' || l.detail from app.lobbies l where l.code = p_target) end;
  if says is null then perform app.fail(404, 'It is already gone.'); end if;
  insert into app.reports (by_id, kind, target, excerpt, reason) values (u, p_kind, p_target, left(says, 2200), left(trim(coalesce(p_reason, '')), 500));
  return '{"ok": true}'::jsonb;
end $$;

-- ------------------------------------------------------------------ for people who make games

create function app.game_full(g app.games) returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(g) - 'id' - 'owner' || jsonb_build_object('achievements', coalesce((select jsonb_agg(jsonb_build_object('key', a.key, 'name', a.name, 'about', a.about, 'secret', a.secret) order by a.sort, a.key) from app.achievements a where a.game_id = g.id), '[]'::jsonb)) $$;

create function public.my_games() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user();
begin return coalesce((select jsonb_agg(app.game_full(g) || jsonb_build_object('card', app.game_card(g)) order by g.created_at desc) from app.games g where g.owner = u), '[]'::jsonb); end $$;

-- p_slug empty: a new game. p_submit: send it to the review. Without it the game stays a draft that only its owner sees
create function public.game_save(p_slug text, p_data jsonb, p_submit boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := app.need_user(); boss boolean := app.is_admin(); g app.games; old app.games; a jsonb; n int := 0; keys text[] := '{}'; s text; pic text;
  img constant text := '^([0-9a-f]{8}-[0-9a-f-]{27}/[a-z0-9-]{1,60}\.(webp|jpg|png)|/img/[a-z0-9/_-]{1,100}\.(webp|jpg|png))$';
  link constant text := '^https://[^[:space:]<>"'']+$';
begin
  perform app.slow('game_save', 120, 3600);
  if coalesce(p_slug, '') <> '' then
    select * into old from app.games where slug = p_slug and (owner = u or boss) for update;
    if not found then perform app.fail(404, 'You have no game with this address.'); end if;
    if old.status = 'hidden' and not boss then perform app.fail(403, 'This game was taken down. ' || old.note); end if;
    g := old;
  else
    if (select count(*) from app.games where owner = u) >= 20 then perform app.fail(403, 'One account can have 20 games.'); end if;
    s := trim(both '-' from left(regexp_replace(lower(translate(app.line(p_data ->> 'title', 60), 'çğıöşüÇĞİÖŞÜáàâäãéèêëíìîïóòôõúùûñß', 'cgiosucgiosuaaaaaeeeeiiiioooouuuns')), '[^a-z0-9]+', '-', 'g'), 32));
    if char_length(s) < 3 then s := trim(both '-' from 'game-' || s); end if;
    while exists (select 1 from app.games where slug = s) loop n := n + 1; s := trim(both '-' from left(regexp_replace(s, '-[0-9]+$', ''), 34)) || '-' || (n + 1); end loop;
    g.slug := s; g.owner := u; g.status := 'draft';
  end if;

  g.title := app.line(p_data ->> 'title', 60); g.tagline := app.line(p_data ->> 'tagline', 160); g.about := left(trim(coalesce(p_data ->> 'about', '')), 8000); g.needs := app.line(p_data ->> 'needs', 120);
  g.developer := coalesce(nullif(app.line(p_data ->> 'developer', 40), ''), (select name from app.profiles where id = u));
  g.url := trim(coalesce(p_data ->> 'url', '')); g.support_url := trim(coalesce(p_data ->> 'support_url', '')); g.source_url := trim(coalesce(p_data ->> 'source_url', ''));
  g.video := trim(coalesce(p_data ->> 'video', '')); g.cover := trim(coalesce(p_data ->> 'cover', '')); g.mic := coalesce((p_data ->> 'mic')::boolean, false);
  g.min_players := least(64, greatest(1, coalesce((p_data ->> 'min_players')::int, 1))); g.max_players := least(64, greatest(g.min_players, coalesce((p_data ->> 'max_players')::int, 1)));
  g.shots := coalesce((select array_agg(x) from (select jsonb_array_elements_text(coalesce(p_data -> 'shots', '[]')) as x limit 10) q), '{}');
  g.tags := coalesce((select array_agg(distinct lower(app.line(x, 20))) from (select jsonb_array_elements_text(coalesce(p_data -> 'tags', '[]')) as x limit 8) q where app.line(x, 20) <> ''), '{}');

  if char_length(g.title) < 2 then perform app.fail(400, 'The game needs a title.'); end if;
  if greatest(char_length(g.url), char_length(g.support_url), char_length(g.source_url)) > 300 then perform app.fail(400, 'A link can have 300 characters.'); end if;
  if g.url !~ link and g.url !~ '^http://localhost(:[0-9]+)?(/[^[:space:]<>"'']*)?$' then perform app.fail(400, 'The address of the game has to start with https://.'); end if;
  if g.url ~* '^https://games\.bilalguvenc\.com' then perform app.fail(400, 'The game needs its own address, not one on this site.'); end if;
  if (g.support_url <> '' and g.support_url !~ link) or (g.source_url <> '' and g.source_url !~ link) then perform app.fail(400, 'Links have to start with https://.'); end if;
  if g.video <> '' and g.video !~ '^[A-Za-z0-9_-]{11}$' and not (boss and g.video ~ '^/img/[a-z0-9/_-]+\.mp4$') then perform app.fail(400, 'The trailer has to be a YouTube video.'); end if;
  foreach pic in array g.shots || case when g.cover = '' then '{}'::text[] else array[g.cover] end loop
    if pic !~ img or (not boss and split_part(pic, '/', 1) <> u::text and not coalesce(pic = old.cover or pic = any (old.shots), false)) then perform app.fail(400, 'One of the pictures was not uploaded here.'); end if;
  end loop;

  if p_submit then
    if g.url !~ link then perform app.fail(400, 'A game on localhost can only be a draft. Put it online first.'); end if;
    if g.cover = '' or g.tagline = '' or char_length(g.about) < 40 then perform app.fail(400, 'Before others can see it, the game needs a cover picture, one line that sums it up and a description.'); end if;
    if boss then g.status := 'published'; elsif g.status = 'draft' then g.status := 'pending'; end if;
  end if;
  -- the address and the microphone are what a player trusts us with, so a change of those is looked at again
  if old.status = 'published' and not boss and (g.url <> old.url or (g.mic and not old.mic)) then g.status := 'pending'; end if;
  if g.status <> 'draft' and g.url !~ link then perform app.fail(400, 'A game on localhost can only be a draft. Put it online first.'); end if;

  if old.id is null then
    insert into app.games (slug, owner, developer, title, url, status) values (g.slug, g.owner, g.developer, g.title, g.url, g.status) returning id into g.id;
  end if;
  update app.games set developer = g.developer, title = g.title, tagline = g.tagline, about = g.about, url = g.url, cover = g.cover, shots = g.shots, video = g.video, tags = g.tags, min_players = g.min_players, max_players = g.max_players,
    needs = g.needs, mic = g.mic, support_url = g.support_url, source_url = g.source_url, status = g.status, updated_at = now(), published_at = case when g.status = 'published' then coalesce(old.published_at, now()) else old.published_at end where id = g.id returning * into g;

  n := 0;
  for a in select * from jsonb_array_elements(coalesce(p_data -> 'achievements', '[]')) loop
    n := n + 1; if n > 60 then perform app.fail(400, 'A game can have 60 achievements.'); end if;
    s := coalesce(a ->> 'key', '');
    if s !~ '^[a-z0-9][a-z0-9-]{0,39}$' then perform app.fail(400, 'The key of an achievement has small letters, digits and -. This one does not: ' || left(s, 40)); end if;
    if app.line(a ->> 'name', 60) = '' then perform app.fail(400, 'The achievement ' || s || ' needs a name.'); end if;
    keys := keys || s;
    insert into app.achievements (game_id, key, name, about, secret, sort) values (g.id, s, app.line(a ->> 'name', 60), app.line(a ->> 'about', 160), coalesce((a ->> 'secret')::boolean, false), n)
      on conflict (game_id, key) do update set name = excluded.name, about = excluded.about, secret = excluded.secret, sort = excluded.sort;
  end loop;
  delete from app.achievements where game_id = g.id and key <> all (keys);
  return app.game_full(g);
end $$;

create function public.game_delete(p_slug text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user();
begin
  delete from app.games where slug = p_slug and owner = u and status <> 'hidden';
  if not found then perform app.fail(404, 'You have no game with this address.'); end if;
  return '{"ok": true}'::jsonb;
end $$;

-- ------------------------------------------------------------------ for the admin

create function public.admin_queue() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.need_admin();
  return jsonb_build_object(
    'games', coalesce((select jsonb_agg(app.game_full(g) || jsonb_build_object('by', (select username from app.profiles where id = g.owner)) order by g.status = 'pending' desc, g.updated_at desc) from app.games g where g.status <> 'draft'), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'target', r.target, 'excerpt', r.excerpt, 'reason', r.reason, 'at', r.created_at, 'by', (select username from app.profiles where id = r.by_id)) order by r.created_at) from app.reports r where r.done_at is null), '[]'::jsonb));
end $$;

create function public.admin_game(p_slug text, p_status text, p_note text default '', p_featured int default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.need_admin();
  update app.games set status = p_status, note = left(coalesce(p_note, ''), 500), featured = coalesce(p_featured, featured), published_at = case when p_status = 'published' then coalesce(published_at, now()) else published_at end where slug = p_slug;
  return public.admin_queue();
end $$;

-- p_remove takes the reported thing away: hides the game or review, closes the lobby or the account
create function public.admin_report(p_id bigint, p_remove boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r app.reports;
begin
  perform app.need_admin();
  select * into r from app.reports where id = p_id;
  if p_remove then
    if r.kind = 'game' then update app.games set status = 'hidden', note = 'Taken down after a report.' where slug = r.target;
    elsif r.kind = 'review' then update app.reviews set hidden = true where id::text = r.target;
    elsif r.kind = 'lobby' then delete from app.lobbies where code = r.target;
    elsif r.kind = 'player' then update app.profiles set is_banned = true where username = r.target and not is_admin; delete from app.lobbies where host in (select id from app.profiles where username = r.target and is_banned);
    end if;
  end if;
  update app.reports set done_at = now() where kind = r.kind and target = r.target and done_at is null;
  return public.admin_queue();
end $$;

-- ------------------------------------------------------------------ pictures of the games

create function public.may_upload(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and p_name ~ '^[0-9a-f-]{36}/[a-z0-9-]{1,60}\.(webp|jpg|png)$' and split_part(p_name, '/', 1) = auth.uid()::text
    and (select count(*) from storage.objects o where o.bucket_id = 'media' and o.name like auth.uid()::text || '/%') < 200 $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('media', 'media', true, 2097152, array['image/webp', 'image/jpeg', 'image/png']) on conflict (id) do nothing;
create policy "people upload pictures into their own folder" on storage.objects for insert to authenticated with check (bucket_id = 'media' and public.may_upload(name));

-- ------------------------------------------------------------------ who may call what

do $$
declare
  everybody constant text[] := array['games_list', 'game_get', 'reviews_list', 'lobby_list', 'lobby_find', 'lobby_open', 'lobby_update', 'lobby_join', 'lobby_send', 'lobby_poll', 'lobby_leave', 'profile_get'];
  members constant text[] := array['me', 'me_update', 'beat', 'library', 'favourite_set', 'achievement_unlock', 'account_delete', 'friends_list', 'friend_request', 'friend_answer', 'friend_remove', 'friend_block', 'invite_send', 'invite_clear',
    'review_save', 'review_delete', 'review_helpful', 'report', 'my_games', 'game_save', 'game_delete', 'admin_queue', 'admin_game', 'admin_report', 'may_upload'];
  f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any (everybody || members) loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    execute 'grant execute on function ' || f.sig || ' to authenticated' || case when f.proname = any (everybody) then ', anon' else '' end;
  end loop;
end $$;
revoke all on all tables in schema app from public, anon, authenticated;
revoke all on all functions in schema app from public, anon, authenticated;

-- on Supabase a small clock throws away dead lobbies. Without pg_cron it happens with every new lobby
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('games-tidy', '*/10 * * * *', 'select app.tidy()');
  end if;
exception when others then raise notice 'No clock: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';

-- A game can be linked to a project on easyqa.io. Its owner, and nobody else, then sees the numbers on this site.
-- Every game has its own link, so games may belong to different EasyQA accounts. The token stays in here: no answer carries it.

create extension if not exists http with schema extensions;

create table app.easyqa (
  game_id    bigint primary key references app.games (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,   -- who linked it. If the game gets another owner, the link is dead
  token      text not null,
  project    uuid not null,
  name       text not null default '',
  account    text not null default '',
  expires_at timestamptz,
  linked_at  timestamptz not null default now(),
  stats      jsonb,
  stats_at   timestamptz
);
alter table app.easyqa enable row level security;

-- one question to EasyQA: { status, body }. status 0 = no answer
create function app.easyqa_get(p_path text, p_token text) returns jsonb language plpgsql set search_path = '' as $$
declare r extensions.http_response;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '2500');
  r := extensions.http(row('GET', 'https://api.easyqa.io/v1' || p_path, array[extensions.http_header('Authorization', 'Bearer ' || p_token)], null, null)::extensions.http_request);
  return jsonb_build_object('status', r.status, 'body', case when r.status = 200 then r.content::jsonb end);
exception when others then return '{"status": 0}'::jsonb;
end $$;

create function app.easyqa_game(p_slug text) returns app.games language plpgsql stable set search_path = '' as $$
declare g app.games; u uuid := auth.uid();
begin
  select * into g from app.games where slug = p_slug and owner = u;
  if not found then perform app.fail(404, 'You have no game with this address.'); end if;
  return g;
end $$;

-- what the owner sees. Asks EasyQA at most every five minutes, and keeps the last numbers when it does not answer
create function public.easyqa_get(p_slug text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); g app.games := app.easyqa_game(p_slug); q app.easyqa; n jsonb; a jsonb; state text := 'ok';
begin
  select * into q from app.easyqa where game_id = g.id and user_id = u;
  if not found then return '{"linked": false}'::jsonb; end if;
  if q.stats_at is null or q.stats_at < now() - interval '5 minutes' then
    perform app.slow('easyqa_get', 120, 3600);
    n := app.easyqa_get('/projects/' || q.project || '/counts', q.token);
    if (n ->> 'status')::int = 200 then
      a := app.easyqa_get('/projects/' || q.project || '/analytics/overview', q.token);
      q.stats := jsonb_build_object('reports', n #> '{body,newReports}', 'crashes', n #> '{body,crashGroups}', 'sessions', a #> '{body,sessions,current}', 'players', a #> '{body,players,current}', 'minutes', a #> '{body,avgSessionMinutes}', 'crash_free', a #> '{body,crashFree,overall,rate}');
      q.stats_at := now(); update app.easyqa set stats = q.stats, stats_at = q.stats_at where game_id = g.id;
    else state := case when (n ->> 'status')::int in (401, 403, 404) then 'refused' else 'silent' end;
    end if;
  end if;
  return jsonb_build_object('linked', true, 'state', state, 'project', q.project, 'name', q.name, 'account', q.account, 'expires_at', q.expires_at, 'stats', q.stats, 'stats_at', q.stats_at);
end $$;

create function public.easyqa_link(p_slug text, p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); g app.games := app.easyqa_game(p_slug); t text := trim(coalesce(p_token, '')); r jsonb; c jsonb; p text;
begin
  perform app.slow('easyqa_link', 20, 3600);
  if t !~ '^eqa_pat_[0-9A-Za-z]{30,60}$' then perform app.fail(400, 'This is not an access token. It starts with eqa_pat_.'); end if;
  r := app.easyqa_get('/me', t); c := r #> '{body,credential}';
  if (r ->> 'status')::int = 401 then perform app.fail(400, 'EasyQA does not know this token, or it has expired.'); end if;
  if (r ->> 'status')::int <> 200 or c ->> 'type' is distinct from 'pat' then perform app.fail(502, 'EasyQA does not answer right now. Try again in a minute.'); end if;
  if jsonb_typeof(c -> 'projectIds') is distinct from 'array' or jsonb_array_length(c -> 'projectIds') <> 1 then perform app.fail(400, 'Make a token for one project only: the one of this game.'); end if;
  if exists (select 1 from jsonb_array_elements_text(c -> 'scopes') s where s !~ ':read$') then perform app.fail(400, 'This token may change things. Make one that can only read.'); end if;
  if not c -> 'scopes' ? 'projects:read' then perform app.fail(400, 'The token needs "See projects".'); end if;
  p := c #>> '{projectIds,0}';
  insert into app.easyqa (game_id, user_id, token, project, name, account, expires_at)
    values (g.id, u, t, p::uuid, app.line((select m ->> 'name' from jsonb_array_elements(r #> '{body,memberships,projects}') m where m ->> 'id' = p), 80), app.line(r #>> '{body,user,email}', 254), (c ->> 'expiresAt')::timestamptz)
    on conflict (game_id) do update set user_id = excluded.user_id, token = excluded.token, project = excluded.project, name = excluded.name, account = excluded.account, expires_at = excluded.expires_at, linked_at = now(), stats = null, stats_at = null;
  return public.easyqa_get(p_slug);
end $$;

create function public.easyqa_unlink(p_slug text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); g app.games := app.easyqa_game(p_slug);
begin delete from app.easyqa where game_id = g.id; return '{"linked": false}'::jsonb; end $$;

revoke all on table app.easyqa from public, anon, authenticated;
revoke all on function app.easyqa_get(text, text), app.easyqa_game(text), public.easyqa_get(text), public.easyqa_link(text, text), public.easyqa_unlink(text) from public, anon, authenticated;
grant execute on function public.easyqa_get(text), public.easyqa_link(text, text), public.easyqa_unlink(text) to authenticated;

notify pgrst, 'reload schema';

-- EasyQA is linked with the account, on a page of EasyQA where one presses Allow. Nobody copies a token any more.
-- An account here can be linked with several accounts there (a company often wants its own), and every game picks its project from them.
-- Run once, after 20261225000000_easyqa.sql. Links made with a token are gone after it.

drop function public.easyqa_get(text), public.easyqa_link(text, text), public.easyqa_unlink(text), app.easyqa_get(text, text);
drop table app.easyqa;

create table app.easyqa_accounts (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  email      text not null,
  token      text not null,                       -- never in an answer
  expires_at timestamptz,
  linked_at  timestamptz not null default now(),
  unique (user_id, email)
);
-- somebody is on the way to EasyQA and back
create table app.easyqa_visits (
  state    text primary key,
  user_id  uuid not null references auth.users (id) on delete cascade,
  verifier text not null,
  at       timestamptz not null default now()
);
create table app.easyqa (
  game_id  bigint primary key references app.games (id) on delete cascade,
  account  bigint not null references app.easyqa_accounts (id) on delete cascade,
  project  uuid not null,
  name     text not null default '',
  stats    jsonb,
  stats_at timestamptz
);
create index on app.easyqa (account);
alter table app.easyqa_accounts enable row level security; alter table app.easyqa_visits enable row level security; alter table app.easyqa enable row level security;

-- one question to EasyQA: { status, body }. status 0 = no answer
create function app.easyqa_ask(p_path text, p_token text, p_body jsonb default null) returns jsonb language plpgsql set search_path = '' as $$
declare r extensions.http_response;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', case when p_body is null then '2500' else '6000' end);
  r := extensions.http(row(case when p_body is null then 'GET' else 'POST' end, 'https://api.easyqa.io/v1' || p_path,
    case when p_token is null then array[]::extensions.http_header[] else array[extensions.http_header('Authorization', 'Bearer ' || p_token)] end,
    case when p_body is null then null else 'application/json' end, p_body::text)::extensions.http_request);
  return jsonb_build_object('status', r.status, 'body', case when r.status = 200 then r.content::jsonb end);
exception when others then return '{"status": 0}'::jsonb;
end $$;

-- the projects an EasyQA account can open, or null when it does not answer
create function app.easyqa_projects(a app.easyqa_accounts) returns jsonb language plpgsql set search_path = '' as $$
declare r jsonb := app.easyqa_ask('/me', a.token);
begin
  if (r ->> 'status')::int <> 200 then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('account', a.id, 'email', a.email, 'id', p ->> 'id', 'name', app.line(p ->> 'name', 80)) order by lower(p ->> 'name')) from jsonb_array_elements(r #> '{body,memberships,projects}') p), '[]'::jsonb);
end $$;

create function public.easyqa_accounts() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'email', a.email, 'expires_at', a.expires_at,
    'games', (select coalesce(jsonb_agg(g.title order by g.title), '[]'::jsonb) from app.easyqa q join app.games g on g.id = q.game_id where q.account = a.id and g.owner = u)) order by a.linked_at) from app.easyqa_accounts a where a.user_id = u), '[]'::jsonb);
end $$;

-- the address of the page where one presses Allow
create function public.easyqa_start() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); v text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); s text := 's' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  perform app.slow('easyqa_start', 20, 3600);
  if not exists (select 1 from app.games where owner = u) then perform app.fail(403, 'EasyQA is for people who publish a game here.'); end if;
  delete from app.easyqa_visits where at < now() - interval '1 hour';
  insert into app.easyqa_visits (state, user_id, verifier) values (s, u, v);
  return jsonb_build_object('url', 'https://app.easyqa.io/authorize?client_id=games.bilalguvenc.com&redirect_uri=https%3A%2F%2Fgames.bilalguvenc.com%2Feasyqa%2F&state=' || s
    || '&code_challenge=' || rtrim(translate(encode(sha256(convert_to(v, 'UTF8')), 'base64'), '+/', '-_'), '='));
end $$;

-- back from EasyQA. Only the person who left can come back, and only once
create function public.easyqa_finish(p_code text, p_state text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); v app.easyqa_visits; r jsonb; b jsonb; old text; a app.easyqa_accounts; mine jsonb; done jsonb;
begin
  perform app.slow('easyqa_finish', 20, 3600);
  delete from app.easyqa_visits where state = p_state and user_id = u and at > now() - interval '1 hour' returning * into v;
  if not found then perform app.fail(400, 'This link is used up. Start again.'); end if;
  r := app.easyqa_ask('/connections/token', null, jsonb_build_object('clientId', 'games.bilalguvenc.com', 'code', p_code, 'codeVerifier', v.verifier)); b := r -> 'body';
  if (r ->> 'status')::int = 400 then perform app.fail(400, 'This link is used up. Start again.'); end if;
  if (r ->> 'status')::int <> 200 or coalesce(b ->> 'token', '') = '' then perform app.fail(502, 'EasyQA does not answer right now. Try again in a minute.'); end if;
  select token into old from app.easyqa_accounts where user_id = u and email = app.line(b #>> '{user,email}', 254);
  insert into app.easyqa_accounts as x (user_id, email, token, expires_at) values (u, app.line(b #>> '{user,email}', 254), b ->> 'token', (b ->> 'expiresAt')::timestamptz)
    on conflict (user_id, email) do update set token = excluded.token, expires_at = excluded.expires_at, linked_at = now() returning * into a;
  if old is not null then perform app.easyqa_ask('/connections/revoke', null, jsonb_build_object('token', old)); update app.easyqa set stats_at = null where account = a.id; end if;
  -- a game and a project with the same name belong together
  mine := coalesce(app.easyqa_projects(a), '[]'::jsonb);
  with fit as (select g.id, g.title, min(p ->> 'id')::text as project, min(p ->> 'name') as name from app.games g join jsonb_array_elements(mine) p on lower(p ->> 'name') = lower(g.title)
      where g.owner = u and not exists (select 1 from app.easyqa q join app.easyqa_accounts o on o.id = q.account where q.game_id = g.id and o.user_id = u) group by g.id, g.title having count(*) = 1),
    put as (insert into app.easyqa as q (game_id, account, project, name) select id, a.id, project::uuid, name from fit
      on conflict (game_id) do update set account = excluded.account, project = excluded.project, name = excluded.name, stats = null, stats_at = null returning q.game_id)
  select coalesce(jsonb_agg(fit.title order by fit.title), '[]'::jsonb) into done from fit join put on put.game_id = fit.id;
  return jsonb_build_object('email', a.email, 'games', done);
end $$;

-- ends it on both sides. told = EasyQA has heard of it
create function public.easyqa_leave(p_account bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); t text;
begin
  delete from app.easyqa_accounts where id = p_account and user_id = u returning token into t;
  if not found then perform app.fail(404, 'This EasyQA account is not linked.'); end if;
  return jsonb_build_object('told', (app.easyqa_ask('/connections/revoke', null, jsonb_build_object('token', t)) ->> 'status')::int = 204);
end $$;

-- what the owner sees. Asks EasyQA at most every five minutes, and keeps the last numbers when it does not answer
create function public.easyqa_get(p_slug text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); g app.games := app.easyqa_game(p_slug); q app.easyqa; o app.easyqa_accounts; n jsonb; a jsonb; state text := 'ok';
begin
  select * into q from app.easyqa where game_id = g.id;
  if found then select * into o from app.easyqa_accounts where id = q.account and user_id = u; end if;
  if o.id is null then return jsonb_build_object('linked', false, 'accounts', (select count(*) from app.easyqa_accounts where user_id = u)); end if;
  if q.stats_at is null or q.stats_at < now() - interval '5 minutes' then
    perform app.slow('easyqa_get', 120, 3600);
    n := app.easyqa_ask('/projects/' || q.project || '/counts', o.token);
    if (n ->> 'status')::int = 200 then
      a := app.easyqa_ask('/projects/' || q.project || '/analytics/overview', o.token);
      q.stats := jsonb_build_object('reports', n #> '{body,newReports}', 'crashes', n #> '{body,crashGroups}', 'sessions', a #> '{body,sessions,current}', 'players', a #> '{body,players,current}', 'minutes', a #> '{body,avgSessionMinutes}', 'crash_free', a #> '{body,crashFree,overall,rate}');
      q.stats_at := now(); update app.easyqa set stats = q.stats, stats_at = q.stats_at where game_id = g.id;
    else state := case (n ->> 'status')::int when 401 then 'refused' when 403 then 'closed' when 404 then 'closed' else 'silent' end;
    end if;
  end if;
  return jsonb_build_object('linked', true, 'state', state, 'project', q.project, 'name', q.name, 'account', o.email, 'expires_at', o.expires_at, 'stats', q.stats, 'stats_at', q.stats_at);
end $$;

-- every project of every linked account, to pick one. missing = accounts that did not answer
create function public.easyqa_projects() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); a app.easyqa_accounts; l jsonb; every jsonb := '[]'; missing jsonb := '[]';
begin
  perform app.slow('easyqa_projects', 60, 3600);
  for a in select * from app.easyqa_accounts where user_id = u order by linked_at limit 10 loop
    l := app.easyqa_projects(a); if l is null then missing := missing || to_jsonb(a.email); else every := every || l; end if;
  end loop;
  return jsonb_build_object('projects', every, 'missing', missing);
end $$;

create function public.easyqa_pick(p_slug text, p_account bigint, p_project uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); g app.games := app.easyqa_game(p_slug); a app.easyqa_accounts; n text;
begin
  perform app.slow('easyqa_projects', 60, 3600);
  select * into a from app.easyqa_accounts where id = p_account and user_id = u; if not found then perform app.fail(404, 'This EasyQA account is not linked.'); end if;
  select p ->> 'name' into n from jsonb_array_elements(app.easyqa_projects(a)) p where p ->> 'id' = p_project::text;
  if n is null then perform app.fail(400, 'This EasyQA account cannot open that project right now.'); end if;
  insert into app.easyqa (game_id, account, project, name) values (g.id, a.id, p_project, n)
    on conflict (game_id) do update set account = excluded.account, project = excluded.project, name = excluded.name, stats = null, stats_at = null;
  return public.easyqa_get(p_slug);
end $$;

create function public.easyqa_unlink(p_slug text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); g app.games := app.easyqa_game(p_slug);
begin delete from app.easyqa where game_id = g.id; return public.easyqa_get(p_slug); end $$;

revoke all on table app.easyqa, app.easyqa_accounts, app.easyqa_visits from public, anon, authenticated;
revoke all on function app.easyqa_ask(text, text, jsonb), app.easyqa_projects(app.easyqa_accounts), public.easyqa_accounts(), public.easyqa_start(), public.easyqa_finish(text, text), public.easyqa_leave(bigint), public.easyqa_get(text), public.easyqa_projects(), public.easyqa_pick(text, bigint, uuid), public.easyqa_unlink(text) from public, anon, authenticated;
grant execute on function public.easyqa_accounts(), public.easyqa_start(), public.easyqa_finish(text, text), public.easyqa_leave(bigint), public.easyqa_get(text), public.easyqa_projects(), public.easyqa_pick(text, bigint, uuid), public.easyqa_unlink(text) to authenticated;

notify pgrst, 'reload schema';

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

-- A lobby changes hands: the host gives its ticket to one of the players, and that player takes the lobby over with it. The code, the link, the players and the invitations stay.
-- The old ticket is worth nothing afterwards, so the old host can neither close nor change the lobby.

create function public.lobby_take(p_ticket uuid, p_name text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); caller text := app.who(); l app.lobbies; nm text; peer app.lobby_peers;
begin
  perform app.slow('lobby_take', 30, 600);
  select x.* into l from app.lobbies x where x.id = (select p.lobby_id from app.lobby_peers p where p.ticket = p_ticket and p.is_host) for update;
  if not found or not app.alive(l) then perform app.fail(410, 'This lobby is closed.'); end if;
  if u is not null then u := app.need_user(); select name into nm from app.profiles where id = u; else nm := coalesce(nullif(app.line(p_name, 24), ''), 'Guest'); end if;
  update app.lobby_peers p set ticket = gen_random_uuid(), user_id = u, name = nm where p.ticket = p_ticket and p.is_host returning p.* into peer;
  if not found then perform app.fail(410, 'This lobby is closed.'); end if;   -- somebody else was faster
  if u is not null then delete from app.lobbies where host = u and game_id = l.game_id and id <> l.id; end if;   -- one lobby per person and game
  if (select count(*) from app.lobbies x where x.opened_by = caller and x.id <> l.id and app.alive(x)) >= 6 then perform app.fail(429, 'You have too many open lobbies.'); end if;
  -- a guest has no friends here: then the lobby is only for those who have the link, and never suddenly for everybody
  update app.lobbies x set host = u, host_name = nm, opened_by = caller, seen_at = now(), visibility = case when u is null and x.visibility = 'friends' then 'private' else x.visibility end where x.id = l.id returning x.* into l;
  return jsonb_build_object('ticket', peer.ticket, 'peer', peer.id, 'lobby', app.lobby_card(l));
end $$;

revoke all on function public.lobby_take(uuid, text) from public, anon, authenticated;
grant execute on function public.lobby_take(uuid, text) to anon, authenticated;

notify pgrst, 'reload schema';

-- A game may live on any web address, not only on GitHub: then games.json and the pictures lie beside the page of the game.
-- app.games.repo is owner/name for GitHub, or the address of the folder, like https://my-game.example/
-- Run once, after 20261228000000_lobby_take.sql.

-- type = what the server says it sent, shut = the page forbids other sites to show it in a frame
create or replace function app.web(p_method text, p_url text) returns jsonb language plpgsql set search_path = '' as $$
declare r extensions.http_response;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '2500');
  r := extensions.http(row(p_method, p_url, array[]::extensions.http_header[], null, null)::extensions.http_request);
  return jsonb_build_object('status', r.status, 'body', case when p_method = 'GET' and r.status = 200 then r.content end, 'type', r.content_type,
    'at', (select h.value from unnest(r.headers) with ordinality h(field, value, n) where lower(h.field) = 'location' order by h.n desc limit 1),
    'shut', exists (select 1 from unnest(r.headers) h(field, value) where lower(h.field) = 'x-frame-options'
      or (lower(h.field) = 'content-security-policy' and h.value ~* 'frame-ancestors' and h.value !~* 'frame-ancestors[^;]*(\s\*|\shttps:|(games|\*)\.bilalguvenc\.com)(\s|;|$)')));
exception when others then return '{"status": 0}'::jsonb;
end $$;

-- who and what, when the file does not say it
create function app.repo_by(p text) returns text language sql immutable set search_path = '' as $$
  select case when p like 'https://%' then substring(p from '^https://([^/:]+)') else split_part(p, '/', 1) end $$;
create function app.repo_title(p text) returns text language sql immutable set search_path = '' as $$
  select case when p like 'https://%' then substring(p from '^https://([^/:]+)') else split_part(p, '/', 2) end $$;

-- https://github.com/owner/name, with whatever is behind it, or owner/name. Or the address of a game anywhere else
create or replace function app.repo_name(p text) returns text language plpgsql immutable set search_path = '' as $$
declare m text[]; s text := trim(coalesce(p, ''));
begin
  m := regexp_match(s, '^(?:(?:https?://)?(?:www\.)?github\.com/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:[/?#].*)?$');
  if m is not null and m[2] not in ('.', '..') then return m[1] || '/' || m[2]; end if;
  if s ~* '^[a-z0-9-]+(\.[a-z0-9-]+)+(/|$)' then s := 'https://' || s; end if;
  s := regexp_replace(regexp_replace(s, '[?#].*$', ''), '/(index\.html?|games\.json)$', '/', 'i'); if s !~ '/$' then s := s || '/'; end if;
  if s !~* '^https://[^[:space:]<>"''@/]+\.[a-z][a-z0-9-]+(:[0-9]+)?/[^[:space:]<>"'']*$' or char_length(s) > 200 or s ~ '\.\.' or s ~* '^https://((www\.)?github\.com|games\.bilalguvenc\.com)[:/]' then
    perform app.fail(400, 'This is not the address of a game. It looks like https://github.com/you/your-game or https://your-game.example/.'); end if;
  return lower(substring(s from '^https://[^/]+')) || substring(s from '^https://[^/]+(/.*)$');
end $$;

-- the newest games.json: { state, commit, file }. state: ok, silent (no answer), gone, none (no file), broken (no JSON). Without GitHub the commit is the fingerprint of the file
create or replace function app.repo_file(p_repo text) returns jsonb language plpgsql set search_path = '' as $$
declare r jsonb; c text; f jsonb;
begin
  if p_repo like 'https://%' then
    r := app.web('GET', p_repo || 'games.json'); if (r ->> 'status')::int in (403, 404, 410) then return '{"state": "none"}'; end if;
    c := md5(r ->> 'body');
  else
    r := app.web('GET', 'https://github.com/' || p_repo || '/commits/HEAD.atom');
    if (r ->> 'status')::int = 404 then return '{"state": "gone"}'; end if;
    c := substring(r ->> 'body' from 'Grit::Commit/([0-9a-f]{40})');
    if c is null then return '{"state": "silent"}'; end if;
    r := app.web('GET', 'https://raw.githubusercontent.com/' || p_repo || '/' || c || '/games.json');
    if (r ->> 'status')::int = 404 then return jsonb_build_object('state', 'none', 'commit', c); end if;
  end if;
  if (r ->> 'status')::int <> 200 then return '{"state": "silent"}'; end if;
  if octet_length(r ->> 'body') > 200000 then return jsonb_build_object('state', 'broken', 'commit', c, 'why', 'It is larger than 200 KB.'); end if;
  begin f := ltrim(r ->> 'body', chr(65279))::jsonb; exception when others then return jsonb_build_object('state', 'broken', 'commit', c, 'why', sqlerrm); end;
  if jsonb_typeof(f) <> 'object' then return jsonb_build_object('state', 'broken', 'commit', c, 'why', 'It has to begin with {.'); end if;
  return jsonb_build_object('state', 'ok', 'commit', c, 'file', f);
end $$;

create or replace function app.repo_says(p jsonb) returns text language sql immutable set search_path = '' as $$
  select case p ->> 'state' when 'gone' then 'GitHub has no public repository with this address, or it is empty.' when 'none' then 'There is no file games.json there. It belongs into the main folder of the repository, or beside the page of the game.'
    when 'broken' then 'games.json cannot be read. ' || left(p ->> 'why', 200) when 'silent' then 'GitHub or the server of the game does not answer right now. Try again in a minute.' end $$;

-- a picture of the game: { url } or { why }. p_look: ask whether it is there
create or replace function app.repo_picture(p_repo text, p_commit text, p_path jsonb, p_look boolean) returns jsonb language plpgsql set search_path = '' as $$
declare f text := regexp_replace(coalesce(case when jsonb_typeof(p_path) = 'string' then p_path #>> '{}' end, ''), '^(\./|/)', ''); u text; s int; r jsonb;
begin
  if f !~ '^[A-Za-z0-9_-][A-Za-z0-9._/-]{0,200}\.(webp|jpg|jpeg|png|gif|avif|svg|WEBP|JPG|JPEG|PNG|GIF|AVIF|SVG)$' or f ~ '\.\.' then
    return jsonb_build_object('why', '"' || app.line(coalesce(p_path #>> '{}', ''), 80) || '" is not the path of a picture in the repository, like docs/cover.jpg. Letters, digits and . _ - / are fine.'); end if;
  u := case when p_repo like 'https://%' then p_repo || f else 'https://raw.githubusercontent.com/' || p_repo || '/' || p_commit || '/' || f end;
  if p_look then
    r := app.web('HEAD', u); s := (r ->> 'status')::int;
    -- many servers answer with their start page instead of 404
    if p_repo like 'https://%' and (s in (403, 404, 410) or (s = 200 and r ->> 'type' !~* '^(image/|application/octet-stream)')) then return jsonb_build_object('why', 'There is no picture at ' || u || '. Capital letters count.'); end if;
    if s = 404 then return jsonb_build_object('why', 'The file ' || f || ' is not in the repository. Capital letters count.'); end if;
    if s <> 200 then return '{"silent": true}'; end if;
  end if;
  return jsonb_build_object('url', u);
end $$;

-- reads a game from where it lives. false = no answer, then nothing changes.
-- A game that is online keeps its last good version until the file is right again
create or replace function app.repo_read(p_id bigint) returns boolean language plpgsql set search_path = '' as $$
declare
  g app.games; was app.games; r jsonb; f jsonb; x jsonb; p jsonb; bad text[] := '{}'; hint text[] := '{}'; keys text[] := '{}'; s text; n int := 0; t0 timestamptz := clock_timestamp(); boss boolean; clean boolean := true;
  link constant text := '^https://[^[:space:]<>"''@/]+\.[a-z][a-z0-9-]+(:[0-9]+)?(/[^[:space:]<>"'']*)?$';
begin
  select * into g from app.games where id = p_id and repo is not null; if not found then return false; end if;
  was := g; r := app.repo_file(g.repo);
  if r ->> 'state' = 'silent' then update app.games set checked_at = clock_timestamp() where id = g.id; return false; end if;
  if r ->> 'state' <> 'ok' then update app.games set problems = array[app.repo_says(r)], hints = '{}', checked_at = clock_timestamp() where id = g.id; return true; end if;
  f := r -> 'file'; g.commit := r ->> 'commit'; g.source_url := case when g.repo like 'https://%' then '' else 'https://github.com/' || g.repo end;

  if g.owner is not null and not exists (select 1 from app.profiles where id = g.owner and username = lower(app.word(f -> 'owner', 40))) then
    bad := bad || format('owner: has to be the username of the person who added the game, %s.', (select username from app.profiles where id = g.owner)); end if;

  s := app.word(f -> 'title', 60); if char_length(s) < 2 then bad := bad || 'title: is missing.'::text; else g.title := s; end if;
  g.tagline := app.word(f -> 'tagline', 160); if g.tagline = '' then bad := bad || 'tagline: is missing. One line that sums the game up.'::text; end if;
  g.about := left(trim(case jsonb_typeof(f -> 'description') when 'string' then f ->> 'description' when 'array' then (select string_agg(l, E'\n' order by i) from jsonb_array_elements_text(f -> 'description') with ordinality q(l, i)) else '' end), 8000);
  g.about := coalesce(g.about, ''); if char_length(g.about) < 40 then bad := bad || 'description: is missing or shorter than 40 letters.'::text; end if;
  if jsonb_typeof(f #> '{players,min}') is distinct from 'number' or jsonb_typeof(f #> '{players,max}') is distinct from 'number' then bad := bad || 'players: is missing. Write { "min": 1, "max": 4 }.'::text; end if;
  g.min_players := app.whole(f #> '{players,min}', 1); g.max_players := app.whole(f #> '{players,max}', g.min_players);
  if g.max_players < g.min_players then bad := bad || 'players: max is smaller than min.'::text; g.max_players := g.min_players; end if;

  -- without an address it is the place of games.json, or the page that GitHub Pages makes for the repository
  s := app.word(f -> 'url', 301); if s = '' then s := case when g.repo like 'https://%' then g.repo when lower(split_part(g.repo, '/', 2)) = lower(split_part(g.repo, '/', 1)) || '.github.io' then 'https://' || lower(split_part(g.repo, '/', 2)) || '/' else 'https://' || lower(split_part(g.repo, '/', 1)) || '.github.io/' || split_part(g.repo, '/', 2) || '/' end; end if;
  if s ~ '^http://localhost(:[0-9]+)?(/[^[:space:]<>"'']*)?$' then g.url := s; bad := bad || 'url: a game on localhost can be tested, but not published.'::text;
  elsif s !~* link or char_length(s) > 300 then bad := bad || 'url: has to start with https:// and be the page that starts the game.'::text;
  elsif s ~* '^https://games\.bilalguvenc\.com' then bad := bad || 'url: the game needs its own address, not one on this site.'::text;
  else
    p := app.web('HEAD', s);
    if app.word(f -> 'url', 301) = '' and p ->> 'at' ~* link then s := p ->> 'at'; end if;   -- a repository with its own domain
    g.url := s;
    if (p ->> 'shut')::boolean then bad := bad || 'url: this page forbids other sites to show it. Remove X-Frame-Options, or allow https://games.bilalguvenc.com in frame-ancestors.'::text; end if;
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

  g.developer := coalesce(nullif(app.word(f -> 'developer', 40), ''), (select nullif(name, '') from app.profiles where id = g.owner), app.repo_by(g.repo)); g.needs := app.word(f -> 'needs', 120); g.mic := f -> 'microphone' = 'true'::jsonb; g.mic := coalesce(g.mic, false);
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

-- the clock: every game now and then. An unchanged game costs one question
create or replace function app.repos_read() returns void language plpgsql set search_path = '' as $$
declare g record; t0 timestamptz := clock_timestamp(); c text;
begin
  for g in select id, repo, commit, problems from app.games where repo is not null and status <> 'hidden' order by checked_at nulls first limit 40 loop
    exit when clock_timestamp() - t0 > interval '40 seconds';
    if g.problems = '{}' then
      c := case when g.repo like 'https://%' then app.repo_file(g.repo) ->> 'commit' else substring(app.web('GET', 'https://github.com/' || g.repo || '/commits/HEAD.atom') ->> 'body' from 'Grit::Commit/([0-9a-f]{40})') end;
      if c = g.commit then update app.games set checked_at = clock_timestamp() where id = g.id; continue; end if;
    end if;
    begin perform app.repo_read(g.id); exception when others then update app.games set checked_at = clock_timestamp() where id = g.id; raise warning 'game %: %', g.id, sqlerrm; end;
  end loop;
end $$;

-- p_repo: the address on GitHub or of the game. The file has to name the person who adds it, so nobody can publish the game of somebody else
create or replace function public.game_add(p_repo text) returns jsonb language plpgsql security definer set search_path = '' as $$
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
    s := trim(both '-' from left(regexp_replace(lower(translate(coalesce(nullif(app.word(r #> '{file,title}', 60), ''), app.repo_title(name)), 'çğıöşüÇĞİÖŞÜáàâäãéèêëíìîïóòôõúùûñß', 'cgiosucgiosuaaaaaeeeeiiiioooouuuns')), '[^a-z0-9]+', '-', 'g'), 32));
    if char_length(s) < 3 then s := trim(both '-' from 'game-' || s); end if; says := s;
    while exists (select 1 from app.games where slug = s) loop n := n + 1; s := says || '-' || n; end loop;
    insert into app.games (slug, owner, developer, title, url, repo, status) values (s, u, me, left(rpad(app.repo_title(name), 2, '-'), 60), case when name like 'https://%' then name else 'https://github.com/' || name end, name, 'draft') returning * into g;
  end if;
  if not app.repo_read(g.id) then perform app.fail(502, app.repo_says('{"state": "silent"}')); end if;
  select * into g from app.games where id = g.id; return app.game_full(g);
end $$;

create or replace function public.game_refresh(p_slug text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g app.games := app.my_game(p_slug);
begin
  perform app.slow('game_read', 60, 3600);
  if g.repo is null then perform app.fail(400, 'This game has no address to read from.'); end if;
  if not app.repo_read(g.id) then perform app.fail(502, app.repo_says('{"state": "silent"}')); end if;
  select * into g from app.games where id = g.id; return app.game_full(g);
end $$;

revoke all on all functions in schema app from public, anon, authenticated;

notify pgrst, 'reload schema';

-- The owner of a game signs in to EasyQA inside the game, without typing a code in there. EasyQA gives the game a code, the game gives it to this site,
-- and the link of the owner lets EasyQA take it. From then on the feedback they send in the game carries their EasyQA account.
-- Checked twice: only the owner of exactly this game comes past app.easyqa_game, and EasyQA takes a code only for the project that this game is linked with.
-- Run once, after 20261229000000_anywhere.sql. It may be here before EasyQA knows /device-sessions: then the answer is no, and the game shows the code.

-- when EasyQA said that the link may not do this: it was made before EasyQA had this right, or it has ended. Linked again after that, it counts no more
alter table app.easyqa_accounts add column old_at timestamptz;

-- one question to EasyQA: { status, body, code }. status 0 = no answer, code = its own word for what is wrong
create or replace function app.easyqa_ask(p_path text, p_token text, p_body jsonb default null) returns jsonb language plpgsql set search_path = '' as $$
declare r extensions.http_response;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', case when p_body is null then '2500' else '6000' end);
  r := extensions.http(row(case when p_body is null then 'GET' else 'POST' end, 'https://api.easyqa.io/v1' || p_path,
    case when p_token is null then array[]::extensions.http_header[] else array[extensions.http_header('Authorization', 'Bearer ' || p_token)] end,
    case when p_body is null then null else 'application/json' end, p_body::text)::extensions.http_request);
  return jsonb_build_object('status', r.status, 'body', case when r.status = 200 then r.content::jsonb end, 'code', case when r.status >= 400 then substring(r.content from '"code"\s*:\s*"([a-z_]{1,60})"') end);
exception when others then return '{"status": 0}'::jsonb;
end $$;

-- lets EasyQA sign the owner in with the code their game got. { ok: true }, or why not: unlinked = the game has no project, old = link it again, refused = EasyQA does not take this code, silent = no answer
create function public.easyqa_device(p_slug text, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); g app.games := app.easyqa_game(p_slug); c text := upper(translate(coalesce(p_code, ''), ' -', '')); q app.easyqa; o app.easyqa_accounts; r jsonb; s int;
begin
  if c !~ '^[BCDFGHJKLMNPQRSTVWXZ]{8}$' then perform app.fail(400, 'This is not a code of EasyQA.'); end if;
  perform app.slow('easyqa_device', 10, 3600);
  select * into q from app.easyqa where game_id = g.id;
  if found then select * into o from app.easyqa_accounts where id = q.account and user_id = u; end if;
  if o.id is null then return '{"ok": false, "why": "unlinked"}'::jsonb; end if;
  r := app.easyqa_ask('/projects/' || q.project || '/device-sessions', o.token, jsonb_build_object('userCode', c)); s := (r ->> 'status')::int;
  if s between 200 and 299 then return '{"ok": true}'::jsonb; end if;
  if s = 401 or r ->> 'code' = 'missing_scope' then update app.easyqa_accounts set old_at = now() where id = o.id; return '{"ok": false, "why": "old"}'::jsonb; end if;
  return jsonb_build_object('ok', false, 'why', case when s between 400 and 499 then 'refused' else 'silent' end);
end $$;

-- as before, and it says when the link has to be made again for the sign-in in the game
create or replace function public.easyqa_get(p_slug text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_user(); g app.games := app.easyqa_game(p_slug); q app.easyqa; o app.easyqa_accounts; n jsonb; a jsonb; state text := 'ok';
begin
  select * into q from app.easyqa where game_id = g.id;
  if found then select * into o from app.easyqa_accounts where id = q.account and user_id = u; end if;
  if o.id is null then return jsonb_build_object('linked', false, 'accounts', (select count(*) from app.easyqa_accounts where user_id = u)); end if;
  if q.stats_at is null or q.stats_at < now() - interval '5 minutes' then
    perform app.slow('easyqa_get', 120, 3600);
    n := app.easyqa_ask('/projects/' || q.project || '/counts', o.token);
    if (n ->> 'status')::int = 200 then
      a := app.easyqa_ask('/projects/' || q.project || '/analytics/overview', o.token);
      q.stats := jsonb_build_object('reports', n #> '{body,newReports}', 'crashes', n #> '{body,crashGroups}', 'sessions', a #> '{body,sessions,current}', 'players', a #> '{body,players,current}', 'minutes', a #> '{body,avgSessionMinutes}', 'crash_free', a #> '{body,crashFree,overall,rate}');
      q.stats_at := now(); update app.easyqa set stats = q.stats, stats_at = q.stats_at where game_id = g.id;
    else state := case (n ->> 'status')::int when 401 then 'refused' when 403 then 'closed' when 404 then 'closed' else 'silent' end;
    end if;
  end if;
  return jsonb_build_object('linked', true, 'state', state, 'old', coalesce(o.old_at > o.linked_at, false), 'project', q.project, 'name', q.name, 'account', o.email, 'expires_at', o.expires_at, 'stats', q.stats, 'stats_at', q.stats_at);
end $$;

revoke all on function public.easyqa_device(text, text) from public, anon, authenticated;
grant execute on function public.easyqa_device(text, text) to authenticated;
revoke all on all functions in schema app from public, anon, authenticated;

notify pgrst, 'reload schema';

-- ------------------------------------------------------------------ the first games

insert into app.games (slug, developer, title, url, repo, featured) values ('last-post', 'abilalguvenc', 'LastPost', 'https://github.com/abilalguvenc/LastPost', 'abilalguvenc/LastPost', 100) on conflict do nothing;
select app.repo_read(id) from app.games where slug = 'last-post' and commit = '';
update app.games set status = 'published', published_at = '2026-12-22', passed_url = url, passed_mic = mic where slug = 'last-post' and status = 'draft' and owner is null and commit <> '' and problems = '{}';

commit;
