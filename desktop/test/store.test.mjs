// Downloads, updates and answers from the disk, against a small server that only exists here.   npm test
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../store.js';

const sha = t => createHash('sha256').update(t).digest('hex'), dir = mkdtempSync(path.join(os.tmpdir(), 'desktop-test-')), files = {}, asked = []; let down = false;
const server = createServer((q, r) => { asked.push(q.method + ' ' + q.url); if (down) return q.socket.destroy(); const f = files[q.url.split('?')[0]]; if (!f) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': 'text/plain', 'last-modified': new Date(f.at).toUTCString(), 'content-length': Buffer.byteLength(f.text), ...f.more }); r.end(q.method === 'HEAD' ? '' : f.text); });
await new Promise(ok => server.listen(0, '127.0.0.1', ok)); const home = 'http://127.0.0.1:' + server.address().port; after(() => { server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); });
let clock = Date.parse('2026-12-01'); const put = (at, text, more) => { files[at] = { text, at: clock += 60000, more }; };
const make = () => new Store({ dir, fetch, info: async slug => ({ slug, title: slug, url: home + '/' + slug + '/', icon: null }) }), S = make(), gets = () => asked.splice(0).filter(x => x.startsWith('GET') && !x.endsWith('files.json'));
const read = async (s, at, o) => { const r = s.answer(new Request(home + at, o)); return r && { status: r.status, text: await r.text(), headers: r.headers }; };

test('a game without a list: the page and what stands in it', async () => {
  put('/one/', '<script src="a.js?v=1"></script><img src="/two/x.png"><a href="b.html">'); put('/one/a.js', 'first'); assert.equal(await S.update('one'), true); assert.deepEqual(gets(), ['GET /one/', 'GET /one/a.js']);
  assert.equal((await read(S, '/one/a.js?v=7')).text, 'first'); assert.match((await read(S, '/one/?v=abc')).text, /script/); assert.equal(await read(S, '/one/b.html'), null); assert.equal(await read(S, '/one/', { method: 'POST' }), null);
});
test('nothing new loads nothing, a change loads only the change', async () => {
  assert.equal(await S.update('one'), false); assert.deepEqual(gets(), []); put('/one/a.js', 'second'); assert.equal(await S.update('one'), true); assert.deepEqual(gets(), ['GET /one/a.js']); assert.equal((await read(S, '/one/a.js')).text, 'second'); assert.equal(readdirSync(path.join(dir, 'one/files')).length, 2, 'the old file is gone');
});
test('a running game keeps its version until it is closed', async () => {
  S.start('one'); put('/one/a.js', 'third'); assert.equal(await S.update('one'), true); assert.equal((await read(S, '/one/a.js')).text, 'second'); assert.equal(S.list()[0].waiting, true); assert.equal(await S.update('one'), false, 'not twice'); S.stop('one'); assert.equal((await read(S, '/one/a.js')).text, 'third');
});
test('without internet the old version stays whole, also after a restart', async () => {
  put('/one/', 'new page'); down = true; await assert.rejects(S.update('one')); down = false; assert.match((await read(make(), '/one/')).text, /script/); delete files['/one/a.js']; await S.update('one'); assert.equal((await read(S, '/one/')).text, 'new page'); assert.equal(await read(S, '/one/a.js'), null, 'gone in the new version'); gets();
});
test('what was loaded while playing is kept, answers of a server are not', async () => {
  const take = async (at, more = {}) => { put(at, at, more); await S.caught(new Request(home + at), await fetch(home + at)); return !!await read(S, at); };
  assert.equal(await take('/one/level.json'), true); assert.equal(await take('/one/api'), false); assert.equal(await take('/one/private.json', { 'cache-control': 'no-store' }), false); assert.equal(await take('/other/x.png'), false); assert.equal(await S.update('one'), false); assert.ok(await read(S, '/one/level.json'));
});
test('with files.json everything is there, and only changed files are loaded', async () => {
  const list = o => put('/two/files.json', JSON.stringify({ files: Object.fromEntries(Object.entries(o).map(([k, t]) => [k, { hash: sha(t), size: t.length }])) })); asked.length = 0;
  put('/two/', 'page'); put('/two/index.html', 'page'); put('/two/a b.bin', 'data'); files['/two/a%20b.bin'] = files['/two/a b.bin']; put('/two/c.txt', 'text'); list({ 'index.html': 'page', 'a b.bin': 'data', 'c.txt': 'text\r\n', '../one/x': 'no' }); await S.update('two'); assert.equal(gets().length, 3); assert.equal((await read(S, '/two/')).text, 'page'); assert.equal((await read(S, '/two/a%20b.bin')).text, 'data');
  assert.equal(await S.update('two'), false); assert.deepEqual(gets(), []); list({ 'index.html': 'page', 'a b.bin': 'DATA', 'c.txt': 'text\r\n' }); await assert.rejects(S.update('two'), /just being changed/); gets(); put('/two/a%20b.bin', 'DATA'); assert.equal(await S.update('two'), true); assert.deepEqual(gets(), ['GET /two/a%20b.bin']);
});
test('parts of a file, for sound and video', async () => {
  const part = r => read(S, '/two/a%20b.bin', { headers: { range: r } }); let r = await part('bytes=1-2'); assert.equal(r.status, 206); assert.equal(r.text, 'AT'); assert.equal(r.headers.get('content-range'), 'bytes 1-2/4'); assert.equal((await part('bytes=-1')).text, 'A'); assert.equal((await part('bytes=9-')).status, 416); assert.equal((await read(S, '/two/', { method: 'HEAD' })).headers.get('content-length'), '4');
});
test('removed is removed, and names cannot leave the folder', async () => { await S.remove('two'); assert.equal(await read(S, '/two/'), null); assert.deepEqual(S.list().map(g => g.slug), ['one']); await assert.rejects(S.update('../x')); });
