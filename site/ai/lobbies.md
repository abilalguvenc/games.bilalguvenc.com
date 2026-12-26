# Lobbies

For games that people play together over the internet. The SDK puts the lobby on the list of the site and connects the browsers directly. There is no server to run. The host's browser decides, the guests send what they want to do.

```js
// the host
const room = await hub.host({ maxPlayers: 4, title: 'Beginners welcome', detail: 'Level 1' });
room.on('player',  p => p.send({ hello: p.name }));    // p.id, p.name
room.on('message', (data, p) => handle(p.id, data));   // check everything a guest sends
room.on('leave',   p => remove(p.id));
room.send(world, { fast: true });                      // to everybody. fast = may get lost, for positions
room.update({ state: 'playing', detail: 'Level 7' });  // keeps the list honest
room.close();

// a guest
const lobbies = await hub.lobbies();                   // code, host.name, players, max_players
const room = await hub.join(code);
room.send({ jump: true });                             // to the host
room.on('message', data => draw(data));
room.on('closed',  why => backToMenu(why.message));
```

## What a player expects

1. A button **Play with friends** that opens a lobby and shows `room.code`, with **Invite**: `room.invite()` opens the friends of the site, or copies the link.
2. A list of open lobbies, or a field for a code.
3. Invitations that work. Without this they lead nowhere:

```js
if (hub.joinCode) startAsGuest(await hub.join(hub.joinCode));              // once, at the start
hub.on('join', async code => startAsGuest(await hub.join(code)));          // they pressed Join in the overlay while playing
```

Every `host` and `join` can fail (closed, full, no connection): catch it and show `e.message`, it is written for players.

If the game has its own network code, use the lobby only as a post box with `signalOnly: true`: {{site}}/developers/#signals. A game that already runs its own server can keep it, and use `hub.host` and `inLobby` only for the list.

A whole small example: https://github.com/abilalguvenc/games.bilalguvenc.com/blob/main/examples/starter/index.html

Test with two windows, one of them private: open a lobby, join with the code, close the host.
