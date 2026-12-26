# Achievements

They stand in games.json, and the game says when one is done.

```json
"achievements": [
  { "key": "first-win", "name": "First win", "about": "Win a game." },
  { "key": "secret-door", "name": "Behind the door", "about": "Find it.", "secret": true }
]
```

```js
hub?.unlock('first-win');   // as often as you like, it counts once and asks the server once. Never throws, does nothing for guests
```

- `key`: small letters, digits and -, up to 40. Never change it later: a key that disappears from the file is deleted, together with what players have unlocked. Name and text can change.
- `name` up to 60 letters, `about` up to 160: say exactly what to do.
- `secret`: the name stays hidden until somebody has it.

Five to fifteen are good: one that everybody gets in the first minutes, some for finishing parts, some for playing well, one or two funny or hidden ones. Take only what the game can really notice, and call `unlock` where it happens. Not for paying, sharing or playing every day.

Test each one once: do it in the game, or set the state just before it, and see that the line runs.
