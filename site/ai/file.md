# games.json

It lies in the main folder of the repository, or beside the page of the game if the game is not on GitHub. Everything the site shows comes from it.

```json
{
  "owner": "username-on-the-site",
  "title": "My game",
  "tagline": "One line that sums it up.",
  "description": [
    "What the game is about, in a few sentences.",
    "",
    "## How to play",
    "- A list"
  ],
  "url": "https://my-game.example/",
  "cover": "docs/cover.jpg",
  "icon": "docs/icon.png",
  "screenshots": ["docs/one.jpg", "docs/two.jpg", "docs/three.jpg"],
  "players": { "min": 1, "max": 4 },
  "tags": ["puzzle", "co-op"],
  "needs": "Works on phones too.",
  "achievements": [{ "key": "first-win", "name": "First win", "about": "Win a game." }]
}
```

| Field | |
|---|---|
| owner | Needed. The username on the site, see `node games.mjs whoami` |
| title | Needed. Up to 60 letters |
| tagline | Needed. One line, up to 160 letters |
| description | Needed, 40 to 8000 letters. A text or a list of lines. An empty line starts a paragraph, ## a heading, - a list. No other Markdown |
| cover | Needed. 16:9, see pictures.md |
| players | Needed. The fewest and the most, up to 64 |
| url | The page that starts the game. Without it: the GitHub Pages address of the repository, or the place of games.json |
| icon | A square picture |
| screenshots | Up to ten |
| tags | Up to eight words of up to 20 letters |
| needs | What people need, up to 120 letters: keyboard, phone, a large download |
| trailer | A video on YouTube |
| microphone | true only if the game uses it |
| developer | Who made it, if not the name of the account |
| donate | Their own donation page, with https:// |
| achievements | See achievements.md. An empty list deletes them |

Paths of pictures start at games.json, are written exactly like the files, and have only letters, digits and . _ - /

Good texts: say in the first sentence what one does. Name the controls. Write plainly, without superlatives, and nothing that is not in the game.
