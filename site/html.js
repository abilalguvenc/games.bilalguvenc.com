// Small helpers that work in the browser and in the build. Everything that goes through html`` is escaped, unless it is html itself.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const SIGNS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const out = v => v === null || v === undefined || v === false || v === true ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(out).join('') : String(v).replace(/[&<>"']/g, c => SIGNS[c]);
export const html = (t, ...v) => new Safe(t.reduce((a, s, i) => a + s + (i < v.length ? out(v[i]) : ''), ''));
export const raw = s => new Safe(s);

const ICONS = {
  play: '<path d="M6 3.5v17l14-8.5z"/>', up: '<path d="M2 10h4v11H2zM8 10l4.5-8c1.8 0 2.7 1.2 2.4 3L14.2 9H21c1 0 1.6.9 1.4 1.9l-1.7 8.5c-.2 1-.9 1.6-1.9 1.6H8z"/>',
  heart: '<path d="M12 21 3.5 12.5a5.5 5.5 0 0 1 7.8-7.8l.7.7.7-.7a5.5 5.5 0 0 1 7.8 7.8z"/>', close: '<path d="m5 6.4 1.4-1.4L12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6z"/>',
  medal: '<path d="M7 2h4l1 3 1-3h4l-2.5 7.2a7 7 0 1 1-5 0zM12 11.5l-1.3 2.7-3 .4 2.2 2-.6 3 2.7-1.5 2.7 1.5-.6-3 2.2-2-3-.4z" fill-rule="evenodd"/>', lock: '<path d="M7 10V7a5 5 0 0 1 10 0v3h2v11H5V10zm2 0h6V7a3 3 0 0 0-6 0z" fill-rule="evenodd"/>',
  full: '<path d="M3 3h7v2H5v5H3zM14 3h7v7h-2V5h-5zM3 14h2v5h5v2H3zM19 14h2v7h-7v-2h5z"/>', people: '<path d="M8.5 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM1 20.5c0-4.5 3-7 7.5-7s7.5 2.5 7.5 7zM16.5 11.5a3.5 3.5 0 0 0 0-7c-.4 0-.8.1-1.2.2a6 6 0 0 1 0 6.6c.4.1.8.2 1.2.2zM18 20.5h5c0-4-2.5-6.3-6-6.5 1.3 1.6 1.2 4 1 6.5z"/>',
  sound: '<path d="M2 9h4.5L12 4v16l-5.5-5H2zM15 8.2a5 5 0 0 1 0 7.6l-1.2-1.5a3 3 0 0 0 0-4.6zM17.8 4.9a9.2 9.2 0 0 1 0 14.2l-1.2-1.5a7.2 7.2 0 0 0 0-11.2z"/>', silent: '<path d="M2 9h4.5L12 4v16l-5.5-5H2zM15.2 8 18 10.8 20.8 8 22.2 9.4 19.4 12.2 22.2 15 20.8 16.4 18 13.6 15.2 16.4 13.8 15 16.6 12.2 13.8 9.4z"/>',
  back: '<path d="M14.5 4 16 5.5 9.5 12l6.5 6.5-1.5 1.5-8-8z"/>',
};
export const icon = (n, cls = '') => raw('<svg class="icon ' + cls + '" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[n] + '</svg>');

// ---------- words and numbers
export const count = (n, one, many = one + 's') => n.toLocaleString('en') + ' ' + (n === 1 ? one : many);
export const hours = s => s < 60 ? 'less than a minute' : s < 5400 ? count(Math.floor(s / 60), 'minute') : (s / 3600).toLocaleString('en', { maximumFractionDigits: 1 }) + ' hours';
export const day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const REL = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export const ago = t => { const s = (new Date(t) - Date.now()) / 1000, a = Math.abs(s); return a < 60 ? 'just now' : a < 3600 ? REL.format(Math.round(s / 60), 'minute') : a < 86400 ? REL.format(Math.round(s / 3600), 'hour') : a < 2592000 ? REL.format(Math.round(s / 86400), 'day') : day(t); };
export const rating = (up, down) => {
  const n = up + down, r = n ? up / n : 0; if (!n) return { n, tone: 'none', text: 'No reviews yet' };
  if (n < 10) return { n, tone: r >= .7 ? 'good' : r >= .4 ? 'mixed' : 'bad', text: r >= .7 ? 'Positive' : r >= .4 ? 'Mixed' : 'Negative' };
  return { n, tone: r >= .7 ? 'good' : r >= .4 ? 'mixed' : 'bad', text: r >= .95 && n >= 50 ? 'Overwhelmingly positive' : r >= .8 ? 'Very positive' : r >= .7 ? 'Mostly positive' : r >= .4 ? 'Mixed' : r >= .2 ? 'Mostly negative' : 'Very negative' };
};
export const seatsText = g => g.max_players > 1 ? g.min_players === g.max_players ? g.max_players + ' players' : g.min_players + ' to ' + g.max_players + ' players' : 'One player';
