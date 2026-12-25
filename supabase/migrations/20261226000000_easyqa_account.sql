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
