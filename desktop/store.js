// The games on this computer. Keeps the files of every downloaded game, looks for changes, and answers when a game asks for one of its files.
// Knows nothing of Electron, so the test can run it in plain Node.
import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
// What a game loads while it is played is kept too, but only plain files: an answer of its server must never be kept
const PLAIN = /\.(html?|m?js|css|json|wasm|png|jpe?g|gif|webp|avif|svg|ico|ktx2?|basis|dds|hdr|exr|glb|gltf|bin|obj|fbx|mp3|ogg|opus|wav|m4a|flac|mp4|webm|woff2?|ttf|otf|txt|xml|csv|data|pck|unityweb|br|gz|atlas|fnt|glsl|wgsl|vert|frag)$/i;
const KEEP = ['content-type', 'last-modified', 'etag', 'access-control-allow-origin', 'content-security-policy', 'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy'];

// The address of a file inside its game. "v" is only there against old copies in browsers
export const keyOf = url => { const u = new URL(url); u.searchParams.delete('v'); u.searchParams.delete('lobby'); return u.pathname + u.search; };
const tagOf = h => (h.etag || '').replace(/^W\//, '').replace(/-(gzip|br)"$/, '"');

export class Store extends EventEmitter {
  // fetch = goes straight to the internet, info = asks the site for { slug, title, url, icon } of a game
  constructor({ dir, fetch, info }) { super(); this.dir = dir; this.fetch = fetch; this.info = info; this.games = new Map(); this.busy = new Map(); this.progress = new Map(); this.running = new Set(); this.load(); }
  at(slug, ...more) { return path.join(this.dir, slug, ...more); }
  load() {
    mkdirSync(this.dir, { recursive: true });
    for (const d of readdirSync(this.dir)) if (SLUG.test(d)) try { const g = JSON.parse(readFileSync(this.at(d, 'game.json'), 'utf8')); if (g.next) this.swap(g); this.games.set(d, g); if (!Object.values(g.files).every(f => existsSync(this.at(d, 'files', f.hash)))) this.games.delete(d); } catch { /* a download that never got ready */ }
  }
  save(g) { const f = this.at(g.slug, 'game.json'); writeFileSync(f + '.new', JSON.stringify(g)); renameSync(f + '.new', f); }
  // the new version takes over, and the files only the old one had go
  swap(g) { if (g.next) { Object.assign(g, g.next); delete g.next; } this.save(g); const used = new Set(Object.values(g.files).map(f => f.hash)); for (const f of readdirSync(this.at(g.slug, 'files'))) if (!used.has(f) && !f.endsWith('.part')) try { rmSync(this.at(g.slug, 'files', f)); } catch { /* still open, next time */ } }

  has(slug) { return this.games.has(slug); }
  list() {
    const all = new Set([...this.games.keys(), ...this.progress.keys()]);
    return [...all].map(slug => { const g = this.games.get(slug), p = this.progress.get(slug); return { slug, title: g?.title || p?.title || slug, installed: !!g, running: this.running.has(slug), waiting: !!g?.next, size: g ? Object.values(g.files).reduce((n, f) => n + f.size, 0) : 0, changed: g?.changed || null, progress: p ? p.part : null }; });
  }
  tell() { this.emit('change', this.list()); }

  // Downloads a game, or brings it up to date. Gives true if something was new
  update(slug) { if (!SLUG.test(slug)) return Promise.reject(new Error('There is no game with this name.')); let p = this.busy.get(slug); if (!p) { p = this.#update(slug).finally(() => { this.busy.delete(slug); this.progress.delete(slug); this.tell(); }); this.busy.set(slug, p); } return p; }
  async #update(slug) {
    const old = this.games.get(slug), g = await this.info(slug), page = new URL(g.url), base = new URL('.', page).href, have = old && new URL('.', old.url).href === base ? old.next?.files || old.files : {}, next = {};
    mkdirSync(this.at(slug, 'files'), { recursive: true }); for (const f of readdirSync(this.at(slug, 'files'))) if (f.endsWith('.part')) rmSync(this.at(slug, 'files', f), { force: true });
    let got = 0, fresh = 0, total = 0;
    const step = (n, all) => { got += n; const part = all ? Math.min(.99, got / all) : 0, p = this.progress.get(slug); if (!p || Math.floor(p.part * 100) !== Math.floor(part * 100)) { this.progress.set(slug, { title: g.title, part }); this.tell(); } };
    const load = async (url, hash = null) => {
      const r = await this.fetch(url, { cache: 'no-store', credentials: 'omit' }); if (!r.ok) { await r.body?.cancel(); throw Object.assign(new Error(g.title + ': ' + new URL(url).pathname + ' answered ' + r.status + '.'), { status: r.status }); }
      const own = !total; if (own) total = got + Number(r.headers.get('content-length') || 0); step(0, total); const f = await this.keep(slug, r, n => step(n, total)); if (own) total = 0;
      // the old file under the new list: the host has not sent out everything yet. Another one: git changed the ends of the lines, that is fine
      if (hash && f.hash !== hash) { if (have[keyOf(url)]?.hash === f.hash) throw new Error(g.title + ' is just being changed.'); if (f.size > 5e6) throw new Error(g.title + ': ' + new URL(url).pathname + ' did not arrive whole.'); f.listed = hash; } if (have[keyOf(url)]?.hash !== f.hash) fresh++; return f;
    };

    // files.json beside the page names every file, so only the changed ones are loaded
    const l = await this.fetch(new URL('files.json', base).href, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10000) }).then(r => r.ok ? r.json() : null).catch(() => null);
    if (l && l.files && typeof l.files === 'object' && !Array.isArray(l.files)) {
      const todo = []; for (const [name, f] of Object.entries(l.files)) { const url = new URL(name.split('/').map(encodeURIComponent).join('/'), base).href; if (!url.startsWith(base) || !/^[0-9a-f]{64}$/.test(f?.hash)) continue; const k = keyOf(url), o = have[k]; if (o && (o.hash === f.hash || o.listed === f.hash)) next[k] = o; else { todo.push([k, url, f.hash]); total += Number(f.size) || 0; } }
      if (todo.length && !total) total = 1;
      const work = async () => { for (let t; (t = todo.shift());) next[t[0]] = await load(t[1], t[2]); }; await Promise.all([work(), work(), work(), work()]); const k = keyOf(page); next[k] ||= next[keyOf(new URL('index.html', base))]; if (!next[k]) next[k] = await load(page.href);
    } else {
      // no list: the page, what stands in it, and whatever was loaded while playing
      const first = keyOf(page), todo = [first, ...Object.keys(have).filter(k => k !== first)];
      for (const k of todo) {
        const url = new URL(k, page).href, o = have[k];
        if (o && await this.same(url, o)) next[k] = o; else try { next[k] = await load(url); } catch (e) { if (k === first || !e.status) throw e; continue; /* the new version no longer has it */ }
        if (k === first && next[k] !== o && next[k].size < 5e6) for (const [, a] of readFileSync(this.at(slug, 'files', next[k].hash), 'utf8').matchAll(/<(?:script|link|img|audio|video|source)\b[^>]*?\s(?:src|href)\s*=\s*["']([^"'#]+)["']/gi)) try { const u = new URL(a.replace(/&amp;/g, '&'), page); if (u.href.startsWith(base) && PLAIN.test(u.pathname) && !todo.includes(keyOf(u))) todo.push(keyOf(u)); } catch { /* not an address */ }
      }
    }
    if (Object.keys(have).some(k => !next[k])) fresh++;
    const now = { title: g.title, url: g.url, icon: g.icon || null, files: next, changed: fresh || !old ? new Date().toISOString() : old.next?.changed || old.changed };
    if (old && this.running.has(slug)) { if (fresh) { old.next = now; this.save(old); } } else { const n = Object.assign(old || { slug }, now); delete n.next; this.games.set(slug, n); this.swap(n); }
    return fresh > 0;
  }
  // Did this file change? Some servers of a host lag behind, so an older date is no change
  async same(url, o) {
    const r = await this.fetch(url, { method: 'HEAD', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10000) }); if (!r.ok) return false; const h = { etag: r.headers.get('etag') }, t = Date.parse(r.headers.get('last-modified')), was = Date.parse(o.headers['last-modified']);
    if (t && was && t < was) return true; if (h.etag && o.headers.etag) return tagOf(h) === tagOf(o.headers); return !!t && t === was;
  }
  async keep(slug, r, step = () => {}) {
    const part = this.at(slug, 'files', randomUUID() + '.part'), sum = createHash('sha256'), out = createWriteStream(part); let size = 0;
    try { await new Promise((ok, no) => { out.once('error', no); (async () => { if (r.body) for await (const c of r.body) { sum.update(c); size += c.length; step(c.length); if (!out.write(c)) await new Promise(go => out.once('drain', go)); } out.end(ok); })().catch(no); }); } catch (e) { out.destroy(); await new Promise(go => out.closed ? go() : out.once('close', go)); rmSync(part, { force: true }); throw e; }
    const hash = sum.digest('hex'), to = this.at(slug, 'files', hash); if (existsSync(to)) rmSync(part, { force: true }); else renameSync(part, to);
    return { hash, size, headers: Object.fromEntries(KEEP.map(k => [k, r.headers.get(k)]).filter(([, v]) => v)) };
  }

  start(slug) { this.running.add(slug); this.tell(); }
  stop(slug) { this.running.delete(slug); const g = this.games.get(slug); if (g?.next) this.swap(g); this.tell(); }
  async remove(slug) { if (this.running.has(slug)) throw new Error('Close the game first.'); if (this.busy.has(slug)) throw new Error('The game is just being downloaded.'); if (!this.games.delete(slug)) return; rmSync(this.at(slug), { recursive: true, force: true }); this.tell(); }

  // The game an address belongs to. Two games can lie in two folders of the same host
  owner(url) { let best = null, n = 0; for (const g of this.games.values()) { const b = new URL('.', g.url).href; if (url.startsWith(b) && b.length > n) { best = g; n = b.length; } } return best; }
  // An answer from the disk, or null
  answer(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return null; const g = this.owner(request.url), f = g?.files[keyOf(request.url)]; if (!f) return null;
    const headers = { ...f.headers, 'cache-control': 'no-cache', 'accept-ranges': 'bytes', 'content-length': String(f.size) }; if (request.method === 'HEAD') return new Response(null, { headers });
    const at = this.at(g.slug, 'files', f.hash); if (!existsSync(at)) return null; let status = 200, o = {};
    const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || ''); if (m && (m[1] || m[2]) && f.size) { const start = m[1] ? +m[1] : Math.max(0, f.size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], f.size - 1) : f.size - 1; if (start > end) return new Response(null, { status: 416, headers: { 'content-range': 'bytes */' + f.size } }); status = 206; o = { start, end }; headers['content-range'] = 'bytes ' + start + '-' + end + '/' + f.size; headers['content-length'] = String(end - start + 1); }
    return new Response(f.size ? Readable.toWeb(createReadStream(at, o)) : null, { status, headers });
  }
  // A file the game loaded from the internet. Kept, so it is there the next time
  async caught(request, r) {
    const g = this.owner(request.url), k = keyOf(request.url); if (!g || request.method !== 'GET' || r.status !== 200 || k.includes('?') || !PLAIN.test(k) || request.headers.has('range') || request.headers.has('authorization') || /no-store|private/.test(r.headers.get('cache-control') || '')) return; if (this.busy.has(g.slug) || g.next) return;
    const f = await this.keep(g.slug, r); if (this.games.get(g.slug) !== g || this.busy.has(g.slug) || g.next) return; g.files[k] = f; this.save(g);
  }
}
