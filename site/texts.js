// The pages that are only words. They are written by the build and need nothing in the browser.
import { html } from './html.js';
import { nothing } from './views.js';
const code = s => html`<pre tabindex="0"><code>${s.trim()}</code></pre>`;

export const support = c => html`<div class="text"><h1>Support</h1>
  <p>Every game here is free. No ads, nothing to buy, and nobody plays better because they paid. Donations pay for the server and the time that goes into new games.</p>
  ${c.donate.length ? html`<p class="row">${c.donate.map(d => html`<a class="button go big" href="${d.url}" rel="noopener" target="_blank">${d.label}</a>`)}</p>` : nothing('Donations are not open yet', 'Until then: write a review, invite a friend, tell somebody about a game you like.')}
  <h2>Games by other people</h2><p>If somebody else made a game and takes donations, there is a button on the page of that game. That money goes to them directly, not through this site.</p>
  <h2>Other ways to help</h2><ul><li>Write a review. It shows others what is worth playing.</li><li>Report what does not work or does not belong here.</li><li><a href="/publish/">Publish a game</a> of your own.</li></ul></div>`;

export const privacy = c => html`<div class="text"><h1>Privacy</h1>
  <p>This page says what this site stores, why, and how you get rid of it.</p>
  <h2>Without an account</h2><p>You can look around and play. Nothing about you is saved. If you open or join a lobby as a guest, the name you typed is shown to the others until the lobby closes. To stop floods, the server keeps a scrambled form of your internet address for about a day.</p>
  <h2>With an account</h2><p>The server keeps your email address or the sign-in service you chose, your name, username and the text about you, your friends and the people you blocked, your favourites, playtime, last played games, achievements, reviews, reports and the games you publish. Your email address is never shown to anybody.</p><p>Everybody can see your name, username, text and reviews. Your games, playtime and achievements are visible to everybody or only to friends, as you choose under <a href="/account/">Account</a>. Friends also see whether you are online and what you are playing.</p>
  <h2>Playing together</h2><p>Players are connected directly, without a server in between. For that, the browsers of the host and of whoever joins the lobby exchange their internet addresses. The browser finds its own address with the help of a public server of Google or Cloudflare. If you do not want strangers to see your address, open lobbies only for friends or play alone.</p>
  <h2>Games</h2><p>Every game runs on the page of the person who made it, inside a frame. It gets your name and username when you are signed in, never your email address, your password or the key to your account. A game that uses our lobbies loads a small part of this site on its own page too, for the overlay with your friends. If your browser lets it reach your account, the game gets your name there as well, and your playtime counts. What a game stores itself is up to its maker.</p>
  <h2>Cookies</h2><p>There are none, and no ads or statistics from others. Your browser remembers that you are signed in. A trailer from YouTube loads only after you click it.</p>
  <h2>Who else is involved</h2><p>The pages come from GitHub Pages. Accounts and data are stored at Supabase. If you sign in with Google, GitHub or Discord, that service learns that you use this site. If you publish a game you can link your account with EasyQA. You allow it on a page of EasyQA, which says what this site may read. Then the server keeps the access it was given, the email address of that EasyQA account and the names of the projects you chose, and asks EasyQA for the numbers. Only you see them. Unlink in your account ends the access and deletes all of it here.</p>
  <h2>Delete it</h2><p>Under <a href="/account/">Account</a> you can delete your account at any time, with everything that belongs to it. Pictures you uploaded for a game are removed on request. For questions, write to the operator of this site: <a href="${c.site.mail ? 'mailto:' + c.site.mail : c.site.github}">${c.site.mail || c.site.github.replace('https://', '')}</a>.</p></div>`;

export const developers = c => { const u = c.site.url, api = c.supabase.url || 'https://YOUR-PROJECT.supabase.co', key = c.supabase.key || 'PUBLISHABLE-KEY'; return html`<div class="text docs"><h1>For developers</h1>
  <p>Your game stays where it is: on GitHub Pages, on your own server, anywhere with https. This site shows it in a frame and gives it players, accounts and a lobby server.</p>
  <h2>What works without a line of code</h2><p><a href="/publish/">Add your game</a> and it has a page with pictures, reviews, favourites and playtime. Your server only has to allow the frame: do not send <code>X-Frame-Options</code>. GitHub Pages does not.</p>

  <h2>The SDK</h2><p>One file, nothing to install, no account and no key. It works inside this site and on your own page.</p>
  ${code(`<script src="${u}/sdk/v1.js"></script>
<script type="module">
  const hub = await GamesSDK.init({ game: 'my-game', version: '1.0' });
  console.log('Hello ' + hub.player.name);
</script>`)}<p><code>game</code> is the last part of the address of your game here, like <code>last-post</code>. There are <a href="/sdk/v1.d.ts">types for TypeScript</a>.</p>

  <h2 id="lobbies">Lobbies with the connection included</h2><p>The SDK opens the lobby, puts it on the list and connects the browsers directly to each other. You only send messages.</p>
  ${code(`// the host
const room = await hub.host({ maxPlayers: 4, title: 'Beginners welcome', detail: 'Level 1' });
room.on('player',  p => p.send({ hello: p.name }));
room.on('message', (data, p) => room.send(data));      // to everybody
room.on('leave',   p => console.log(p.name + ' has left'));

// a guest
const lobbies = await hub.lobbies();
const room = await hub.join(lobbies[0].code);
room.send({ jump: true });                             // to the host
room.send(new Float32Array([x, y]), { fast: true });   // may get lost, never waits
room.on('message', data => draw(data));
room.on('closed',  why => alert(why.message));`)}
  <p>Everybody is connected to the host, and the host passes on what the others need. Anything JSON can carry arrives as it was, bytes arrive as a <code>Uint8Array</code>.</p>

  <h2 id="shift-tab">The overlay</h2><p>Shift and Tab open it over your game, inside this site and on your own page: the player's lobby, all open lobbies, friends, invitations and achievements. You do nothing for it. A good game stops while it is open, and lets people join without a restart:</p>
  ${code(`hub.on('overlay', open => open ? game.pause() : game.resume());
hub.on('mute',    muted => game.volume(muted ? 0 : 1)); // the site shows a mute button over your game if you have this line
hub.on('join',    code => startAsGuest(code));         // they pressed Join. Without this the game starts again with the code
room.on('update', lobby => show(lobby.visibility));    // they changed who can join

hub.mute(true);                                        // your own mute switch was used: the button follows
hub.overlay();                                         // open it from a button of yours
GamesSDK.init({ game: 'my-game', overlay: false });    // if your game needs Shift and Tab itself`)}
  <p>On your own page the SDK loads a hidden frame of this site for it. Browsers do not let that frame reach the account if your page is on another domain. Then people play as guests there, and the overlay offers to open the game here. The name of a signed-in player comes with <code>hub.on('player')</code> a moment after the start.</p>

  <h2>Invites</h2><p>Whoever comes through an invitation or the lobby list starts your game with a code. Look for it once at the start:</p>
  ${code(`if (hub.joinCode) startAsGuest(await hub.join(hub.joinCode));

room.invite();   // opens the overlay with the friends. Without it, it copies the link
room.link;       // ${u}/join/?c=ABC123`)}

  <h2>Keep the list honest</h2>
  ${code(`room.update({ state: 'playing', detail: 'Level 7' });
room.update({ visibility: 'friends' });   // public, friends or private: only with the link
room.closeLobby();                        // off the list, the players stay connected
room.close();                             // the end for everybody`)}<p>The number of players is updated by itself. If the host closes the game, the lobby disappears after a short time.</p>

  <h2 id="signals">You already have your own network code</h2><p>Then use the lobby only as a post box. The host gets a line to every guest and both send texts of up to 16,000 characters, for example a WebRTC offer and its answer.</p>
  ${code(`const room = await hub.host({ maxPlayers: 4, signalOnly: true });
room.on('guest', async line => {
  await line.send(await myNet.makeOffer());
  await myNet.accept(await line.receive());
  room.update({ players: myNet.count });               // here you count yourself
});

const room = await hub.join(code, { signalOnly: true });
const answer = await myNet.answer(await room.line.receive());
await room.line.send(answer);
room.close();                                          // the post box, the direct line is there
hub.inLobby(code);                                     // the site shows it. hub.inLobby(null) when they leave`)}

  <h2 id="achievements">Achievements</h2><p>Write them down when you <a href="/publish/">publish the game</a>. Each has a short key, and the game says when it is done:</p>
  ${code(`hub.unlock('first-win');`)}<p>Call it as often as you like, it counts once. It works for signed-in players and does nothing otherwise. Achievements are for fun: whoever knows how can unlock them without playing.</p>

  <h2>Try it before you publish</h2><p>Save your game as a draft with an address like <code>http://localhost:3000</code> and press <b>Test it</b>. Only you see it, and lobbies already work with their code.</p>

  <h2 id="http">Without the SDK</h2><p>Every call is a POST with JSON. Lobbies need no account.</p>
  ${code(`curl ${api}/rest/v1/rpc/lobby_list \\
  -H "apikey: ${key}" -H "content-type: application/json" \\
  -d '{"p_game": "last-post"}'`)}
  <div class="scroll"><table><thead><tr><th>Call</th><th>What you send</th><th>What you get</th></tr></thead><tbody>
  ${[['games_list', '', 'All games'], ['game_get', 'p_slug', 'One game with its achievements'], ['lobby_list', 'p_game, or nothing for all games', 'Open lobbies'], ['lobby_find', 'p_code', 'One lobby'], ['lobby_open', 'p_game, p_name, p_title, p_max, p_visibility, p_version, p_detail, p_state', 'The lobby and a secret ticket'], ['lobby_update', 'p_ticket and what changed: p_players, p_max, p_state, p_title, p_detail, p_visibility', 'The lobby'], ['lobby_join', 'p_code, p_name', 'A ticket for this guest. The host gets a message of the kind join'], ['lobby_send', 'p_ticket, p_data, and p_to if you are the host', ''], ['lobby_poll', 'p_ticket, p_after: the number of the last message you have', 'New messages. The host has to ask at least once a minute, that keeps the lobby open'], ['lobby_leave', 'p_ticket', '']].map(r => html`<tr><td><code>${r[0]}</code></td><td>${r[1]}</td><td>${r[2]}</td></tr>`)}</tbody></table></div>
  <p>If something is wrong, the answer has a status like 404 and a <code>message</code> in plain words that you can show to players.</p></div>`; };
