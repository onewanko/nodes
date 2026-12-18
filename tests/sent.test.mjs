// "What left this device": nothing goes around the list, and no secret gets into it. `tests/browser.mjs` compares the list with what
// the browser itself saw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// The list is kept in a browser. Here that browser's drawer is a map.
const drawer = new Map();
globalThis.indexedDB = { open() { const r = {}; queueMicrotask(() => { r.result = { transaction: () => { const t = {}, done = (result) => { const q = { result }; queueMicrotask(() => { q.onsuccess?.(); setTimeout(() => t.oncomplete(), 3); }); return q; }; t.objectStore = () => ({ get: (k) => done(drawer.get(k)), put: (v, k) => done(void drawer.set(k, structuredClone(v))), delete: (k) => done(void drawer.delete(k)) }); return t; } }; r.onsuccess(); }); return r; } };
const { MOST, add, explain, idOf, send, sent, shown } = await import('../app/web/sent.js');

const web = new URL('../app/web/', import.meta.url), code = (file) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '');

test('no other file of the app has a door to the outside', () => {
  const doors = /\bfetch\b|\bWebSocket\b|XMLHttpRequest|sendBeacon|EventSource|WebTransport|RTCPeerConnection|importScripts|serviceWorker|window\.open|\.src\b|\bsendDown\b|\bimport\(|setAttribute\('src|\.action\b|location\.(assign|replace|href\s*=)/;
  const shared = /SHARED = \[(.*?)\]/.exec(readFileSync(new URL('../app/start.mjs', import.meta.url), 'utf8'))[1].match(/[\w-]+\.mjs/g);
  const files = [...readdirSync(web).filter((f) => f.endsWith('.js')).map((f) => new URL(f, web)), ...shared.map((f) => new URL('../shared/' + f, import.meta.url))];
  assert.ok(files.length > 20);
  for (const file of files) {
    const name = file.pathname.split('/').at(-1), found = code(file).split('\n').filter((l) => doors.test(l));
    // `send.js` is the page around a game: it passes on what `tellPage` gave it.
    if (name === 'sent.js') assert.ok(found.length >= 4); else assert.deepEqual(found, name === 'send.js' ? found.slice(0, 1) : [], name);
  }
});

test('one-time secrets never get into the list, and everything else is there exactly', () => {
  const secret = 'S'.repeat(43), jwt = `${'a'.repeat(20)}.${'b'.repeat(90)}.${'c'.repeat(86)}`, sees = { world: 'https://a.example', key: 'K'.repeat(87) };
  const envelope = JSON.stringify({ body: JSON.stringify({ request: secret, recovery: secret, ...sees }), key: 'D'.repeat(87), number: secret, signature: 'x'.repeat(86) });
  const passport = JSON.stringify({ type: 'passport', passport: JSON.stringify({ name: 'Robin' }), confirmation: jwt, permission: { number: 7 }, key: 'K', signature: 'y' });
  for (const text of [envelope, passport, JSON.stringify({ type: 'hello', ticket: secret, player: 'Robin' }), JSON.stringify({ type: 'arrive', crossing: secret }), JSON.stringify({ somewhere: [{ new: jwt }] })]) {
    const s = shown(text);
    assert.ok(!s.includes(secret) && !s.includes(jwt) && /hidden, \d+ characters/.test(s), s);
  }
  const s = JSON.parse(shown(envelope));
  assert.deepEqual([JSON.parse(s.body).world, JSON.parse(s.body).key, s.key, s.signature], [sees.world, sees.key, 'D'.repeat(87), 'x'.repeat(86)]);
  assert.equal(JSON.parse(shown(passport)).permission.number, 7);
  for (const plain of ['', 'no json', '{"type":"ping"}', '[1,2]']) assert.equal(shown(plain), plain);
});

test('the same message again is one line, and the list has an end', () => {
  const e = (text, t, address = 'https://a.example/v1/news') => ({ how: 'POST', address, text, first: t, last: t, times: 1 });
  let list = add(add([], e('{"signature":"one"}', 100)), e('{"signature":"two"}', 160));
  assert.deepEqual(list, [{ ...e('{"signature":"two"}', 160), first: 100, times: 2 }]);
  const id = idOf(list[0]);
  list = add(list, e('{"signature":"three"}', 200));
  assert.equal(idOf(list[0]), id);
  list = add(list, e('{"other":1}', 210));
  assert.deepEqual(list.map((x) => x.times), [1, 3]);
  list = add(list, e('{"signature":"four"}', 200 + 3600));
  assert.equal(list.length, 3, 'after an hour it is a new line');
  for (let i = 0; i < MOST + 50; i++) list = add(list, e(`{"n":${i}}`, 5000 + i));
  assert.equal(list.length, MOST);
  assert.equal(add(list, e('{}', 5000 + 31 * 86400)).length, 1, 'a month later the old ones are gone');
});

test('a request is written down before it goes, also when it fails, and clearing clears it everywhere', async () => {
  const real = globalThis.fetch;
  let at = null;
  globalThis.fetch = async () => { at = sent.all.length; throw new Error('no internet'); };
  await assert.rejects(send('https://a.example/v1/news', { method: 'POST', body: '{"number":"' + 'n'.repeat(43) + '"}' }));
  globalThis.fetch = real;
  assert.equal(at, 1);
  await new Promise((ok) => setTimeout(ok, 60));
  assert.equal(drawer.get('sent').length, 1);
  assert.ok(!JSON.stringify(drawer.get('sent')).includes('nnnnnnnn'));
  await sent.clear();
  assert.deepEqual([sent.all, drawer.get('sent')], [[], []]);
});

test('many requests at the same moment are all in the list, also while it is being saved', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({});
  for (let i = 0; i < 30; i++) { send(`https://a.example/${i}`); if (i % 2) await new Promise((ok) => setTimeout(ok, 1)); }
  globalThis.fetch = real;
  await new Promise((ok) => setTimeout(ok, 100));
  assert.deepEqual([sent.all.length, drawer.get('sent').length], [30, 30]);
  // Clearing while something is being saved: what came before is gone, and what comes after is kept.
  globalThis.fetch = async () => ({});
  send('https://a.example/before');
  const cleared = sent.clear();
  send('https://a.example/after');
  globalThis.fetch = real;
  await cleared;
  await new Promise((ok) => setTimeout(ok, 100));
  assert.deepEqual([sent.all, drawer.get('sent')].map((l) => l.map((e) => e.address)), [['https://a.example/after'], ['https://a.example/after']]);
  await sent.clear();
});

test('every line has plain words, and something unknown is never left out', () => {
  const words = (how, address, text = '') => explain({ how, address, text });
  assert.match(words('POST', 'https://s.example/v1/confirm').what, /confirm you for one world/);
  assert.deepEqual(words('GET', 'https://w.example/bridge.json'), { who: 'A world', host: 'w.example', what: 'Read what a world says about itself' });
  assert.match(words('message', 'wss://w.example/x', '{"type":"passport","passport":"…').what, /Gave your name/);
  assert.match(words('GET', 'https://x.example/new/thing').what, /no words for/);
  assert.match(words('message', 'wss://w.example/x', '{"type":"constructor"}').what, /no words for/);
});
