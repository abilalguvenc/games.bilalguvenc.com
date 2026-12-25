// The API against the real migration, in a Postgres that lives in memory.   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CODE, createBackend, pretend, PROJECT, TOKEN } from '../tools/local-backend.mjs';

const B = await createBackend(), { rpc, db } = B;
const fails = (p, code) => assert.rejects(p, e => { assert.equal(e.code, code, e.code + ' ' + e.message); return true; });
const join = async (name, username) => { const u = await B.signUp(username + '@example.test', 'password'); await rpc(u.id, 'me_update', { p_name: name, p_username: username }); return u.id; };
const ann = await join('Ann', 'ann'), bob = await join('Bob', 'bob'), eve = await join('Eve', 'eve'), boss = await join('Boss', 'boss');
await db.query('update app.profiles set is_admin = true where id = $1', [boss]);
// as if the last beat was some seconds ago
const later = (id, s) => db.query("update app.profiles set play_at = play_at - make_interval(secs => $2) where id = $1", [id, s]);
const played = async id => (await rpc(id, 'library')).find(g => g.slug === 'last-post')?.seconds;

test('the store shows Last Post to everybody', async () => {
  const [g] = await rpc(null, 'games_list'); assert.equal(g.slug, 'last-post'); assert.equal(g.up, 0);
  const full = await rpc(null, 'game_get', { p_slug: 'last-post' }); assert.equal(full.achievements.length, 12); assert.equal(full.me, null);
  assert.equal(full.achievements.at(-1).name, 'Hidden achievement'); await fails(rpc(null, 'game_get', { p_slug: 'nothing' }), 'PT404');
});

test('nobody reaches a table, and guests reach nothing personal', async () => {
  for (const role of ['anon', 'authenticated']) for (const t of ['profiles', 'lobby_peers', 'reports']) await assert.rejects(db.transaction(async tx => { await tx.exec('set local role ' + role); await tx.query('select * from app.' + t); }), /permission denied/);
  for (const role of ['anon', 'authenticated']) await assert.rejects(db.transaction(async tx => { await tx.exec('set local role ' + role); await tx.query('select app.tidy()'); }), /permission denied/);
  for (const f of ['me', 'library', 'friends_list', 'my_games', 'admin_queue', 'beat', 'account_delete']) await fails(rpc(null, f), '42501');
  // whatever is added later: a function in public that a guest may call has to be on this list
  const open = (await db.query("select p.proname as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') order by 1")).rows.map(r => r.n);
  assert.deepEqual(open, ['game_get', 'games_list', 'lobby_find', 'lobby_join', 'lobby_leave', 'lobby_list', 'lobby_open', 'lobby_poll', 'lobby_send', 'lobby_update', 'profile_get', 'reviews_list']);
});

test('names: unique, clean and in one line', async () => {
  await fails(rpc(ann, 'me_update', { p_name: 'Ann', p_username: 'BOB' }), 'PT409'); await fails(rpc(ann, 'me_update', { p_name: 'Ann', p_username: 'a b' }), 'PT400'); await fails(rpc(ann, 'me_update', { p_name: '  ', p_username: 'ann' }), 'PT400');
  const m = await rpc(ann, 'me_update', { p_name: ' A\n\u{202e}nn ', p_username: 'Ann', p_bio: 'Hello' }); assert.equal(m.name, 'A nn'); assert.equal(m.username, 'ann'); await rpc(ann, 'me_update', { p_name: 'Ann', p_username: 'ann' });
});

test('a guest opens a lobby, another guest joins, and both exchange their codes', async () => {
  const h = await rpc(null, 'lobby_open', { p_game: 'last-post', p_name: 'Host', p_max: 4, p_version: 'v1', p_detail: 'Day 3' }); assert.match(h.lobby.code, /^[A-HJKMNP-Z2-9]{6}$/);
  const list = await rpc(null, 'lobby_list', {}); assert.equal(list.length, 1); assert.equal(list[0].host.name, 'Host'); assert.equal(list[0].host.username, null); assert.ok(!JSON.stringify(list).includes(h.ticket), 'the ticket stays secret');
  const g = await rpc(null, 'lobby_join', { p_code: h.lobby.code.toLowerCase(), p_name: 'Guest one' }), other = await rpc(null, 'lobby_join', { p_code: h.lobby.code, p_name: 'Two' });
  let m = (await rpc(null, 'lobby_poll', { p_ticket: h.ticket, p_after: 0 })).messages; assert.deepEqual(m.map(x => [x.kind, x.from]), [['join', g.peer], ['join', other.peer]]); assert.equal(JSON.parse(m[0].data).name, 'Guest one');
  await rpc(null, 'lobby_send', { p_ticket: h.ticket, p_to: g.peer, p_data: 'offer' });
  const got = (await rpc(null, 'lobby_poll', { p_ticket: g.ticket })).messages; assert.equal(got[0].data, 'offer'); assert.equal((await rpc(null, 'lobby_poll', { p_ticket: other.ticket })).messages.length, 0, 'only the one it was meant for');
  await rpc(null, 'lobby_send', { p_ticket: g.ticket, p_data: 'answer', p_to: other.peer });
  m = (await rpc(null, 'lobby_poll', { p_ticket: h.ticket, p_after: m[1].id })).messages; assert.deepEqual(m.map(x => [x.from, x.data]), [[g.peer, 'answer']], 'guests reach only the host');
  await fails(rpc(null, 'lobby_send', { p_ticket: h.ticket, p_to: 999999, p_data: 'x' }), 'PT404'); await fails(rpc(null, 'lobby_send', { p_ticket: g.ticket, p_data: 'x'.repeat(16001) }), 'PT413');
  await fails(rpc(null, 'lobby_update', { p_ticket: g.ticket, p_players: 4 }), 'PT410');
  assert.equal((await rpc(null, 'lobby_update', { p_ticket: h.ticket, p_players: 4, p_state: 'playing' })).players, 4); await fails(rpc(null, 'lobby_join', { p_code: h.lobby.code }), 'PT409');
  await rpc(null, 'lobby_leave', { p_ticket: g.ticket }); assert.equal((await rpc(null, 'lobby_poll', { p_ticket: h.ticket, p_after: m[0].id })).messages[0].kind, 'leave');
  await rpc(null, 'lobby_leave', { p_ticket: h.ticket }); await fails(rpc(null, 'lobby_poll', { p_ticket: other.ticket }), 'PT410'); assert.equal((await rpc(null, 'lobby_list')).length, 0);
});

test('a lobby whose host is gone disappears, one that is polled stays', async () => {
  const h = await rpc(ann, 'lobby_open', { p_game: 'last-post' }); await db.query("update app.lobbies set seen_at = now() - interval '90 seconds'"); await rpc(null, 'lobby_poll', { p_ticket: h.ticket });
  assert.equal((await rpc(null, 'lobby_list')).length, 1); await db.query("update app.lobbies set seen_at = now() - interval '101 seconds'");
  assert.equal((await rpc(null, 'lobby_list')).length, 0); await fails(rpc(null, 'lobby_join', { p_code: h.lobby.code }), 'PT404'); await rpc(ann, 'lobby_leave', { p_ticket: h.ticket });
});

test('one address cannot flood the list', async () => {
  const ip = { 'cf-connecting-ip': '203.0.113.7' }; for (let i = 0; i < 6; i++) await rpc(null, 'lobby_open', { p_game: 'last-post' }, ip);
  await fails(rpc(null, 'lobby_open', { p_game: 'last-post' }, ip), 'PT429'); assert.ok(await rpc(null, 'lobby_open', { p_game: 'last-post' }, { 'cf-connecting-ip': '203.0.113.8' })); await db.query('delete from app.lobbies');
  assert.equal((await db.query("select count(*)::int as n from app.hits where key like '%203.0.113%'")).rows[0].n, 0, 'the address itself is not stored');
});

test('friends, lobbies for friends, invites and blocking', async () => {
  assert.equal((await rpc(ann, 'friend_request', { p_username: '@Bob' })).state, 'sent'); assert.equal((await rpc(bob, 'beat')).requests, 1); await fails(rpc(ann, 'friend_request', { p_username: 'ann' }), 'PT400');
  await rpc(ann, 'friend_answer', { p_username: 'bob', p_yes: true }); assert.equal((await rpc(ann, 'friends_list')).friends.length, 0, 'nobody accepts their own request');
  assert.equal((await rpc(bob, 'friend_request', { p_username: 'ann' })).state, 'friends', 'asking back is a yes');
  const h = await rpc(ann, 'lobby_open', { p_game: 'last-post', p_visibility: 'friends' }), seen = async u => (await rpc(u, 'lobby_list')).length; assert.deepEqual([await seen(bob), await seen(eve), await seen(null)], [1, 0, 0]);
  assert.equal((await rpc(bob, 'friends_list')).friends[0].lobby.code, h.lobby.code); await fails(rpc(null, 'lobby_open', { p_game: 'last-post', p_visibility: 'friends' }), 'PT401');
  await fails(rpc(ann, 'invite_send', { p_username: 'eve', p_code: h.lobby.code }), 'PT403'); await rpc(ann, 'invite_send', { p_username: 'bob', p_code: h.lobby.code });
  const [i] = (await rpc(bob, 'beat')).invites; assert.equal(i.from.username, 'ann'); assert.equal(i.lobby.code, h.lobby.code); await rpc(bob, 'lobby_join', { p_code: h.lobby.code }); assert.equal((await rpc(bob, 'beat')).invites.length, 0);
  await rpc(ann, 'lobby_update', { p_ticket: h.ticket, p_visibility: 'private' }); assert.equal(await seen(bob), 0); assert.equal((await rpc(bob, 'friends_list')).friends[0].lobby, null); assert.ok(await rpc(eve, 'lobby_find', { p_code: h.lobby.code }), 'who has the code gets in');
  await rpc(ann, 'lobby_update', { p_ticket: h.ticket, p_visibility: 'public' }); await rpc(ann, 'friend_block', { p_username: 'eve', p_on: true }); assert.equal(await seen(eve), 0); await fails(rpc(eve, 'lobby_join', { p_code: h.lobby.code }), 'PT404'); await fails(rpc(eve, 'friend_request', { p_username: 'ann' }), 'PT404'); await fails(rpc(eve, 'profile_get', { p_username: 'ann' }), 'PT404');
  await rpc(ann, 'friend_block', { p_username: 'eve', p_on: false }); await rpc(ann, 'lobby_leave', { p_ticket: h.ticket });
});

test('playtime grows with real time only', async () => {
  await rpc(ann, 'beat', { p_game: 'last-post' }); assert.equal(await played(ann), 0); for (let i = 0; i < 5; i++) await rpc(ann, 'beat', { p_game: 'last-post' }); assert.equal(await played(ann), 0, 'many quick beats add nothing');
  await later(ann, 30); await rpc(ann, 'beat', { p_game: 'last-post' }); assert.equal(await played(ann), 30); await later(ann, 4000); await rpc(ann, 'beat', { p_game: 'last-post' }); assert.equal(await played(ann), 30, 'a long pause does not count');
  await rpc(ann, 'beat'); const f = (await rpc(bob, 'friends_list')).friends[0]; assert.equal(f.playing.slug, 'last-post', 'a second tab on the store does not end the game'); assert.equal((await rpc(null, 'games_list'))[0].playing, 1);
});

test('achievements', async () => {
  assert.equal((await rpc(ann, 'achievement_unlock', { p_game: 'last-post', p_key: 'first-light' })).new, true); assert.equal((await rpc(ann, 'achievement_unlock', { p_game: 'last-post', p_key: 'first-light' })).new, false); await fails(rpc(ann, 'achievement_unlock', { p_game: 'last-post', p_key: 'nope' }), 'PT404');
  const g = await rpc(ann, 'game_get', { p_slug: 'last-post' }); assert.ok(g.achievements[0].at); assert.equal(g.achievements[0].share, 100); assert.equal((await rpc(null, 'profile_get', { p_username: 'ann' })).unlocks[0].name, 'First light');
});

test('reviews need five minutes of play, one for each person', async () => {
  await fails(rpc(bob, 'review_save', { p_slug: 'last-post', p_up: true }), 'PT403');
  for (const [u, up] of [[ann, true], [bob, false]]) { await rpc(u, 'beat', { p_game: 'last-post' }); for (let i = 0; i < 5; i++) { await later(u, 70); await rpc(u, 'beat', { p_game: 'last-post' }); } await rpc(u, 'review_save', { p_slug: 'last-post', p_up: up, p_body: 'Words <b>here</b>' }); }
  await rpc(ann, 'review_save', { p_slug: 'last-post', p_up: true, p_body: 'Better words' }); let r = await rpc(null, 'reviews_list', { p_slug: 'last-post' }); assert.equal(r.length, 2); const mine = r.find(x => x.by.username === 'ann'); assert.equal(mine.body, 'Better words'); assert.ok(mine.seconds >= 300);
  await fails(rpc(ann, 'review_helpful', { p_id: mine.id, p_on: true }), 'PT403'); assert.equal((await rpc(eve, 'review_helpful', { p_id: mine.id, p_on: true })).helpful, 1); await rpc(eve, 'review_helpful', { p_id: mine.id, p_on: true }); r = await rpc(eve, 'reviews_list', { p_slug: 'last-post' }); assert.deepEqual([r[0].id, r[0].helpful, r[0].voted], [mine.id, 1, true]);
  const [g] = await rpc(null, 'games_list'); assert.deepEqual([g.up, g.down], [1, 1]);
  const bad = r[1].id; await rpc(eve, 'report', { p_kind: 'review', p_target: String(bad), p_reason: 'Rude' }); await fails(rpc(eve, 'admin_queue'), 'PT403'); const q = await rpc(boss, 'admin_queue'); assert.match(q.reports[0].excerpt, /Words/); await rpc(boss, 'admin_report', { p_id: q.reports[0].id, p_remove: true }); assert.equal((await rpc(null, 'reviews_list', { p_slug: 'last-post' })).length, 1);
  await rpc(bob, 'review_save', { p_slug: 'last-post', p_up: true }); assert.equal((await rpc(null, 'reviews_list', { p_slug: 'last-post' })).length, 1, 'writing it again does not bring it back');
});

test('favourites and a library only for friends', async () => {
  await rpc(bob, 'favourite_set', { p_slug: 'last-post', p_on: true }); assert.equal((await rpc(bob, 'library'))[0].favourite, true); await rpc(eve, 'favourite_set', { p_slug: 'last-post', p_on: true }); await rpc(eve, 'favourite_set', { p_slug: 'last-post', p_on: false }); assert.equal((await rpc(eve, 'library')).length, 0);
  await rpc(bob, 'me_update', { p_name: 'Bob', p_username: 'bob', p_show_to: 'friends' }); const eyes = async u => (await rpc(u, 'profile_get', { p_username: 'bob' })).games.length; assert.deepEqual([await eyes(null), await eyes(eve), await eyes(ann), await eyes(bob)], [0, 0, 1, 1]);
  const p = await rpc(eve, 'profile_get', { p_username: 'bob' }); assert.ok(!('online' in p) && !('playing' in p));
});

test('somebody else publishes a game', async () => {
  const pic = eve + '/cover.webp', d = { title: 'Çiçek & Co!', url: 'https://flowers.example.com/', tagline: 'Grow', about: 'You grow flowers and sell them to people who like flowers.', cover: pic, shots: [], tags: ['Calm', 'calm'], max_players: 2, achievements: [{ key: 'one', name: 'One' }, { key: 'two', name: 'Two' }] };
  for (const [k, v] of [['url', 'javascript:alert(1)'], ['url', 'http://a.com'], ['url', 'https://games.bilalguvenc.com/x'], ['cover', ann + '/cover.webp'], ['cover', 'https://evil.example/x.png'], ['shots', ['/img/last-post/day.webp']], ['support_url', 'javascript:1'], ['video', '/img/x.mp4'], ['achievements', [{ key: 'Bad Key', name: 'x' }]]]) await fails(rpc(eve, 'game_save', { p_slug: null, p_data: { ...d, [k]: v } }), 'PT400');
  let g = await rpc(eve, 'game_save', { p_slug: null, p_data: d }); assert.equal(g.slug, 'cicek-co'); assert.equal(g.status, 'draft'); assert.deepEqual(g.tags, ['calm']); await fails(rpc(null, 'game_get', { p_slug: g.slug }), 'PT404'); assert.ok(await rpc(eve, 'game_get', { p_slug: g.slug })); await fails(rpc(ann, 'game_save', { p_slug: g.slug, p_data: d }), 'PT404');
  const l = await rpc(eve, 'lobby_open', { p_game: g.slug }); assert.equal((await rpc(null, 'lobby_list')).length, 0, 'lobbies of a draft are not on the list'); assert.ok(await rpc(null, 'lobby_find', { p_code: l.lobby.code }), 'but they work'); await rpc(eve, 'lobby_leave', { p_ticket: l.ticket });
  assert.equal((await rpc(eve, 'game_save', { p_slug: null, p_data: d })).slug, 'cicek-co-2'); g = await rpc(eve, 'game_save', { p_slug: g.slug, p_data: { ...d, achievements: d.achievements.slice(1) }, p_submit: true }); assert.equal(g.status, 'pending'); assert.deepEqual(g.achievements.map(a => a.key), ['two']);
  await fails(rpc(eve, 'admin_game', { p_slug: g.slug, p_status: 'published' }), 'PT403'); await rpc(boss, 'admin_game', { p_slug: g.slug, p_status: 'published' }); assert.equal((await rpc(null, 'games_list')).length, 2);
  assert.equal((await rpc(eve, 'game_save', { p_slug: g.slug, p_data: { ...d, tagline: 'Grow more' } })).status, 'published', 'words may change'); assert.equal((await rpc(eve, 'game_save', { p_slug: g.slug, p_data: { ...d, url: 'https://other.example.com/' } })).status, 'pending', 'a new address is looked at again');
  await rpc(boss, 'admin_game', { p_slug: g.slug, p_status: 'published' }); await fails(rpc(eve, 'game_save', { p_slug: g.slug, p_data: { ...d, url: 'http://localhost:3000/' } }), 'PT400'); assert.equal((await rpc(eve, 'game_save', { p_slug: 'cicek-co-2', p_data: { ...d, url: 'http://localhost:3000/' } })).status, 'draft'); await fails(rpc(eve, 'beat', { p_game: 'last-post' }).then(() => rpc(eve, 'review_save', { p_slug: g.slug, p_up: true })), 'PT403');
});

test('an account is linked with EasyQA, and a game with its project', async () => {
  const mine = { p_slug: 'last-post' }, was = (await db.query("select owner from app.games where slug = 'last-post'")).rows[0].owner, own = id => db.query("update app.games set owner = $1 where slug = 'last-post'", [id]), asked = async (uri, token) => (await db.query('select asked from extensions.answers where uri like $1 and token = $2', ['%' + uri, token])).rows[0].asked;
  for (const f of ['easyqa_start', 'easyqa_accounts', 'easyqa_projects']) await fails(rpc(null, f), '42501'); await own(null); await fails(rpc(ann, 'easyqa_start'), 'PT403'); await own(ann);
  const leave = async id => { const u = new URL((await rpc(id, 'easyqa_start')).url), q = Object.fromEntries(u.searchParams); assert.equal(u.origin + u.pathname, 'https://app.easyqa.io/authorize'); assert.equal(q.client_id, 'games.bilalguvenc.com'); assert.equal(q.redirect_uri, 'https://games.bilalguvenc.com/easyqa/'); assert.match(q.state, /^[A-Za-z0-9_-]{16,200}$/); assert.match(q.code_challenge, /^[A-Za-z0-9_-]{43}$/); const v = (await db.query('select verifier from app.easyqa_visits where state = $1', [q.state])).rows[0].verifier; assert.match(v, /^[A-Za-z0-9._~-]{43,128}$/); assert.equal(createHash('sha256').update(v).digest('base64url'), q.code_challenge); return q.state; };
  const back = (id, state, code = CODE) => rpc(id, 'easyqa_finish', { p_code: code, p_state: state });
  assert.deepEqual(await rpc(ann, 'easyqa_get', mine), { linked: false, accounts: 0 }); for (const id of [bob, boss]) await fails(rpc(id, 'easyqa_get', mine), 'PT404');

  // only the one who left comes back, once
  await pretend(db, { name: 'LAST POST' }); let s = await leave(ann); await fails(back(eve, s), 'PT400'); await fails(back(ann, 'made-up-state-000000'), 'PT400'); await fails(back(ann, s, 'wrong'), 'PT502');
  const r = await back(ann, s); assert.equal(r.email, 'you@studio.example'); assert.deepEqual(r.games, ['Last Post'], 'the same name, whatever the case'); await fails(back(ann, s), 'PT400'); await db.query("update app.easyqa_visits set at = now() - interval '2 hours'");
  s = await leave(ann); await db.query("update app.easyqa_visits set at = now() - interval '61 minutes'"); await fails(back(ann, s), 'PT400');
  const g = await rpc(ann, 'easyqa_get', mine); assert.equal(g.linked, true); assert.equal(g.project, PROJECT); assert.equal(g.account, 'you@studio.example'); assert.deepEqual(g.stats, { reports: 3, crashes: 0, sessions: 128, players: 41, minutes: 22.4, crash_free: 0.984 }); await rpc(ann, 'easyqa_get', mine); assert.equal(await asked('/counts', TOKEN), 1, 'not asked again within five minutes');

  // a second account, for another project
  const t2 = 'eqa_pat_' + 'b'.repeat(36), p2 = PROJECT.replace(/1$/, '2'); await pretend(db, { token: t2, code: 'two', email: 'me@company.example', project: p2, name: 'Company game' }); assert.deepEqual((await back(ann, await leave(ann), 'two')).games, []); const list = await rpc(ann, 'easyqa_accounts'); assert.deepEqual(list.map(a => [a.email, a.games]), [['you@studio.example', ['Last Post']], ['me@company.example', []]]);
  const all = await rpc(ann, 'easyqa_projects'); assert.deepEqual(all.projects.map(p => p.name), ['Another project', 'LAST POST', 'Another project', 'Company game']); assert.deepEqual(all.missing, []); const pick = (id, a, p) => rpc(id, 'easyqa_pick', { ...mine, p_account: a, p_project: p });
  await fails(pick(ann, list[0].id, p2), 'PT400'); await own(bob); await fails(pick(bob, list[1].id, p2), 'PT404'); assert.deepEqual(await rpc(bob, 'easyqa_get', mine), { linked: false, accounts: 0 }, 'a new owner does not get the link of the old one'); await own(ann); const c = await pick(ann, list[1].id, p2); assert.equal(c.name, 'Company game'); assert.equal(c.account, 'me@company.example');
  for (const v of [r, g, c, list, all, await rpc(ann, 'my_games'), await rpc(ann, 'game_get', mine)]) assert.ok(!JSON.stringify(v).includes('eqa_pat_'), 'the token never comes back'); assert.ok(!JSON.stringify(await rpc(null, 'game_get', mine)).includes('company.example'));

  // no answer, ended there, project closed
  const says = async n => { await db.query("update app.easyqa set stats_at = now() - interval '6 minutes'"); await db.query("update extensions.answers set status = $1 where token = $2 and uri like '%/v1/%' and uri not like '%connections%'", [n, t2]); return rpc(ann, 'easyqa_get', mine); }; let x = await says(0); assert.equal(x.state, 'silent'); assert.equal(x.stats.reports, 3, 'the last numbers stay'); assert.deepEqual((await rpc(ann, 'easyqa_projects')).missing, ['me@company.example']); assert.equal((await says(401)).state, 'refused'); assert.equal((await says(404)).state, 'closed');
  // linked again: the new token takes over, the old one is ended, the game keeps its project
  const t3 = 'eqa_pat_' + 'c'.repeat(36); await pretend(db, { token: t3, code: 'three', email: 'me@company.example', project: p2, name: 'Company game' }); await back(ann, await leave(ann), 'three'); assert.equal(await asked('/connections/revoke', t2), 1); x = await rpc(ann, 'easyqa_get', mine); assert.equal(x.state, 'ok'); assert.equal(x.project, p2); assert.equal((await rpc(ann, 'easyqa_accounts')).length, 2);

  await rpc(ann, 'easyqa_unlink', mine); assert.deepEqual(await rpc(ann, 'easyqa_get', mine), { linked: false, accounts: 2 }); await fails(rpc(bob, 'easyqa_leave', { p_account: list[0].id }), 'PT404'); assert.deepEqual(await rpc(ann, 'easyqa_leave', { p_account: list[0].id }), { told: true }); assert.equal(await asked('/connections/revoke', TOKEN), 1);
  await db.query("update extensions.answers set status = 0 where token = $1", [t3]); assert.deepEqual(await rpc(ann, 'easyqa_leave', { p_account: list[1].id }), { told: false }, 'gone here also when EasyQA is silent'); assert.deepEqual(await rpc(ann, 'easyqa_accounts'), []); await own(was);
  for (const role of ['anon', 'authenticated']) for (const t of ['easyqa', 'easyqa_accounts', 'easyqa_visits']) await assert.rejects(db.transaction(async tx => { await tx.exec('set local role ' + role); await tx.query('select * from app.' + t); }), /permission denied/);
});

test('pictures go into the own folder only', async () => {
  const up = async name => (await rpc(eve, 'may_upload', { p_name: name })); assert.deepEqual([await up(eve + '/a.webp'), await up(ann + '/a.webp'), await up(eve + '/a.svg'), await up(eve + '/../a.webp')], [true, false, false, false]);
});

test('an account can be deleted with everything in it', async () => {
  await rpc(eve, 'account_delete'); assert.equal((await db.query('select count(*)::int as n from app.profiles where id = $1', [eve])).rows[0].n, 0); assert.equal((await rpc(null, 'games_list')).length, 1); await fails(rpc(null, 'profile_get', { p_username: 'eve' }), 'PT404');
});

test('a closed account can do nothing', async () => { await db.query('update app.profiles set is_banned = true where id = $1', [bob]); await fails(rpc(bob, 'me'), 'PT403'); await fails(rpc(bob, 'lobby_open', { p_game: 'last-post' }), 'PT403'); await fails(rpc(null, 'profile_get', { p_username: 'bob' }), 'PT404'); });
