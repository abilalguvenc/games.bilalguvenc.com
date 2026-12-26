# games.bilalguvenc.com

A free games site: a store page, a list of open lobbies for all games, accounts, friends, invites, favourites, playtime, achievements and reviews. Other people can publish their games too.

The site is static and lives on GitHub Pages. Accounts, data and the lobby server are one Supabase project. Games stay on their own pages and are shown in a frame. Players are connected directly to each other, the server only passes on the first messages.

## Try it on your computer

Node 20 or newer.

```sh
npm install
npm run dev     # http://localhost:8420, with its own small database. No Supabase needed
npm test        # the API against a real Postgres
npm run build   # the finished site in dist/
```

Sign in with any made-up address: no mail is sent, the code stands in the terminal. The first account is the admin. There is a second small game, `examples/starter`, to try lobbies in two windows. Delete `.local` to begin again.

## Put it online, once

The site shows no games before steps 1 and 2 are done: the database reads them from GitHub.

1. **Database.** Make a new project on [supabase.com](https://supabase.com/dashboard). Open the SQL editor, paste all of `supabase/setup.sql`, press Run. Take a new project and not the one of bilalguvenc.com: that one has sign-ups turned off.
2. **Address and key.** Under Settings, API Keys, copy the *publishable* key. Put it into `config.json` together with the project address (`https://….supabase.co`). Both are meant to be public. The secret key must never go in there, and the build refuses it.
3. **Sign-in.** Under Authentication:
   - URL Configuration: Site URL `https://games.bilalguvenc.com`, Redirect URL `https://games.bilalguvenc.com/**`.
   - Sign In / Providers: turn on Google, GitHub or Discord. Each one wants a client ID and a secret from its own developer page, and there the callback address that Supabase shows you. The buttons appear on the site by themselves.
   - Email: people sign in with a code, without a password. It needs your own mail server (SMTP), because the built-in one only writes to members of your Supabase team. The templates *Magic Link* and *Confirm sign up* have to show `{{ .Token }}`. Without a mail server, turn email off.
4. **GitHub.** Make a repository, push this folder to `main`. Under Settings, Pages: first set Source to *GitHub Actions*, then type the custom domain `games.bilalguvenc.com`. The other way round GitHub writes a CNAME commit in your name.
5. **DNS.** Where the `lastpost` record is, add a CNAME `games` that points to `abilalguvenc.github.io`. When the certificate is there, turn on *Enforce HTTPS*.
6. **Make yourself admin.** Sign in on the site, choose a username, then run this in the SQL editor:

   ```sql
   update app.profiles set is_admin = true where username = 'YOUR-USERNAME';
   ```

   Now there is a page `/admin/` for new games and reports. The games from `catalog/` become yours when you add their repository under **Publish a game**.
7. **Donations.** Add your links to `config.json`: `"donate": [{ "label": "Ko-fi", "url": "https://ko-fi.com/…" }]`. Until then the support page says that donations are not open yet.

## The Windows app

The folder `desktop/` is a small window for Windows, made with Electron. It shows the live site, so a change of the site is in the app at once and needs no new version of the app. Only the downloads and the windows belong to the app itself.

- **Play** brings the game up to date, then opens it in a window of its own, with its own picture in the taskbar. Its files lie on the computer, but it keeps its real address, so lobbies, achievements and saves work as in a browser.
- Downloaded games are checked at the start, before every game, and every half hour. A running game keeps its version until it is closed.
- Without internet, a downloaded game starts from the disk.
- The bar of the site is the title bar of the window: back, forward, the pages, downloads, the account. The app sets the class `topbar` for it (`desktop/preload.cjs`), the rest is in `site/style.css` and `deskBar` in `site/desk.js`. Its height stands in two places, `--bar` there and `BAR` in `desktop/main.js`.
- `site/desk.js` is the part of the site that only shows in the app: the title bar, Install, Remove, Desktop shortcut.
- A game closes its own window with `hub.quit()`, for a Quit in its menu. The overlay has one too, for games that know nothing of it. In a browser there is no quit: `site/play.js` gives it to the overlay only when the page runs in the app.
- Google and the others sign nobody in inside an app. That happens in the browser, and `/desktop/` sends the answer back.

A new version of the app: raise `version` in `desktop/package.json`, commit and push. `.github/workflows/desktop.yml` builds it and puts it under Releases, and the installed apps update themselves. The installer is not signed, so Windows warns when it is opened the first time.

```sh
cd desktop           # needs Node 22.12 or newer
npm install
npm test
npm start            # with the live site. For your own: GAMES_SITE=http://localhost:8420 GAMES_DATA=.local npm start
npm run build        # dist/Games-Setup.exe
```

## Add a game

The short way: say `Put my game on games.bilalguvenc.com. Read https://games.bilalguvenc.com/ai.md and follow it.` to an AI in the folder of the game. `site/ai/` has what it reads: the guide `ai.md`, short docs that it copies into the project, and `games.mjs`, a command line tool in one file. The tool signs in with a code from a mail, checks the game, makes a GitHub repository with GitHub Pages if there is none, and publishes. It keeps the sign-in in `~/.games-site/`, never in the project. When a field of `games.json` or the SDK changes, change `site/ai/` and `site/texts.js` too.

The long way, by hand:

A game lives in its own public repository or on its own address, and nothing about it is kept here. The main folder, or the place beside the page, has a file `games.json` with the title, the words, the paths of the pictures and the achievements. All fields are on `/developers/#file`, a real one is in [LastPost](https://github.com/abilalguvenc/LastPost/blob/main/games.json).

On the site: **Publish a game**, paste the address of the repository or of the page. The game is hidden until you press **Publish**, and **Hide** takes it off again. If something needed is missing, the page says what, and the game cannot be published. To change a game, change its file: the site looks every 15 minutes (`app.repos_read`, with pg_cron), or at once with **Read it again**. A game that is online keeps its last good version when the file breaks.

The game itself runs on GitHub Pages, or at the `url` in the file. A game from somebody else waits on `/admin/` until you publish it, and comes back there when its address changes.

Lobbies, invites and achievements take a few lines, see `/developers/` on the site or `examples/starter/index.html`:

```js
const hub = await GamesSDK.init({ game: 'my-game', version: '1.0' });
const room = await hub.host({ maxPlayers: 4 });
room.on('player', p => p.send('hello ' + p.name));
hub.unlock('first-win');
hub.on('overlay', open => open ? pause() : resume());   // Shift and Tab
hub.on('mute', muted => volume(muted ? 0 : 1));         // puts a mute button into the bar over the game
if (hub.canQuit) showQuitButton(() => hub.quit());      // only in the Windows app
```

A game with the SDK also has the overlay: Shift and Tab open friends, lobbies and achievements over it. Inside the site the page around the game draws it. On the game's own address the SDK loads the hidden page `/overlay/`, which answers only to the address the game is registered with. On a subdomain of the same domain the account reaches the game there too, on other domains browsers keep it away and people play as guests.

## Link an account with EasyQA

Somebody who publishes a game can link their account with EasyQA, under Account or on the page of the game. The button leads to `app.easyqa.io/authorize`, which shows what this site may do; after Allow the browser comes back to `/easyqa/`. A game and a project with the same name are connected at once, for the others the owner picks the project on the page of the game. An account can be linked with several EasyQA accounts, for example one of a company.

It is OAuth with PKCE. EasyQA knows this site by its name and the address `https://games.bilalguvenc.com/easyqa/`, both stand in its code (`packages/shared/src/schemas/s1/connections.ts`). The database talks to `api.easyqa.io` itself (extension `http`), so the access never reaches a browser, and it keeps the numbers for five minutes. On your computer nobody can press Allow for `localhost`, the tests stand in for EasyQA.

In the game itself the owner has `hub.easyqa`, for everybody else it is `null`. `numbers()` gives the same numbers without the email address of the EasyQA account. `allow(code)` signs the owner in to EasyQA inside the game: the game gets a code from EasyQA, the page around it hands the code to the database, and the link lets EasyQA take it, with the right `devices:approve`. The page puts in the name of its own game and the database looks who owns it, so no game can ask for another one. A link from before EasyQA had this right says no, then the page of the game offers to link it again. Until then the game shows the code and the owner types it in at EasyQA.

A database from before this needs the files `20261225000000_easyqa.sql` and `20261226000000_easyqa_account.sql` from `supabase/migrations`, once each and in this order. After them comes `20261227000000_github.sql`, for the games from GitHub, and `20261228000000_lobby_take.sql`, with which a lobby goes to another host, and `20261229000000_anywhere.sql`, for games that are not on GitHub, and `20261230000000_easyqa_device.sql`, for the sign-in to EasyQA inside a game.

## What is where

| Folder | |
|---|---|
| `site/` | the pages. `views.js` draws them, in the browser and in the build |
| `site/overlay.js` | what a running game may ask for, and the overlay over it |
| `site/sdk/` | the file that games load, and its types |
| `site/ai/` | the guide, the docs and the command line tool for an AI that puts a game here |
| `supabase/migrations/` | tables and the whole API. After a change run `npm run setup` |
| `catalog/` | the repositories of the games that are there from the start |
| `tools/` | build, dev server, the small Supabase for your computer |

A change to the database after the first setup needs a new file in `supabase/migrations/`, and only that file goes into the SQL editor.

## Good to know

- A lobby disappears 100 seconds after its host was last heard.
- About one pair of players in ten cannot connect directly, for example behind strict company networks. A TURN server fixes that and costs money. The SDK takes one with `iceServers`.
- Achievements and playtime are for fun. Somebody who knows how can cheat with them.
- A free Supabase project is paused after a week with hardly any visitors. You wake it up in the dashboard.
- New games get a page for search engines with the daily build. GitHub stops that run after 60 days without a commit, one click under Actions starts it again.
