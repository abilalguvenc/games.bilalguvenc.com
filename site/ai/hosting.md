# Where the game lives

The site shows the game in a frame, from wherever it is.

## It is online already

It stays there: Netlify, Vercel, Cloudflare, their own server. Upload the new version the way the person does it, with `games.json` and the pictures beside the page of the game, so that `https://the-game/games.json` opens. If a build makes the page, put them into the folder that is copied as it is (`public/` in Vite and Next).

It needs https, and the page must allow to be shown in a frame: no `X-Frame-Options`, and `frame-ancestors` only with {{site}} in it. `node games.mjs check ADDRESS` tests that.
If the host does not let you add files, put `games.json` and the pictures into a public GitHub repository, with `url` for the page of the game.

## It is nowhere yet: GitHub Pages

Free, and the tool does it. **Ask the person first**: the files become public for everybody.

```sh
node games.mjs github my-game                               # the project is the game: index.html in the main folder
node games.mjs github my-game --folder dist                 # the project is public, dist/ is what people play
node games.mjs github my-game --folder dist --only-build    # only the finished game becomes public, the source stays private
```

The first run says what will be public. If the person agrees, run it again with `--public`.
It needs `gh`, the tool of GitHub. If that is missing, **ask**, then add `--install`.
If nobody is signed in to GitHub, it prints an address and a code: show both to the person and wait, this can take minutes. Without a GitHub account they make one first at https://github.com/signup, that has to be a person.

On GitHub Pages the game lies in a folder (`name.github.io/my-game/`). Paths that start with / break there: use `./`, in Vite `base: './'`.

After a change: commit and push. With `--folder` run the same command again.

## The Windows app

The site has an app that downloads games and keeps them up to date. A game in one file needs nothing. If it has more files, `node games.mjs files dist` writes the list `files.json` beside its page: run it after every build. `github --folder` does it by itself.
In the app the game has a window of its own, so its menu needs a Quit: `hub.quit()` closes the window, see sdk.md. On the web there is none.
