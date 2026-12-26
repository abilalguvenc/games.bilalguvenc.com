# Pictures

| | Size | |
|---|---|---|
| cover | 16:9, 1280 x 720 or 1920 x 1080 | Seen small in the store. One strong picture of the game with its title large |
| icon | square, 512 x 512 | One simple sign, readable at 32 pixels, no text |
| screenshots | 1280 x 720 or larger, at least three | The running game, each showing something else |

JPG or WebP for scenes, PNG for flat art. Under 500 KB each. Put them into `docs/`, or beside the game if it is not on GitHub.

## Screenshots

They are always real. Never paint them, and never change what is to be seen. Start the game, play to a good moment, hide debug text, take the picture. A game without its own server needs one, like `npx --yes serve -l 3000`. With Playwright:

```js
// npm i --no-save playwright, and delete node_modules if there was none before. It uses the Chrome that is installed. Without one: npx playwright install chromium, and no channel
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' }), p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto('http://localhost:3000'); await p.keyboard.press('Enter'); await p.waitForTimeout(3000);
await p.screenshot({ path: 'docs/one.jpg', type: 'jpeg', quality: 85 }); await b.close();
```

If the game has a fixed size, make the window as large as the game, not larger, and use `deviceScaleFactor` for sharper pictures.

If the good moments are hard to reach, set the state of the game in the page (level, seed, score), as a player could reach it.

## Cover and icon

1. If the game has its own art, use that.
2. If you can make pictures, make one in the style of the game. It must not promise what the game does not look like.
3. Otherwise build it as a page of HTML at 1280 x 720 from a real screenshot, the colours and the font of the game, with the title large, and take a picture of that page. The icon the same way, 512 x 512, from the main figure or shape of the game.

Then look at every picture yourself: is the title readable at 320 pixels wide, is nothing cut off, is it the right size? Use no logos, characters or photos of others.
