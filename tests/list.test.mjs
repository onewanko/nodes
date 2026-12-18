// The trials of chapter 12: the protocol's example, joining and leaving a list, and everything that must be refused.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { deflateSync, crc32 } from 'node:zlib';
import { DAY, newKey, readJwt, sign } from '../shared/text.mjs';
import { COVER, indexLines, pictureSize, readIndex, readPage, readPolicy } from '../shared/listing.mjs';
import { createList } from '../list/node.mjs';
import { request, isPublic } from '../shared/net.mjs';
import { Clock, memory } from './kit.mjs';
import { post, read } from './town.mjs';

const stops = [];
after(async () => { for (const s of stops) await s(); });
let port = 41000 + Math.floor(Math.random() * 1000);

/** A small picture, made here. */
export function png(w, h) {
  const part = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(Buffer.alloc((w * 3 + 1) * h, 90))), part('IEND', Buffer.alloc(0))]);
}
async function world(about = {}) {
  const w = { seen: [], picture: png(64, 40), about: { name: 'Red Hill', devices: ['computer', 'headset'], age: 'everyone', permissions: [], cover: 'cover.png', ...about } }, p = port++;
  const server = createServer((req, res) => { w.seen.push(req.url); if (req.url === '/bridge.json') res.end(JSON.stringify(w.about)); else if (req.url === '/cover.png') res.end(w.picture); else { res.writeHead(404); res.end(); } });
  await new Promise((ok) => server.listen(p, '127.0.0.1', ok));
  stops.push(() => new Promise((done) => { server.close(done); server.closeAllConnections(); }));
  return Object.assign(w, { address: `http://127.0.0.1:${p}`, close: () => { server.close(); server.closeAllConnections(); } });
}
async function makeList(o = {}) {
  const p = port++, clock = new Clock(), me = await newKey(), store = memory(), origin = `http://localhost:${p}`;
  const l = await createList({ port: p, origin, name: 'Test list', runBy: 'the tests', me, store, now: clock.now, local: true, limits: { source: 100 }, ...o });
  stops.push(() => l.close());
  const index = async () => readIndex((await read(origin + '/worlds/v1/index.json')).text, { origin, key: me.key, now: clock.t });
  const entries = async () => { const i = await index(), all = []; for (const x of i.pages) all.push(...(await readPage((await read(`${origin}/worlds/v1/pages/${x}.json`)).text, x, i.issued, true))); return all; };
  return Object.assign(l, { clock, me, index, entries, send: (address) => post(origin + '/worlds/v1/submissions', { address }) });
}

const PAGE = '{"worlds":[{"address":"https://hill.example","name":"Red Hill","description":"A hill with a view.","devices":["computer","phone"],"age":"everyone","permissions":[],"badge":"visited","date":1799990000,"paid":false}]}';
const KEY = 'BE5kSMtBxT-weVBCs5EzFhhKymHOxU5PTUBy9_t6n3GJnR0f8f8aMArx6uZ830mrxkPEKtdoP3BB2z2_qJVwV2Y';
const INDEX = JSON.stringify({ key: KEY, text: '{"origin":"https://list.example","number":4,"issued":1800000000,"expires":1800086400,"pages":["w2ViYQo-Eo2plXA897XuIBgFDFNqtYYPgkHU5VqbP8k"]}', signature: 'CYeEaHdEdfSc6NhH3CQcZ-Zg4keZvpjAxLCfQ56LbzfChD5fYPZIC3xIP_maMUCZgjyYkyTGN8UUQnYy68swQA' });

test('the example of the protocol, and one byte changed', async () => {
  const o = { origin: 'https://list.example', key: KEY, now: 1800000100 }, i = await readIndex(INDEX, o), [e] = await readPage(PAGE, i.pages[0], i.issued);
  assert.deepEqual([i.number, e.name, e.badge], [4, 'Red Hill', 'visited']);
  assert.equal(await readPage(PAGE.replace('Red', 'Rad'), i.pages[0], i.issued), null);
  for (const wrong of [{ origin: 'https://other.example' }, { key: (await newKey()).key }, { now: 1800086400 }, { now: 1799999999 }]) assert.equal(await readIndex(INDEX, { ...o, ...wrong }), null);
});

test('joining, one entry for each address, and leaving', async () => {
  const l = await makeList(), w = await world(), first = await l.send(w.address);
  assert.deepEqual([first.status === 'pending' || first.status === 202, first.address], [true, w.address]);
  await l.idle();
  assert.equal((await l.entries()).length, 0, 'the description has to name the list');
  w.about.lists = [l.origin];
  l.clock.go(61);
  for (let i = 0; i < 3; i++) { await l.send(w.address); await l.idle(); }
  const [e, ...more] = await l.entries();
  assert.equal(more.length, 0);
  assert.deepEqual([e.address, e.badge, e.paid, e.devices], [w.address, 'none', false, ['computer', 'headset']]);
  const cover = await read(`${l.origin}/worlds/v1/covers/${e.cover}`);
  assert.deepEqual(cover.bytes, w.picture);
  assert.ok(!w.seen.includes('/'), 'the checker never opens the game');
  const before = await l.index();
  w.about.lists = [];
  l.clock.go(DAY / 2);
  await l.tick();
  assert.equal((await l.entries()).length, 0, 'it took back its permission');
  assert.ok((await l.index()).number > before.number);
  w.about.lists = [l.origin];
  await l.send(w.address); await l.idle();
  assert.equal((await l.entries()).length, 1);
  w.close();
  l.clock.go(DAY / 2);
  await l.tick();
  assert.equal((await l.entries()).length, 0, 'a world that doesn’t answer is not renewed');
});

test('the operator: a date, a paid place, and taking out with a reason', async () => {
  const l = await makeList(), w = await world();
  w.about.lists = [l.origin];
  await l.send(w.address); await l.idle();
  await l.claim(w.address, { badge: 'visited', date: l.clock.t, paid: true });
  assert.deepEqual(await l.entries().then(([e]) => [e.badge, e.paid]), ['visited', true]);
  await assert.rejects(l.claim(w.address, { badge: 'reviewed' }));
  await l.remove(w.address, 'It shows something else than it says.');
  assert.equal((await l.entries()).length, 0);
  assert.match((await read(l.origin + '/removed')).text, /something else/);
  l.clock.go(120);
  assert.equal((await l.send(w.address)).status, 'declined');
  await l.idle();
  assert.equal((await l.entries()).length, 0, 'sending it again changes nothing');
});

test('LST-3 and LST-16: wrong messages, too much and too often', async () => {
  const l = await makeList({ limits: { source: 3 } }), send = (body, headers = {}) => request(l.origin + '/worlds/v1/submissions', { method: 'POST', body, headers, local: true });
  assert.equal((await send('{}')).status, 400);
  assert.equal((await send('{"address":"http://127.0.0.1:1/"}')).status, 400);
  assert.equal((await send('{"address":"a","address":"b"}')).status, 400);
  assert.equal((await send(JSON.stringify({ address: 'x'.repeat(1100) }))).status, 413);
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await send(JSON.stringify({ address: `http://127.0.0.1:${50 + i}` }))).status);
  assert.deepEqual(codes, [202, 202, 202, 429]);
  const strict = await makeList({ local: false });
  assert.equal((await strict.send('http://127.0.0.1:1')).error, 'address', 'a public list never takes local addresses');
});

test('LST-6: a policy with a link to somewhere else, or with one missing', async () => {
  const o = 'https://list.example', p = { policy: o + '/rules', report: o + '/report', appeal: o + '/appeal' };
  assert.deepEqual(readPolicy(JSON.stringify(p), o), p);
  for (const wrong of [{ report: 'https://evil.example/report' }, { appeal: undefined }, { report: p.policy }, { policy: o + '/' }, { policy: o + '/rules?x=1' }, { policy: 'javascript:alert(1)' }]) assert.equal(readPolicy(JSON.stringify({ ...p, ...wrong }), o), null);
  const l = await makeList();
  for (const path of ['/rules', '/report', '/appeal']) assert.equal((await read(l.origin + path)).status, 200);
});

test('LST-5 and LST-8: private addresses and pictures that are too big', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', 'fc00::1', '::ffff:10.0.0.1', '0.0.0.0', '100.64.0.1', '2001:db8::1']) assert.equal(isPublic(ip), false, ip);
  for (const ip of ['1.1.1.1', '8.8.8.8', '2606:4700::1111']) assert.equal(isPublic(ip), true, ip);
  await assert.rejects(request('https://127.0.0.1/'));
  await assert.rejects(request('https://localhost/'));
  await assert.rejects(request('http://127.0.0.1:1/'));
  assert.deepEqual(pictureSize(png(512, 512)), { type: 'image/png', w: 512, h: 512 });
  assert.equal(pictureSize(png(513, 10)), null);
  assert.equal(pictureSize(Buffer.alloc(COVER + 1)), null);
  assert.equal(pictureSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  // A redirect is refused.
  const p = port++, s = createServer((q, r) => { r.writeHead(302, { location: 'http://127.0.0.1:1/' }); r.end(); });
  await new Promise((ok) => s.listen(p, '127.0.0.1', ok));
  await assert.rejects(read(`http://127.0.0.1:${p}/`));
  s.close();
});

test('LST-9: a number signed by the list for another list doesn’t count', async () => {
  const me = await newKey(), text = JSON.stringify({ origin: 'https://b.example', number: 1, issued: 10, expires: 20, pages: [] });
  const raw = JSON.stringify({ key: me.key, text, signature: await sign(me.secret, await indexLines(text, me.key)) });
  assert.ok(await readIndex(raw, { origin: 'https://b.example', key: me.key, now: 15 }));
  assert.equal(await readIndex(raw, { origin: 'https://a.example', key: me.key, now: 15 }), null);
  assert.equal(readJwt('a.b'), null);
});
