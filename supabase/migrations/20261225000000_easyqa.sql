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
