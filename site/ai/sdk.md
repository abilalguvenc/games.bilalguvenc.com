# The SDK

One script, no key, nothing to install. It works inside {{host}} and on the game's own page. Types: {{site}}/sdk/v1.d.ts

```html
<script src="{{site}}/sdk/v1.js"></script>
```

```js
let hub = null;
try { hub = await GamesSDK.init({ game: 'my-game', version: '1.0' }); } catch { /* the game runs without the site */ }
```

`game` is the short name of the game on the site. `node games.mjs check` guesses it from the title, `node games.mjs add` says it for sure. Change `version` when two versions cannot play together.
Put both lines after the scripts of the game, so that it starts without waiting: the script can be slow or blocked, and init can take two seconds. If the script is not there, the try above is enough.

## Always

```js
hub?.on('overlay', open => open ? game.pause() : game.resume());   // Shift and Tab: friends, lobbies, achievements
hub?.on('mute', muted => game.volume(muted ? 0 : 1));              // this line gives the site a mute button for the game
```

- Pause means: the clock stands still, no input, no sound. In a match with others the game goes on, only the input stops.
- If the player had paused the game before, do not start it when the overlay closes.
- The mute button is in the bar of the site over the game, not on the game's own page.
- Mute the whole sound (the master gain, `Howler.mute`, `game.sound.mute`), and keep the volume the player chose.
- A mute switch in the game tells the site: `hub.mute(true)`.
- A game without sound leaves out the second line.

## The player

```js
hub.player.name        // 'Guest' without an account
hub.player.id          // stays the same for ever, null for a guest
hub.player.signedIn
hub.on('player', p => showName(p.name));   // they signed in, or the name came a moment later
```

Use the name if the game shows one, on a score list or over a figure. Otherwise leave it out. Never ask for a password or an email address in the game.

## Full screen, friends, reviews, playtime

The site has them. If the game has its own full screen button, it may stay. If the game needs Shift and Tab itself: `GamesSDK.init({ game, overlay: false })` and a button that calls `hub.overlay()`.

## Engines

Load the script in the HTML page around the game, keep `hub` on `window` and call it from there: Unity WebGL with a .jslib and `SendMessage`, Godot with `JavaScriptBridge`, Construct and GameMaker with their JavaScript blocks. Phaser, PixiJS and three.js use it directly.

## Test

Before the game is on the site, its short name is unknown there. init works, but Shift and Tab do nothing and the console shows one 404 for it. That is right. So test your own part:

- Call what you gave to `overlay` and `mute` yourself, from the console: does everything stop, go on, and fall silent?
- Block the script in the browser: does the game start and play as before?
- Open the game with the script: apart from that 404 there are no errors.

The overlay, the mute button and the achievements are tested on the site, after `node games.mjs add`, see step 8 of the guide. They work only at the address the game is registered with.
