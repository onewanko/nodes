// The owner's page: it counts right, forgets nothing important, and gives nothing to other websites.
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { createNetworkPage } from '../network/node.mjs';
import { createOverview } from '../overview/node.mjs';
import { Clock, memory } from './kit.mjs';

const GAME = 'http://127.0.0.1:9001', PORT = 28000 + Math.floor(Math.random() * 500);
const parts = [{ id: 'accounts', name: 'Account service', what: '' }, { id: 'list', name: 'World list', what: '' }];
async function page(t, { store = memory(), clock = new Clock(), world = { name: 'Yard', players: { now: 2, max: 8 } } } = {}) {
  const now = { world }, read = async (url) => { if (!now.world) throw new Error('closed'); return url.endsWith('/bridge.json') ? { status: 200, text: JSON.stringify(now.world) } : { status: 404, text: '' }; };
  const o = await createOverview({ port: PORT, parts, store, read, now: clock.now });
  t.after(() => o.close());
  return { o, now, clock, store };
}
const ask = (path, headers = {}, value) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: PORT, path, method: value ? 'POST' : 'GET', headers: { host: 'localhost:' + PORT, ...headers } }, (res) => { let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => ok({ status: res.statusCode, text: s })); }); r.on('error', no); r.end(value && JSON.stringify(value)); });

test('players over time, and a game that closes', async (t) => {
  const { o, now, clock } = await page(t), start = clock.now();
  o.always([{ address: GAME, name: 'Yard' }]);
  await o.round();
  clock.go(600); now.world.players.now = 5; await o.round();
  clock.go(600); now.world = null; await o.round();
  assert.equal(o.state(1).games[0].open, true, 'one answer that went missing is no news');
  clock.go(10); await o.round();
  const [g] = o.state(1).games;
  assert.equal(g.open, false);
  assert.deepEqual(g.points, [[start, 2], [start + 600, 5], [start + 1210, null]]);
  assert.match(o.state(1).happened[0].text, /Yard doesn’t answer any more/);
  clock.go(3600);
  assert.deepEqual(o.state(1).games[0].points, [[clock.now() - 3600, null]]);
});

test('after the computer was off, the time in between is not known', async (t) => {
  const clock = new Clock(), store = memory();
  const a = await createOverview({ port: PORT + 1, parts, store, read: async () => ({ status: 200, text: '{"name":"Yard","players":{"now":3,"max":8}}' }), now: clock.now });
  a.always([{ address: GAME, name: 'Yard' }]);
  await a.round();
  await a.close();
  const off = clock.now();
  clock.go(7200);
  const { o } = await page(t, { store, clock });
  await o.round();
  assert.deepEqual(o.state(24).games[0].points, [[off, 3], [off + 60, null], [clock.now(), 2]]);
});

test('new accounts, a part that stops, and letters that were read', async (t) => {
  const { o, clock } = await page(t), past = () => o.state(1).happened.map((h) => h.text);
  o.tell('accounts', { state: 'running', numbers: { accounts: 4, recoveries: 0, letters: [] } });
  assert.deepEqual(past(), [], 'what was there already is not new');
  o.tell('accounts', { numbers: { accounts: 5, recoveries: 1, letters: [{ time: clock.now(), text: 'A hole' }] } });
  o.tell('accounts', { state: 'stopped' });
  o.tell('accounts', { state: 'running' });
  assert.deepEqual(past(), ['Account service runs again', 'Account service stopped', 'Somebody started to get an account back', 'A new account was made']);
  const [letter] = o.state(1).letters;
  assert.equal(letter.text, 'A hole');
  assert.equal((await ask('/read', { origin: 'http://localhost:' + PORT }, { id: letter.id })).status, 200);
  assert.deepEqual(o.state(1).letters, []);
});

test('other websites and other names for this computer get nothing', async (t) => {
  const { o } = await page(t), mine = { origin: 'http://localhost:' + PORT };
  assert.equal((await ask('/state')).status, 200);
  assert.equal((await ask('/state', { host: 'evil.example' })).status, 404);
  assert.equal((await ask('/state', { 'sec-fetch-site': 'cross-site' })).status, 404);
  assert.equal((await ask('/watch', { origin: GAME }, { address: GAME })).status, 404);
  assert.equal((await ask('/watch', mine, { address: 'ftp://127.0.0.1' })).status, 400);
  assert.equal((await ask('/watch', mine, { address: GAME })).status, 200);
  assert.equal((await ask('/watch', mine, { address: GAME })).status, 409);
  assert.equal(o.state(1).games.length, 1);
  assert.equal((await ask('/forget', mine, { address: GAME })).status, 200);
  assert.equal(o.state(1).games.length, 0);
});

test('the public page knows only listed worlds and numbers', async (t) => {
  const { o, clock } = await page(t), seen = () => o.open();
  o.tell('list', { state: 'running', numbers: { listed: 1, worlds: [GAME], letters: [{ kind: 'report', address: GAME, time: clock.now(), text: 'Secret words' }] } });
  o.tell('accounts', { state: 'running', numbers: { accounts: 7, letters: [{ time: clock.now(), text: 'More secret words' }] } });
  await o.round();
  assert.deepEqual(seen().worlds.map((w) => [w.address, w.name, w.players]), [[GAME, 'Yard', 2]]);
  assert.ok(!/secret|accounts":7/i.test(JSON.stringify(seen())));
  clock.go(50); await o.round();
  o.tell('list', { state: 'stopped' });
  clock.go(50); await o.round();
  const list = seen().parts.find((p) => p.name === 'World list');
  assert.equal(list.works, false);
  assert.equal(list.days.at(-1).up, 0.5);
  clock.go(400); await o.round();
  assert.equal(seen().parts.find((p) => p.name === 'Accounts').days.at(-1).up, 0.2, 'time in which nobody looked did not work');
  o.tell('list', { numbers: { listed: 0, worlds: [] } });
  assert.deepEqual(seen().worlds, []);
  assert.equal(o.state(1).games.length, 0);
});

test('the public page answers everyone, under its own name only', async (t) => {
  const port = PORT + 2, clock = new Clock(), n = await createNetworkPage({ port, app: 'http://localhost:1/', now: clock.now });
  t.after(() => n.close());
  const get = (host) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port, path: '/status.json', headers: { host } }, (r) => { let s = ''; r.on('data', (d) => { s += d; }); r.on('end', () => ok({ status: r.statusCode, value: JSON.parse(s) })); }).on('error', no));
  assert.equal((await get('localhost:' + port)).value.fresh, false);
  n.tell({ time: clock.now(), worlds: [], parts: [] });
  assert.equal((await get('localhost:' + port)).value.fresh, true);
  clock.go(300);
  assert.equal((await get('localhost:' + port)).value.fresh, false, 'old numbers are not shown as new');
  assert.equal((await get('evil.example')).status, 404);
});
