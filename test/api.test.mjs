// The API against the real migration, in a Postgres that lives in memory.   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CODE, createBackend, github, pretend, PROJECT, TOKEN, website } from '../tools/local-backend.mjs';

// Last Post as it stands on GitHub, with 12 achievements, the last one hidden
const LP = 'abilalguvenc/LastPost', post = { owner: 'ann', title: 'Last Post', tagline: 'Hold the wall.', description: ['The town is lost. Post 7 is not. Hold it for ten nights.', '', '## By day', '- Build'], url: 'https://lastpost.example.com/', cover: 'docs/cover.jpg', screenshots: ['docs/day.jpg'], players: { min: 1, max: 4 }, microphone: true, achievements: [{ key: 'first-light', name: 'First light', about: 'Hold a night.' }, ...Array.from({ length: 10 }, (_, i) => ({ key: 'more-' + i, name: 'More ' + i })), { key: 'last-one', name: 'The last one', secret: true }] };
const B = await createBackend({ internet: db => github(db, LP, { 'games.json': post, 'docs/cover.jpg': true, 'docs/day.jpg': true }, { pages: [post.url] }) }), { rpc, db } = B;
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
  assert.deepEqual(open, ['game_get', 'games_list', 'lobby_find', 'lobby_join', 'lobby_leave', 'lobby_list', 'lobby_open', 'lobby_poll', 'lobby_send', 'lobby_take', 'lobby_update', 'profile_get', 'reviews_list']);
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

test('a lobby changes hands: same code, new host, and the old ticket is worth nothing', async () => {
  const h = await rpc(ann, 'lobby_open', { p_game: 'last-post', p_visibility: 'friends', p_max: 4 }), g = await rpc(null, 'lobby_join', { p_code: h.lobby.code, p_name: 'Two' }); await rpc(ann, 'lobby_update', { p_ticket: h.ticket, p_players: 3 });
  await fails(rpc(null, 'lobby_take', { p_ticket: g.ticket }), 'PT410'); await rpc(bob, 'lobby_open', { p_game: 'last-post' });
  const t = await rpc(bob, 'lobby_take', { p_ticket: h.ticket }); assert.equal(t.lobby.code, h.lobby.code); assert.equal(t.lobby.host.username, 'bob'); assert.equal(t.lobby.players, 3); assert.equal(t.lobby.visibility, 'friends'); assert.equal(t.peer, h.peer); assert.notEqual(t.ticket, h.ticket);
  assert.equal((await db.query('select count(*)::int as n from app.lobbies')).rows[0].n, 1, 'one lobby per person and game');
  await fails(rpc(ann, 'lobby_update', { p_ticket: h.ticket, p_players: 1 }), 'PT410'); await fails(rpc(ann, 'lobby_take', { p_ticket: h.ticket }), 'PT410'); await rpc(ann, 'lobby_leave', { p_ticket: h.ticket }); assert.ok(await rpc(null, 'lobby_find', { p_code: h.lobby.code }), 'the old host cannot close it');
  await rpc(null, 'lobby_send', { p_ticket: g.ticket, p_data: 'hello' }); assert.equal((await rpc(bob, 'lobby_poll', { p_ticket: t.ticket })).messages.at(-1).data, 'hello', 'the post box goes along');
  const w = await rpc(null, 'lobby_take', { p_ticket: t.ticket, p_name: 'Wanda' }); assert.equal(w.lobby.visibility, 'private', 'without an account it is not for friends, and not for everybody either'); assert.equal(w.lobby.host.name, 'Wanda'); assert.equal((await rpc(null, 'lobby_list')).length, 0);
  await rpc(null, 'lobby_leave', { p_ticket: w.ticket }); await fails(rpc(null, 'lobby_find', { p_code: h.lobby.code }), 'PT404');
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

test('Last Post comes from its own repository', async () => {
  const g = await rpc(null, 'game_get', { p_slug: 'last-post' }); assert.equal(g.cover, 'https://raw.githubusercontent.com/' + LP + '/' + 'a'.repeat(40) + '/docs/cover.jpg'); assert.equal(g.about, post.description.join('\n')); assert.equal(g.source_url, 'https://github.com/' + LP); assert.equal(g.mic, true);
  await fails(rpc(bob, 'game_add', { p_repo: LP }), 'PT403'); const a = await rpc(ann, 'game_add', { p_repo: 'https://github.com/' + LP }); assert.deepEqual([a.slug, a.status, a.problems], ['last-post', 'published', []], 'whom the file names gets it, and it stays online'); await db.query("update app.games set owner = null where slug = 'last-post'");
});

test('somebody else publishes a game from GitHub', async () => {
  const R = 'eve-dev/flowers.js', page = 'https://eve-dev.github.io/flowers.js/', good = { owner: 'Eve', title: 'Çiçek & Co!', tagline: 'Grow', description: 'You grow flowers and sell them to people who like flowers.', cover: './docs/cover.webp', tags: ['Calm', 'calm'], players: { min: 1, max: 2 }, achievements: [{ key: 'one', name: 'One' }, { key: 'two', name: 'Two' }] };
  let n = 0; const push = (f, more = {}) => github(db, R, { 'games.json': f, 'docs/cover.webp': true, 'docs/one.png': true, ...more }, { commit: String(++n).padStart(40, '0'), pages: [page] }), add = (id = eve, repo = 'https://github.com/' + R + '.git') => rpc(id, 'game_add', { p_repo: repo }), again = (id = eve, slug = 'cicek-co') => rpc(id, 'game_refresh', { p_slug: slug }), show = (on, id = eve) => rpc(id, 'game_show', { p_slug: 'cicek-co', p_on: on });
  await fails(rpc(null, 'game_add', { p_repo: R }), '42501'); for (const r of ['', 'flowers', 'https://gitlab.com/a/b', 'https://github.com/eve-dev', 'https://github.com/eve-dev/..', 'https://evil.example/github.com/a/b']) await fails(add(eve, r), 'PT400'); await fails(add(), 'PT400');
  await push('{ "title": "x", }'); await assert.rejects(add(), /cannot be read/); await push({ ...good, owner: undefined }); await assert.rejects(add(), /"owner": "eve"/); await push({ ...good, owner: 'ann' }); await fails(add(), 'PT403'); assert.equal((await rpc(eve, 'my_games')).length, 0);

  // something is missing: it is here, hidden, and says what
  await push({ owner: 'eve', title: 'Çiçek & Co!', cover: 'docs/Cover.webp', players: 'two', tags: 'calm', screenshots: ['../x.png', 'https://evil.example/x.png', 'docs/one.png'], achievements: [{ key: 'Bad Key', name: 'x' }, 'one', { key: 'one' }] });
  let g = await add(); assert.deepEqual([g.slug, g.status, g.repo], ['cicek-co', 'draft', R]); assert.deepEqual(g.problems.map(p => p.split(':')[0]), ['tagline', 'description', 'players', 'cover']); assert.match(g.problems[3], /docs\/Cover\.webp is not in the repository/); assert.deepEqual(g.hints.map(p => p.split(':')[0]), ['screenshots', 'screenshots', 'achievements', 'achievements', 'achievements']); assert.equal(g.shots.length, 1);
  await fails(show(true), 'PT400'); await fails(rpc(boss, 'admin_game', { p_slug: g.slug, p_status: 'published' }), 'PT400'); await fails(rpc(null, 'game_get', { p_slug: g.slug }), 'PT404'); for (const f of [again, id => show(true, id)]) await fails(f(ann), 'PT404');

  await push(good); g = await again(); assert.deepEqual([g.problems, g.hints, g.status, g.url, g.tags], [[], [], 'draft', page, ['calm']]); assert.match(g.cover, /\/0{39}5\/docs\/cover\.webp$/);
  const l = await rpc(eve, 'lobby_open', { p_game: g.slug }); assert.equal((await rpc(null, 'lobby_list')).length, 0, 'lobbies of a hidden game are not on the list'); assert.ok(await rpc(null, 'lobby_find', { p_code: l.lobby.code }), 'but they work'); await rpc(eve, 'lobby_leave', { p_ticket: l.ticket });
  assert.equal((await show(true)).status, 'pending'); await fails(rpc(eve, 'admin_game', { p_slug: g.slug, p_status: 'published' }), 'PT403'); await rpc(boss, 'admin_game', { p_slug: g.slug, p_status: 'published' }); assert.equal((await rpc(null, 'games_list')).length, 2);
  assert.equal((await show(false)).status, 'draft'); assert.equal((await again()).status, 'draft', 'reading it again does not publish it'); await db.query("update app.games set checked_at = null"); await db.query('select app.repos_read()'); assert.equal((await rpc(null, 'games_list')).length, 1); assert.equal((await show(true)).status, 'published', 'it was looked at before');

  // online: words change by themselves, a broken file changes nothing
  await rpc(eve, 'achievement_unlock', { p_game: g.slug, p_key: 'one' }); await push({ ...good, tagline: 'Grow more' }); await db.query('select app.repos_read()'); const seen = async () => rpc(null, 'game_get', { p_slug: g.slug }); assert.equal((await seen()).tagline, 'Grow more');
  await push({ ...good, tagline: '', title: 'Broken' }); g = await again(); assert.deepEqual([g.status, g.title, g.tagline, g.problems.length], ['published', 'Çiçek & Co!', 'Grow more', 1]); await push('nonsense'); assert.equal((await again()).problems.length, 1); assert.equal((await seen()).tagline, 'Grow more');
  await push({ ...good, owner: 'bob' }); assert.match((await again()).problems[0], /owner/); assert.equal((await seen()).title, 'Çiçek & Co!');
  await push({ ...good, achievements: [{ key: 'two', name: 'Two' }, { key: 'O N E', name: 'One' }] }); g = await again(); assert.deepEqual(g.achievements.map(a => a.key).sort(), ['one', 'two'], 'a slip deletes nothing'); await push({ ...good, achievements: undefined }); assert.equal((await again()).achievements.length, 2); await push({ ...good, achievements: good.achievements.slice(1) }); assert.deepEqual((await again()).achievements.map(a => a.key), ['two']);

  // GitHub is silent, then a new address
  await db.query("update extensions.answers set status = 0 where uri like '%eve-dev%atom'"); await fails(again(), 'PT502'); assert.equal((await seen()).status, 'published');
  for (const url of ['javascript:alert(1)', 'http://a.com', 'https://games.bilalguvenc.com/x', 'https://closed.example.com/', 'http://localhost:3000/']) { await push({ ...good, url }); g = await again(); assert.deepEqual([g.status, g.url, g.problems.length], ['published', page, 1], url); }
  await push({ ...good, url: 'https://other.example.com/' }); await db.query("insert into extensions.answers (uri, token, status) values ('https://other.example.com/', 'HEAD', 200)"); assert.equal((await again()).status, 'pending', 'a new address is looked at again'); await rpc(boss, 'admin_game', { p_slug: g.slug, p_status: 'published' }); await push({ ...good, url: 'https://other.example.com/', microphone: true }); assert.equal((await again()).status, 'pending', 'and so is the microphone');
  await show(false); await push({ ...good, url: 'http://localhost:3000/' }); g = await again(); assert.deepEqual([g.status, g.url], ['draft', 'http://localhost:3000/']); await fails(show(true), 'PT400');
  await rpc(boss, 'admin_game', { p_slug: g.slug, p_status: 'hidden', p_note: 'No.' }); await push(good); assert.equal((await again()).status, 'hidden'); await fails(show(true), 'PT403'); await fails(show(false), 'PT403'); await rpc(boss, 'admin_game', { p_slug: g.slug, p_status: 'published' });
  await fails(rpc(eve, 'review_save', { p_slug: g.slug, p_up: true }), 'PT403');
});

test('a game on any other address', async () => {
  const at = 'https://ball.example.com/play/', good = { owner: 'eve', title: 'Ball', tagline: 'Roll', description: 'You roll a ball through forty small rooms.', cover: 'pics/cover.jpg', icon: 'pics/icon.png', players: { min: 1, max: 1 } }, up = (f, more = {}, o) => website(db, at, { 'games.json': f, 'pics/cover.jpg': true, 'pics/icon.png': 'page', ...more }, o), add = (id = eve, a = at) => rpc(id, 'game_add', { p_repo: a });
  for (const a of ['http://ball.example.com/', 'https://ball/', 'https://127.0.0.1/', 'https://localhost/', 'https://[::1]/', 'https://me@ball.example.com/', 'https://games.bilalguvenc.com/x/', 'https://github.com/eve-dev', 'https://ball.example.com/../x', 'javascript:alert(1)']) await fails(add(eve, a), 'PT400'); await fails(add(), 'PT400');
  await up({ ...good, owner: 'ann' }); await fails(add(), 'PT403'); await up(good, {}, { frame: 'DENY' }); let g = await add(eve, 'ball.example.com/play/index.html?x=1#y'); assert.deepEqual([g.slug, g.repo, g.url, g.cover, g.source_url, g.status], ['ball', at, at, at + 'pics/cover.jpg', '', 'draft']); assert.match(g.problems.join(), /^url: this page forbids/); assert.match(g.hints.join(), /^icon: There is no picture/, 'the start page instead of a picture');
  await up(good, { 'pics/icon.png': true }); g = await add(eve, 'https://Ball.example.com/play'); assert.deepEqual([g.problems, g.hints, g.icon], [[], [], at + 'pics/icon.png']); assert.equal((await rpc(eve, 'game_show', { p_slug: 'ball', p_on: true })).status, 'pending'); await rpc(boss, 'admin_game', { p_slug: 'ball', p_status: 'published' });
  const asked = async f => (await db.query('select asked from extensions.answers where uri = $1 order by asked desc', [at + f])).rows[0].asked, clock = async () => { await db.query('update app.games set checked_at = null'); await db.query('select app.repos_read()'); }, pics = await asked('pics/cover.jpg'); await clock(); assert.equal(await asked('pics/cover.jpg'), pics, 'nothing new costs one question');
  await up({ ...good, tagline: 'Roll on' }, { 'pics/icon.png': true }); await clock(); assert.equal((await rpc(null, 'game_get', { p_slug: 'ball' })).tagline, 'Roll on');
  await db.query("update extensions.answers set status = 0 where uri = $1", [at + 'games.json']); await clock(); assert.equal((await rpc(null, 'game_get', { p_slug: 'ball' })).status, 'published', 'no answer changes nothing'); await rpc(eve, 'game_delete', { p_slug: 'ball' });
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

test('the owner signs in to EasyQA inside the game, and nobody else', async () => {
  const mine = { p_slug: 'last-post' }, code = 'WDJB-MJHT', was = (await db.query("select owner from app.games where slug = 'last-post'")).rows[0].owner, own = id => db.query("update app.games set owner = $1 where slug = 'last-post'", [id]), go = (id, p_code = code, p_slug = 'last-post') => rpc(id, 'easyqa_device', { p_slug, p_code });
  const link = async (o, id = ann) => { await pretend(db, o); const s = new URL((await rpc(id, 'easyqa_start')).url).searchParams.get('state'); await rpc(id, 'easyqa_finish', { p_code: o.code, p_state: s }); }, at = p => '%/projects/' + p + '/device-sessions', sent = async (p, t) => (await db.query('select asked, sent from extensions.answers where uri like $1 and token = $2', [at(p), t])).rows[0];
  const says = (status, code, t) => db.query("update extensions.answers set status = $1, body = $2 where uri like '%/device-sessions' and token = $3", [status, code?.startsWith('<') ? code : JSON.stringify({ type: 'about:blank', status, code, title: 'No' }), t]), old = async () => (await rpc(ann, 'easyqa_get', mine)).old, again = () => db.query("delete from app.hits where key like 'easyqa%'");
  await own(ann); await again(); await fails(go(null), '42501'); for (const id of [bob, boss]) await fails(go(id), 'PT404'); await fails(go(ann, code, 'cicek-co'), 'PT404'); await fails(go(ann, code, 'nothing'), 'PT404'); assert.deepEqual(await go(ann), { ok: false, why: 'unlinked' });

  // the code goes to the project of this game, with the link of its owner, and to nothing else
  const t1 = 'eqa_pat_' + 'd'.repeat(36); await link({ token: t1, code: 'four', email: 'ann@studio.example', name: 'Last Post' }); assert.deepEqual(await go(ann, ' wdjb mjht'), { ok: true }); assert.deepEqual(await sent(PROJECT, t1), { asked: 1, sent: '{"userCode": "WDJBMJHT"}' });
  for (const c of [null, '', 'WDJB-MJH', 'WDJB-MJHTT', 'AEIO-UUUU', '1234-5678', 'WDJB_MJHT', code + '/../x', 'x'.repeat(9999)]) await fails(go(ann, c), 'PT400'); assert.equal((await sent(PROJECT, t1)).asked, 1, 'what is no code is never sent');
  for (const id of [bob, boss, eve]) await fails(go(id), 'PT404'); await own(bob); assert.deepEqual(await go(bob), { ok: false, why: 'unlinked' }, 'a new owner does not sign in with the link of the old one'); await fails(go(ann), 'PT404'); await own(ann); assert.equal((await sent(PROJECT, t1)).asked, 1);

  // EasyQA says no. Only a link that may not do this is an old one
  for (const [s, c, why] of [[400, 'invalid_code', 'refused'], [403, 'device_login_disabled', 'refused'], [403, '<html>403</html>', 'refused'], [404, 'not_found', 'refused'], [410, 'device_code_expired', 'refused'], [500, 'internal_error', 'silent'], [0, null, 'silent']]) { await says(s, c, t1); const r = await go(ann); assert.deepEqual(r, { ok: false, why }, s + ' ' + c); } assert.equal(await old(), false); await again();
  await says(403, 'missing_scope', t1); const no = await go(ann); assert.deepEqual(no, { ok: false, why: 'old' }); assert.equal(await old(), true); assert.equal((await rpc(ann, 'easyqa_get', mine)).state, 'ok', 'the numbers go on');
  const t2 = 'eqa_pat_' + 'e'.repeat(36); await link({ token: t2, code: 'five', email: 'ann@studio.example', name: 'Last Post' }); assert.equal(await old(), false, 'linked again'); assert.deepEqual(await go(ann), { ok: true }); await says(401, 'credential_invalid', t2); assert.deepEqual(await go(ann), { ok: false, why: 'old' }, 'the link was ended there');

  await again(); await says(200, 'fine', t2); for (let i = 0; i < 10; i++) assert.equal((await go(ann)).ok, true); await fails(go(ann), 'PT429'); assert.ok(!JSON.stringify([no, await rpc(ann, 'easyqa_get', mine)]).includes('eqa_pat_')); for (const a of await rpc(ann, 'easyqa_accounts')) await rpc(ann, 'easyqa_leave', { p_account: a.id }); await own(was);
});

test('an account can be deleted with everything in it', async () => {
  await rpc(eve, 'account_delete'); assert.equal((await db.query('select count(*)::int as n from app.profiles where id = $1', [eve])).rows[0].n, 0); assert.equal((await rpc(null, 'games_list')).length, 1); await fails(rpc(null, 'profile_get', { p_username: 'eve' }), 'PT404');
});

test('a closed account can do nothing', async () => { await db.query('update app.profiles set is_banned = true where id = $1', [bob]); await fails(rpc(bob, 'me'), 'PT403'); await fails(rpc(bob, 'lobby_open', { p_game: 'last-post' }), 'PT403'); await fails(rpc(null, 'profile_get', { p_username: 'bob' }), 'PT404'); });
