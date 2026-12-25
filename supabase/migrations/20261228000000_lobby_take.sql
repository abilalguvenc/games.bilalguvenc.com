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
