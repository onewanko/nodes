// The account crossings of chapter 09 (33 to 40b) and of chapter 10 (46, 51 and 55), against a real world server.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { DAY, newKey, readJwt, sign, signJwt } from '../shared/text.mjs';
import { entryLines } from '../shared/entry.mjs';
import { Services } from '../world/accounts.mjs';
import { createWorld } from '../world/node.mjs';
import { memory } from './kit.mjs';
import { Phone, Town, post, protectedAccount, read } from './town.mjs';

const stops = [];
after(async () => { for (const s of stops.reverse()) await s(); });
const PASSPORT = JSON.stringify({ protocol: '0.6', name: 'Robin', device: 'computer' });
const folder = fileURLToPath(new URL('../world/plain/', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let port = 33000 + Math.floor(Math.random() * 400) * 10;

async function place(o = {}) {
  const t = await Town.make(), worlds = [];
  stops.push(() => t.stop());
  for (const i of [0, 1]) {
    const p = port++, services = await Services.open({ pins: [t.pin, ...(o.pins ?? [])], read, stores: () => memory(), now: t.clock.now, local: true });
    await services.tick();
    const w = await createWorld({ ports: [p], origin: `http://127.0.0.1:${p}`, about: { name: 'World ' + 'AB'[i] }, folder, services, saves: memory(), max: 10, ...o.world, now: () => t.clock.t * 1000 });
    stops.push(() => w.close());
    worlds.push(Object.assign(w, { services }));
  }
  return { t, A: worlds[0], B: worlds[1] };
}
/** An app's connection that can also do wrong things. */
class Line {
  static open(world) {
    const l = new Line();
    l.got = []; l.waiting = null; l.world = world;
    l.socket = new WebSocket(world.origin.replace('http', 'ws') + '/enter');
    l.socket.on('message', (d) => { l.got.push(JSON.parse(d)); l.waiting?.(); });
    l.socket.on('close', () => { l.closed = true; l.waiting?.(); });
    return new Promise((ok) => l.socket.on('open', () => ok(l)));
  }
  say(m) { this.socket.send(JSON.stringify(m)); }
  async next() { const end = Date.now() + 3000; while (!this.got.length && !this.closed && Date.now() < end) await new Promise((r) => { this.waiting = r; setTimeout(r, 50); }); return this.got.shift() ?? null; }
  async prove() { this.say({ type: 'enter', kind: 'account' }); const m = await this.next(); assert.equal(m.type, 'prove'); return m.number; }
}
const papers = async (c, { number, kind = 'enter', world, passport = PASSPORT, key = c.key }) => ({ type: 'passport', passport, confirmation: c.confirmation, permission: c.permission, key: key.key, signature: await sign(key.secret, await entryLines(kind, world, number, key.key, c.confirmation, passport)) });
async function enter(world, c, { arrive = true } = {}) {
  const l = await Line.open(world);
  l.say(await papers(c, { number: await l.prove(), world: world.origin }));
  const m = await l.next();
  if (m?.type !== 'reserved') return Object.assign(l, { refused: m });
  Object.assign(l, { crossing: m.crossing, ticket: m.ticket, c });
  if (arrive) { l.say({ type: 'arrive', crossing: m.crossing, attempt: 1 }); assert.equal((await l.next()).type, 'arrived'); }
  return l;
}
async function renew(l, c, change) {
  l.say({ type: 'renew' });
  const { number } = await l.next();
  l.say({ ...(await papers(c, { number, kind: 'renew', world: l.world.origin })), ...change });
  return l.next();
}
/** Time goes by while this app keeps its visit alive. So many real pings at once would be too many (MSG-31). */
const pass = (t, world, l, seconds) => { t.clock.go(seconds); world.places.visits.get(l.crossing).heard = t.clock.t * 1000; };
const account = { type: 'refused', reason: 'account' }, over = { type: 'ended', reason: 'account' };

test('33: a good passport enters, and cancelling on the way keeps nothing', async () => {
  const { t, A } = await place(), { phone } = await protectedAccount(t), c = await phone.confirm(A.origin);
  const early = await Line.open(A);
  await early.prove();
  early.say({ type: 'leave' });
  const busy = await Line.open(A);
  busy.say(await papers(c, { number: await busy.prove(), world: A.origin }));
  busy.say({ type: 'leave' });
  await sleep(150);
  assert.equal(A.places.visits.size, 0);
  assert.deepEqual(busy.got, []);
  const l = await enter(A, c);
  assert.equal(A.places.find(l.crossing).account.sub, c.player);
  assert.equal((await post(A.origin + '/me', { ticket: l.ticket })).account, true);
});

test('34 to 38: an old passport, another world, a changed name, another key, an old or unknown service', async () => {
  const { t, A, B } = await place(), { phone } = await protectedAccount(t), c = await phone.confirm(A.origin);
  const one = await Line.open(A), message = await papers(c, { number: await one.prove(), world: A.origin });
  one.say(message);
  assert.equal((await one.next()).type, 'reserved');
  const again = await Line.open(A);
  await again.prove();
  again.say(message);
  assert.deepEqual(await again.next(), account, '34');
  const trial = async (world, change) => { const l = await Line.open(world), number = await l.prove(); l.say(await change(number)); return l.next(); };
  assert.deepEqual(await trial(B, (number) => papers(c, { number, world: B.origin })), account, '35');
  assert.deepEqual(await trial(A, async (number) => ({ ...(await papers(c, { number, world: A.origin })), passport: PASSPORT.replace('Robin', 'Robim') })), account, '36');
  const other = await newKey();
  assert.deepEqual(await trial(A, (number) => papers(c, { number, world: A.origin, key: other })), account, '37');
  const { claims } = readJwt(c.confirmation), header = { typ: 'onewanko-confirm+jwt', alg: 'ES256' };
  const foreign = { ...c, confirmation: await signJwt(t.operator.secret, header, { ...claims, iss: 'x'.repeat(43) }) };
  assert.deepEqual(await trial(A, (number) => papers(foreign, { number, world: A.origin })), account, '38');
  // A field that is missing is a broken message, and not a refusal (MSG-22).
  const broken = await Line.open(A);
  await broken.prove();
  broken.say({ type: 'passport', passport: PASSPORT });
  assert.equal((await broken.next()).reason, 'invalid');
  t.clock.go(3600);
  await t.check();
  await A.services.tick();
  assert.deepEqual(await trial(A, (number) => papers(c, { number, world: A.origin })), account, '38');
});

test('39a, 39b, 39d, 39e and 39f: staying longer', async () => {
  const { t, A } = await place(), { phone } = await protectedAccount(t), c = await phone.confirm(A.origin), l = await enter(A, c), id = A.places.find(l.crossing).account.sub;
  t.clock.go(20); // the world heard from this app less than 30 seconds ago
  const c2 = await phone.confirm(A.origin);
  l.say({ type: 'renew' });
  const { number } = await l.next(), used = await papers(c2, { number, kind: 'renew', world: A.origin });
  l.say(used);
  assert.deepEqual(await l.next(), { type: 'renewed' });
  // Past the end of the first confirmation, in steps that the visit survives.
  const first = c.until;
  while (t.clock.t < first) { pass(t, A, l, Math.min(600, first - t.clock.t)); await t.check(); await A.services.tick(); }
  l.say({ type: 'ping' });
  assert.equal((await l.next()).type, 'pong');
  assert.equal(A.places.find(l.crossing).account.sub, id);
  l.say({ type: 'renew' });
  await l.next();
  l.say(used);
  assert.deepEqual(await l.next(), over, '39b');
  const entered = async () => { const p = (await protectedAccount(t)).phone; return { p, l: await enter(A, await p.confirm(A.origin)) }; };
  const x = await entered(), y = await entered();
  assert.deepEqual(await renew(x.l, await y.p.confirm(A.origin)), over, '39d');
  const z = await entered(), same = await z.p.confirm(A.origin, await newKey());
  assert.deepEqual(await renew(z.l, same), over, '39e');
  const old = await entered(), fresh = await Line.open(A);
  old.l.say({ type: 'renew' });
  const challenge = await old.l.next();
  fresh.say({ type: 'arrive', crossing: old.l.crossing, attempt: 2 });
  assert.equal((await fresh.next()).type, 'arrived');
  assert.deepEqual(await old.l.next(), { type: 'ended', reason: 'moved' });
  assert.ok(A.places.find(old.l.crossing), '39f: the visit goes on');
  // 39g: the number of the lost connection is worth nothing on the new one.
  fresh.say({ type: 'renew' });
  assert.notEqual((await fresh.next()).number, challenge.number);
  fresh.say(await papers(await old.p.confirm(A.origin), { number: challenge.number, kind: 'renew', world: A.origin }));
  assert.deepEqual(await fresh.next(), over);
});

test('39c and 51: renewing after a new operator took over, and with the old permission', async () => {
  const { t, A } = await place(), { phone } = await protectedAccount(t), operator = await newKey(), end = t.first.end;
  t.clock.t = end - 14 * DAY;
  await t.publish('permission', await t.holders.permission({ number: 2, before: await t.holders.fp('permission', t.first), operator: operator.key, address: 'http://localhost:1', start: end }));
  t.clock.t = end - 10;
  await t.check();
  await A.services.tick();
  const c = await phone.confirm(A.origin);
  assert.equal(c.until, end, 'a confirmation never outlives the permission');
  const l = await enter(A, c), saved = { lit: [1] };
  await post(A.origin + '/save', { ticket: l.ticket, save: saved });
  // The new operator signs for the same player. Its own service is tested in accounts.test.mjs.
  const permission = t.watchers.service.judge().chain[1].record, by = async (p, number) => ({ ...c, permission: p, confirmation: await signJwt(operator.secret, { typ: 'onewanko-confirm+jwt', alg: 'ES256' }, { ...readJwt(c.confirmation).claims, permission: number, iat: end, exp: end + 600, jti: 'J'.repeat(42) + 'A' }) });
  const early = await by(permission, 2);
  t.clock.t = end;
  assert.ok(A.places.byTicket(l.ticket) === undefined, 'the old confirmation ended');
  const back = await enter(A, early);
  assert.equal((await post(A.origin + '/me', { ticket: back.ticket })).save.lit[0], 1, 'the same player, with their save');
  assert.deepEqual(await renew(back, { ...early, permission: t.first }), over);
});

test('40, 40b and MSG-39: an account that runs out, and one visit with one place on the way', async () => {
  const { t, A } = await place({ world: { guests: false } }), { phone } = await protectedAccount(t);
  const live = await enter(A, await phone.confirm(A.origin)), coming = await enter(A, await phone.confirm(A.origin), { arrive: false });
  assert.deepEqual((await enter(A, await phone.confirm(A.origin))).refused, { type: 'refused', reason: 'full' });
  coming.say({ type: 'leave' });
  await sleep(50);
  assert.equal(A.places.visits.size, 1);
  pass(t, A, live, 1800);
  await A.services.tick(); // the sources have to be asked within the hour (ACC-40)
  pass(t, A, live, live.c.until - 1 - t.clock.t);
  live.say({ type: 'ping' });
  assert.equal((await live.next()).type, 'pong');
  t.clock.t = live.c.until;
  live.say({ type: 'ping' });
  assert.deepEqual(await live.next(), { type: 'ended', reason: 'expired' });
  const guest = await Line.open(A);
  guest.say({ type: 'enter', kind: 'guest', passport: PASSPORT });
  assert.deepEqual(await guest.next(), { type: 'refused', reason: 'guest' });
});

test('40a: the permission of another service with the same operator', async () => {
  const other = await Town.make();
  stops.push(() => other.stop());
  const { t, A } = await place({ pins: [other.pin] }), { phone } = await protectedAccount(t), c = await phone.confirm(A.origin);
  const same = await other.holders.permission({ operator: t.operator.key, address: t.address, start: t.clock.t });
  assert.deepEqual((await enter(A, { ...c, permission: same })).refused, account);
  assert.equal((await enter(A, c)).refused, undefined);
});

test('46, 63 and ACC-14: a removed device and a stopped operator end the visit', async () => {
  const { t, A } = await place(), { phone, passkey } = await protectedAccount(t), second = await Phone.make(t, 'Phone');
  await (await second.open('add')).change(passkey, 'add');
  const l = await enter(A, await second.confirm(A.origin));
  await (await (await phone.open('manage')).unlock(passkey)).change(passkey, 'remove', { device: second.device.key });
  for (let i = 0; i < 3; i++) { t.clock.go(20); l.say({ type: 'ping' }); assert.equal((await l.next()).type, 'pong'); await A.services.tick(); }
  assert.deepEqual(await l.next(), { type: 'ended', reason: 'expired' }, 'within about a minute');
  const mine = await enter(A, await phone.confirm(A.origin));
  await t.publish('stop', await t.holders.stop({ operator: t.operator.key, issued: t.clock.t }), [2]);
  A.services.next = 0;
  await A.services.tick();
  assert.deepEqual(await mine.next(), { type: 'ended', reason: 'expired' });
  const guest = await Line.open(A);
  guest.say({ type: 'enter', kind: 'guest', passport: PASSPORT });
  assert.equal((await guest.next()).type, 'reserved', 'guests stay independent of the service (64)');
});

test('55: the same player from two devices', async () => {
  const { t, A } = await place(), { phone, passkey } = await protectedAccount(t), second = await Phone.make(t, 'Phone');
  await (await second.open('add')).change(passkey, 'add');
  const one = await enter(A, await phone.confirm(A.origin)), two = await enter(A, await second.confirm(A.origin), { arrive: false });
  one.say({ type: 'ping' });
  assert.equal((await one.next()).type, 'pong', 'the older visit goes on until the new one arrives');
  two.say({ type: 'arrive', crossing: two.crossing, attempt: 1 });
  assert.equal((await two.next()).type, 'arrived');
  assert.deepEqual(await one.next(), { type: 'ended', reason: 'elsewhere' });
});

test('SEC-22, MSG-66: an owner bans somebody from this world only, and limits guests from one address', async () => {
  const banned = [], { t, A, B } = await place({ world: { banned: (a) => !!a && banned.includes(a.sub), sourceLimit: 2 } }), { phone } = await protectedAccount(t), c = await phone.confirm(A.origin);
  banned.push(c.player);
  assert.deepEqual((await enter(A, c)).refused, { type: 'refused', reason: 'banned' });
  assert.equal((await enter(B, await phone.confirm(B.origin))).refused, undefined);
  const guest = async () => { const l = await Line.open(A); l.say({ type: 'enter', kind: 'guest', passport: PASSPORT }); return [l, await l.next()]; };
  const [one] = await guest(); await guest();
  assert.equal((await guest())[1].reason, 'full');
  one.say({ type: 'leave' });
  await sleep(50);
  assert.equal((await guest())[1].type, 'reserved');
});
