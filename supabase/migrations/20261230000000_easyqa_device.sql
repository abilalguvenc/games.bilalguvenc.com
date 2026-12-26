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
