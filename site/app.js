import { desk, oops, start } from './core.js';
import * as P from './pages.js';
import { inside } from './overlay.js';
import { play } from './play.js';
import { deskBar } from './desk.js';
import { back } from './easyqa.js';

if (desk) { document.documentElement.classList.add('desk'); deskBar(); }
const at = location.pathname.replace(/index\.html$/, ''), first = at.split('/')[1];
const page = { '': P.home, lobbies: P.lobbies, game: P.game, library: P.library, friends: P.friends, u: P.profile, account: P.account, signin: P.signin, join: P.join, desktop: P.desktop, publish: P.publish, admin: P.admin, play, easyqa: back, overlay: inside, developers: null, support: null, privacy: null }[first];
// the store does not wait for the account, the other pages need to know who is here
const early = ['', 'lobbies'].includes(first), ready = start().catch(oops);
if (page === undefined) P.gone(); else if (page) (early ? Promise.resolve() : ready).then(page).catch(oops);
