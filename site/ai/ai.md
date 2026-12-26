---
name: publish-a-game
description: Puts a browser game on {{site}}, a free games site with accounts, friends, lobbies and achievements. Use when somebody wants their game there, or wants to change a game that is there.
---

# Put a game on {{host}}

You do the work. The person only gives an email address, a code, a username, and says yes where it says **ask**.
You need a terminal with Node 18 or newer, in the folder of the game. Work through the steps in order.

## 1. Get the tool

```sh
curl -fsSL {{site}}/games.mjs -o games.mjs
node games.mjs setup
```

It puts short docs into `docs/games-site/` and a note into `AGENTS.md` or `CLAUDE.md`. Read a file when a step names it, not all at once. `node games.mjs help` shows every command.

## 2. Look at the game

Start it and play it. Find out: what one does, how many people play and how (alone, on one computer, over the internet), if it has sound, if it can pause, what is worth an achievement, and where it is online already, if anywhere.
It has to run in a browser, be free, and belong to the person or be theirs to publish. If you doubt that, **ask**.

## 3. Sign in

**Ask** for the email address, then for the code from the mail. A new address gets an account.

```sh
node games.mjs login THEIR-EMAIL
node games.mjs code 123456
node games.mjs name THEIR-USERNAME "Their name"
```

The last line only if the account is new: **ask** for the username. They can also type the code into the terminal themselves. Use the code for nothing else, and never write it or the sign-in into a file.

## 4. Write games.json and make the pictures

- `docs/games-site/file.md`: title, texts, players, tags. Write them from what you have seen in the game, and promise nothing it does not have.
- `docs/games-site/pictures.md`: cover, icon and at least three screenshots of the running game.

## 5. Connect the game

- `docs/games-site/sdk.md`: always. Pause with the overlay, mute if there is sound, Quit in the menu when `hub.canQuit`, the name of the player if the game shows one.
- `docs/games-site/achievements.md`: always. Five to fifteen that fit the game.
- `docs/games-site/lobbies.md`: only if people can play it together over the internet, or the person wants that. Do not turn a game for one into a multiplayer game without being asked.

Friends, invitations, the overlay (Shift and Tab), full screen, reviews and playtime come from the site. Build none of them.
Change as little as possible of the game itself, and test it afterwards: it must also run without the site.

## 6. Check

```sh
node games.mjs check
```

Repair every FIX. Do every TODO, unless it does not fit this game: then tell the person why.

## 7. Put it online

If it is online already, upload the new version there the way the person does it. If not, suggest GitHub Pages: `docs/games-site/hosting.md`. **Ask** before anything becomes public.

## 8. Publish

```sh
node games.mjs check ADDRESS
node games.mjs add ADDRESS       # on the site, but hidden
```

ADDRESS is the repository on GitHub, or the page of the game. If the answer names another short name than the one in your code, change the code and upload it.

Now only the person can see it: give them the Play link and ask them to sign in there and try Shift and Tab, the mute button and one achievement. Show them the title, the texts and the pictures, and **ask** if it may be sent. Then:

```sh
node games.mjs publish ADDRESS
```

## 9. Tell the person

The page of the game, what you added, what you left out and why, and that a person looks at every new game before others can see it. `node games.mjs status` shows when it is online. Later changes to games.json arrive by themselves within about 15 minutes.
