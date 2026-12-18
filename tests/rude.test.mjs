// Strange requests and connections that break off never stop a node. And the app's own web server never hears where a player goes.
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { createApp } from '../app/start.mjs';
import { createList } from '../list/node.mjs';
import { createNetworkPage } from '../network/node.mjs';
import { createOverview } from '../overview/node.mjs';
import { request } from '../shared/net.mjs';
import { serve } from '../shared/serve.mjs';
import { newKey } from '../shared/text.mjs';
import { Services } from '../world/accounts.mjs';
import { createWorld } from '../world/node.mjs';
import { memory } from './kit.mjs';
import { Town } from './town.mjs';

const port = 29000 + Math.floor(Math.random() * 3000);
/** Sends exactly these letters. Gives the first line of the answer, or nothing when the connection closes. */
const raw = (to, text, reset, patience = 3000) => new Promise((done) => {
  const s = connect(to, '127.0.0.1', () => { s.write(text); if (reset) setTimeout(() => { s.resetAndDestroy(); done(''); }, reset); });
  s.setTimeout(patience, () => s.destroy());
  s.once('data', (d) => { done(String(d).split('\r\n')[0]); s.destroy(); });
  s.on('error', () => done('')); s.on('close', () => done(''));
});
const line = (method, path, more = '') => `${method} ${path} HTTP/1.1\r\nHost: localhost\r\n${more}\r\n`;

test('1 the box around a world is the same for every world, and its first rule keeps strangers out', async () => {
  const app = await createApp({ port });
  try {
    const answers = await Promise.all(['', '?world=https%3A%2F%2Fone.example'].map((q) => fetch(`http://127.0.0.1:${port}/frame${q}`))), [a, b] = await Promise.all(answers.map((r) => r.text()));
    assert.equal(a, b);
    const policy = answers[0].headers.get('content-security-policy');
    assert.equal(policy, answers[1].headers.get('content-security-policy'));
    assert.match(policy, /default-src 'none'.*frame-src https:; frame-ancestors 'self'$/);
  } finally { await app.close(); }
});

test('2 rude requests get an answer or nothing, and the node goes on', async () => {
  const app = await createApp({ port: port + 1 }), node = await serve(port + 2, async ({ path, method, body }) => (method === 'POST' ? { json: await body(100) } : { text: 'fine ' + path }));
  const broken = [];
  const note = (e) => broken.push(e);
  process.on('unhandledRejection', note); process.on('uncaughtException', note);
  try {
    for (const to of [port + 1, port + 2]) {
      for (const path of ['//', '/%', '/%00', '/\\..\\..', 'http://[', '*', '/' + 'a'.repeat(20000), '/../../package.json']) assert.match((await raw(to, line('GET', path))) || 'HTTP/1.1 4', /^HTTP\/1\.1 (200|4\d\d)/, path.slice(0, 20));
      await raw(to, 'nonsense\r\n\r\n');
      await raw(to, line('POST', '/', 'Content-Length: 50\r\n') + 'half', 30);
      await raw(to, line('POST', '/', 'Content-Length: 4\r\n') + '{"a"');
      await raw(to, line('GET', '/enter', 'Connection: Upgrade\r\nUpgrade: websocket\r\n'), 10);
      await raw(to, 'GET / HTT', 10);
    }
    await wait(100);
    assert.equal((await fetch(`http://127.0.0.1:${port + 1}/`)).status, 200);
    assert.equal(await (await fetch(`http://127.0.0.1:${port + 2}/x`)).text(), 'fine /x');
    assert.deepEqual(broken, []);
  } finally { process.off('unhandledRejection', note); process.off('uncaughtException', note); await app.close(); await node.close(); }
});

/** Every part of the network that listens, each with a question that it always answers. */
async function network() {
  const t = await Town.make(), p = port + 10, now = t.clock.now, read = (url) => request(url, { local: true }), origin = `http://127.0.0.1:${p + 4}`;
  const services = await Services.open({ pins: [t.pin], read, stores: () => memory(), now, local: true });
  await services.tick();
  t.keep(await createList({ port: p, origin: 'http://localhost:' + p, name: 'List', runBy: 'nobody', me: await newKey(), store: memory(), now, local: true }));
  t.keep(await createNetworkPage({ port: p + 1, app: 'http://localhost:1/', now }));
  t.keep(await createOverview({ port: p + 2, parts: [], store: memory(), read, now }));
  t.keep(await createApp({ port: p + 3, local: true }));
  const world = t.keep(await createWorld({ ports: [p + 4], origin, about: { name: 'World' }, folder: fileURLToPath(new URL('../world/plain/', import.meta.url)), services, saves: memory(), now: () => t.clock.t * 1000 }));
  return { t, world, p, origin, doors: { 'source 1': [t.base + 1], 'source 2': [t.base + 2], 'source 3': [t.base + 3], accounts: [t.base + 4, '/', 200], backup: [t.base + 5], 'mail 1': [t.base + 6, '/', 200], 'mail 2': [t.base + 7, '/', 200], list: [p, '/rules', 200], network: [p + 1, '/status.json', 200], overview: [p + 2, '/state', 200], app: [p + 3, '/', 200], world: [p + 4, '/bridge.json', 200] } };
}
/** Runs `work` and gives every mistake that would have stopped a node. */
async function mistakes(work) {
  const broken = [], note = (e) => broken.push(String(e?.stack ?? e).split('\n').slice(0, 3).join(' '));
  process.on('unhandledRejection', note); process.on('uncaughtException', note);
  try { await work(); await wait(150); } finally { process.off('unhandledRejection', note); process.off('uncaughtException', note); }
  return broken;
}
const json = (path, text, more = '') => line('POST', path, `Content-Type: application/json\r\nContent-Length: ${Buffer.byteLength(text)}\r\n${more}`) + text;

test('3 every part of the network survives broken connections, strange addresses and wrong letters', async () => {
  const { t, doors } = await network();
  try {
    for (const [name, [to, path = '/', status]] of Object.entries(doors)) {
      const broken = await mistakes(async () => {
        const upgrade = 'Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n';
        const strange = [
          ...['//', '///x', '/%', '/%00', '/%c0%af', '/..%2f..%2fpackage.json', '/\\\\x', '*', 'http://[', 'constructor', '/__proto__', '/v1/constructor', '/site/__proto__', '/worlds/v1/pages/x', '/' + 'a'.repeat(15000)].map((x) => line('GET', x)),
          ...['PUT', 'DELETE', 'OPTIONS', 'TRACE', 'CONNECT', 'PATCH', 'PROPFIND', 'HEAD', 'NONSENSE'].map((m) => line(m, '/')),
          `GET / HTTP/1.1\r\nHost: evil.example\r\n\r\n`, 'GET / HTTP/1.1\r\n\r\n', 'GET / HTTP/1.0\r\n\r\n', 'GET / HTTP/9.9\r\nHost: x\r\n\r\n', '\r\n\r\n\r\n', '\x00\x01\x02\x03\xff', '\x16\x03\x01\x02\x00\x01\x00',
          line('GET', '/', 'X-Long: ' + 'x'.repeat(40000) + '\r\n'), line('GET', '/', Array.from({ length: 1500 }, (_, i) => `x-${i}: 1\r\n`).join('')),
          line('POST', '/', 'Content-Length: -5\r\n'), line('POST', '/', 'Content-Length: 5\r\nTransfer-Encoding: chunked\r\n') + 'zz\r\n', line('POST', '/', 'Transfer-Encoding: chunked\r\n') + 'ffffffffffff\r\nx',
          ...['/v1/submit', '/v1/number', '/v1/create', '/v1/confirm', '/v1/keep', '/v1/release', '/v1/send', '/v1/check', '/v1/notice', '/site/look', '/security', '/report', '/worlds/v1/submissions', '/me', '/save', '/watch', '/read'].flatMap((x) => ['null', '[]', '{"', '{"a":1,"a":2}', '{"body":"null","key":"","number":""}', '{"ticket":{}}', '7', '"\\ud800"'].map((text) => json(x, text, `Origin: http://localhost:${to}\r\n`))),
        ];
        for (let i = 0; i < strange.length; i += 12) await Promise.all(strange.slice(i, i + 12).map((s) => raw(to, s, 0, 400)));
        // Connections that break off at every possible moment.
        const halves = [line('GET', '/enter', upgrade), line('GET', '/play', upgrade), line('GET', '/nowhere', upgrade), line('GET', '/enter', upgrade.replace('13', '99')), line('GET', '/enter', upgrade.replace(/Sec-WebSocket-Key.*\r\n/, '')), line('POST', '/v1/number', 'Content-Length: 900\r\n') + '{"a"', 'GET / HTT', line('GET', path)];
        for (const after of [1, 3, 8, 20]) await Promise.all(halves.map((s) => raw(to, s, after)));
        await Promise.all(halves.map((s) => new Promise((done) => { const c = connect(to, '127.0.0.1', () => { c.write(s); c.resetAndDestroy(); done(); }); c.on('error', done); })));
      });
      assert.deepEqual(broken, [], name);
      const r = await fetch(`http://localhost:${to}${path}`.replace('localhost', name === 'world' ? '127.0.0.1' : 'localhost'));
      assert.equal(r.status, status ?? r.status, name);
      assert.ok(r.status < 500, name);
    }
  } finally { await t.stop(); }
});

test('4 no message at a wrong moment stops a world', async () => {
  const { t, origin } = await network(), secret = 'A'.repeat(43), passport = JSON.stringify({ protocol: '0.6', name: 'Robin', device: 'computer' });
  const all = [
    { type: 'passport', passport, confirmation: 'x', permission: {}, key: 'x', signature: 'x' }, { type: 'passport', passport: '[]', confirmation: 'x', permission: {}, key: 'x', signature: 'x' }, { type: 'enter', kind: 'account' }, { type: 'enter', kind: 'guest', passport }, { type: 'enter', kind: 'guest', passport: '{"' },
    { type: 'arrive', crossing: secret, attempt: 1 }, { type: 'renew' }, { type: 'ping' }, { type: 'leave' }, { type: 'prove' }, { type: 'constructor' }, { type: '__proto__' }, { type: 'receive' }, { type: 'hangUp' }, [], null, 7, 'x', { type: 7 },
  ].map((m) => JSON.stringify(m)).concat('', '{', 'x'.repeat(9000), 'x'.repeat(70000), '{"type":"ping","type":"ping"}', Buffer.from([0xff, 0xfe]));
  try {
    const broken = await mistakes(async () => {
      for (const path of ['/enter', '/play']) for (const first of all) {
        await Promise.all([null, ...all].map((second) => new Promise((done) => {
          const s = new WebSocket(origin.replace('http', 'ws') + path);
          s.on('open', () => { s.send(first); if (second !== null) s.send(second); setTimeout(() => { s.terminate(); done(); }, 15); });
          s.on('error', done);
        })));
      }
    });
    assert.deepEqual([...new Set(broken)], []);
    assert.equal((await fetch(origin + '/bridge.json')).status, 200);
  } finally { await t.stop(); }
});
