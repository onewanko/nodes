import { test as run } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { admit, text } from '../shared/authority.mjs';
import { checkEntry } from '../shared/entry.mjs';
import { DAY, fingerprint, fromText, isAddress, isSignatureText, lines, newKey, sign } from '../shared/text.mjs';
import { Watch } from '../shared/watch.mjs';
import { Clock, Holders, Papers, T0, memory, three } from './kit.mjs';

// The protocol's own examples, from https://github.com/onewanko/protocol. Without them these tests are skipped.
const examples = process.env.PROTOCOL ? pathToFileURL(process.env.PROTOCOL + '/examples/') : new URL('../../protocol/examples/', import.meta.url);
const ready = existsSync(new URL('authority.json', examples));
const test = ready ? run : (name) => run(name, { skip: 'needs the examples of the protocol: put the protocol folder next to this one, or set PROTOCOL to it' }, () => {});
const example = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, examples)));
const entries = ready ? example('account-entry') : null, authority = ready ? example('authority') : null;
const watchOf = (h, papers, clock, store = memory()) => Watch.open({ pin: { ...h.pin, sources: papers.sources }, read: papers.read, store, now: clock.now });

/** A world that trusts one permission, checked in another way, as the examples ask. */
async function checkpoint(permission, service, now) {
  const papers = new Papers(service), entry = await admit(service, 'permission', permission);
  papers.put([0, 1, 2], 'permission', permission, permission.start);
  const keys = [...permission.transferKeys].sort();
  const w = await Watch.open({ pin: { service, keys, checkpoint: { number: permission.number, fp: entry.fp }, sources: papers.sources }, read: papers.read, store: memory(), now });
  await w.check();
  return { w, papers };
}

test('ACC-1: one way to write each value', async () => {
  const pair = await newKey(), s = await sign(pair.secret, 'x');
  assert.ok(isSignatureText(s) && !isSignatureText(s + '=') && !isSignatureText(s.slice(1)));
  assert.equal(fromText('AB'), null); // the last bits are not zero
  assert.throws(() => lines('a', ''));
  assert.throws(() => lines('a', 'b\nc'));
  assert.ok(isAddress('https://a.example') && !isAddress('https://a.example/') && !isAddress('https://a.example:443') && !isAddress('http://localhost:1') && isAddress('http://localhost:1', true));
});

test('ACC-24: every example of an entry gets the right answer', async () => {
  const first = entries.examples[0].message.permission, service = entries.accepts[0];
  for (const e of entries.examples) {
    const now = () => entries.now, { w } = await checkpoint(first, service, now);
    const r = await checkEntry(e.message, { world: entries.world, number: entries.number, accepts: new Map([[service, w]]), now: entries.now });
    assert.equal(r.ok, e.accept, e.what);
    if (typeof e.check === 'number') assert.equal(r.check, e.check, e.what);
  }
});

test('ACC-24: every example of a renewal gets the right answer', async () => {
  const first = entries.examples[0].message.permission, service = entries.accepts[0], { visit, number, now, examples } = entries.renewal;
  for (const e of examples) {
    const { w } = await checkpoint(first, service, () => now);
    if (e.seen.number === 8) await w.learn(examples.find((x) => x.what.startsWith('A new operator')).message.permission);
    const r = await checkEntry(e.message, { kind: 'renew', world: entries.world, number, accepts: new Map([[service, w]]), now, visit });
    assert.equal(r.ok, e.accept, e.what);
    if (typeof e.check === 'number') assert.equal(r.check, e.check, e.what);
  }
});

test('40a and 66: the permission of another service never counts, even with the same operator and number', async () => {
  const first = entries.examples[0].message.permission, [one, two] = authority.accepts, now = () => authority.now;
  const a = await checkpoint(first, one, now), b = await checkpoint(authority.secondPermission, two, now);
  const accepts = new Map([[one, a.w], [two, b.w]]);
  assert.equal((await checkEntry(entries.examples[0].message, { world: entries.world, number: entries.number, accepts, now: authority.now })).ok, true);
  const mixed = { ...entries.examples[0].message, permission: authority.secondPermission };
  assert.equal((await checkEntry(mixed, { world: entries.world, number: entries.number, accepts, now: authority.now })).check, 2);
  const renewed = { ...entries.renewal.examples[0].message, permission: authority.secondPermission };
  assert.equal((await checkEntry(renewed, { kind: 'renew', world: entries.world, number: entries.renewal.number, accepts, now: authority.now, visit: entries.renewal.visit })).check, 2);
});

test('the authority examples: rotate, stop, late submission', async () => {
  const { rotation, stop, service, secondPermission } = authority, clock = new Clock(authority.now);
  const { w, papers } = await checkpoint(secondPermission, service, clock.now);
  papers.all[2].down = true;
  papers.put([0, 1], 'rotation', rotation, rotation.published);
  await w.check();
  assert.equal(w.judge().generations.length, 2);
  assert.equal(w.judge(rotation.effective).generations.at(-1).from, rotation.effective);
  assert.equal(await admit(service, 'rotation', { ...rotation, incoming: rotation.incoming.slice(1) }), null);
  assert.equal(await admit(service, 'stop', { ...stop, signatures: [stop.signatures[0], stop.signatures[0]] }), null);
  // One second late at the second source.
  const late = await checkpoint(secondPermission, service, clock.now);
  late.papers.put(0, 'rotation', rotation, rotation.published);
  clock.t = rotation.published + 1;
  late.papers.put(1, 'rotation', rotation, rotation.published + 1);
  await late.w.check();
  assert.equal(late.w.judge().generations.length, 1);
  // A stop counts from one source, at once, and stays.
  papers.put(0, 'stop', stop, stop.issued);
  await w.check();
  assert.equal(w.status().why, 'stopped');
  assert.ok(w.judge(rotation.effective + 5).stopped.has(stop.operator));
  // The same stop, first seen at the change of keys, with and without older listings.
  for (const [listed, counts] of [[rotation.effective, false], [rotation.effective - 1, true]]) {
    const at = new Clock(rotation.effective), fresh = await checkpoint(secondPermission, service, at.now);
    fresh.papers.put([0, 1], 'rotation', rotation, rotation.published);
    fresh.papers.put([0, 1], 'stop', stop, listed);
    await fresh.w.check();
    assert.equal(fresh.w.judge().stopped.size === 1, counts);
  }
});

test('49, 50, 57: one signature, an older permission, a missing step', async () => {
  const h = await Holders.make(), op = await newKey(), clock = new Clock(T0 + 10), papers = new Papers(h.service);
  const one = await h.permission({ operator: op.key, end: T0 + 5 * DAY });
  const two = await h.permission({ number: 2, before: await h.fp('permission', one), operator: op.key, start: T0 + 4 * DAY });
  const three_ = await h.permission({ number: 3, before: await h.fp('permission', two), operator: op.key, start: T0 + 10 * DAY });
  assert.equal(await admit(h.service, 'permission', { ...one, signatures: one.signatures.slice(0, 1) }), null);
  assert.equal(await admit(h.service, 'permission', { ...one, signatures: [one.signatures[0], one.signatures[0]] }), null);
  papers.put([0, 1, 2], 'permission', one, T0);
  const w = await watchOf(h, papers, clock);
  await w.check();
  assert.equal(w.status().current.number, 1);
  assert.equal(await w.learn(three_), null, 'a record that skips its predecessor gives nothing');
  clock.go(5 * DAY);
  papers.put([0, 1, 2], 'permission', two, T0 + 4 * DAY);
  clock.go(1);
  await w.check();
  assert.equal(w.status().current.number, 2);
  assert.notEqual(w.status().current.fp, (await w.learn(one)).fp);
  // A copy of something old is never a conflict (IDN-36, handover check 6).
  assert.equal(w.status().conflict, null);
});

test('IDN-35: another operator needs 14 days of notice, at two sources or from the first sight of it', async () => {
  const h = await Holders.make(), [op, other] = [await newKey(), await newKey()], end = T0 + 14 * DAY;
  const one = await h.permission({ operator: op.key }), next = await h.permission({ number: 2, before: await h.fp('permission', one), operator: other.key, address: 'https://new.example', start: end });
  for (const [listed, at, ready] of [[T0, end, true], [T0 + 1, end, false], [T0 + 1, T0 + 1 + 14 * DAY, true]]) {
    const clock = new Clock(T0 + 1), papers = new Papers(h.service);
    papers.put([0, 1, 2], 'permission', one, T0);
    papers.put([0, 1], 'permission', next, listed);
    papers.all[2].down = true;
    const w = await watchOf(h, papers, clock);
    await w.check();
    assert.equal(w.status().next.number, 2);
    assert.equal(w.judge(at).current?.number === 2, ready);
  }
});

test('61: a change of keys needs two listings, 30 days before', async () => {
  const h = await Holders.make(), op = await newKey(), incoming = await three(), P = T0 + 100, cut = P + 30 * DAY;
  const one = await h.permission({ operator: op.key });
  const two = await h.permission({ number: 2, before: await h.fp('permission', one), operator: op.key, start: T0 + 14 * DAY, end: T0 + 28 * DAY });
  const three_ = await h.permission({ number: 3, before: await h.fp('permission', two), operator: op.key, start: T0 + 28 * DAY, end: cut });
  const rotation = await h.rotation({ published: P, incoming });
  const four = { number: 4, before: await h.fp('permission', three_), operator: op.key, start: cut };
  const byNew = await h.permission({ ...four, by: incoming }), byOld = await h.permission(four);
  const run = async (second, after) => {
    const clock = new Clock(cut + 5), papers = new Papers(h.service);
    for (const r of [one, two, three_]) papers.put([0, 1, 2], 'permission', r, r.start);
    papers.put(0, 'rotation', rotation, P); papers.put([1, 2], 'rotation', rotation, second);
    for (const [type, r] of after) papers.put([0, 1, 2], type, r, cut);
    const w = await watchOf(h, papers, clock);
    await w.check();
    return w.status();
  };
  const good = await run(P, [['permission', byNew], ['permission', byOld]]);
  assert.equal(good.conflict, null);
  assert.equal(good.current.fp, await h.fp('permission', byNew));
  assert.equal((await run(P + 1, [['permission', byNew]])).current, null);
  assert.equal((await run(P, [['permission', byOld]])).current, null);
  // Old keys, old dates, but first seen at the change: a permission, a rotation and a stop.
  const backdated = await h.permission({ number: 4, before: four.before, operator: op.key, start: cut - 100, end: cut });
  const rival = await h.rotation({ published: P, incoming: await three() }), stop = await h.stop({ operator: op.key, issued: cut - 50 });
  const tricked = await run(P, [['permission', byNew], ['permission', backdated], ['rotation', rival], ['stop', stop]]);
  assert.equal(tricked.conflict, null);
  assert.equal(tricked.stopped.size, 0);
  assert.equal(tricked.current.fp, await h.fp('permission', byNew));
});

test('62: rivals stop everything until all three holders choose, and the choice stays', async () => {
  const h = await Holders.make(), P = T0 + 50, [a, b, c] = [await three(), await three(), await three()], op = await newKey();
  const one = await h.permission({ operator: op.key }), [ra, rb, rc] = await Promise.all([a, b, c].map((incoming) => h.rotation({ published: P, incoming })));
  assert.equal(await admit(h.service, 'rotation', await h.rotation({ published: P, incoming: a, signs: a.slice(1) })), null);
  const clock = new Clock(P + 10), papers = new Papers(h.service), all = [0, 1, 2], store = memory();
  papers.put(all, 'permission', one, T0);
  papers.put(all, 'rotation', await h.rotation({ generation: 2, before: await h.fp('rotation', ra), published: P + 1, effective: P + 31 * DAY, incoming: b, by: a }), P + 1);
  papers.put(all, 'rotation', ra, P);
  const w = await watchOf(h, papers, clock, store);
  await w.check();
  assert.equal(w.judge().generations.length, 2, 'the third set was made before the second one was in force');
  papers.put(all, 'rotation', rb, P);
  assert.equal((await w.check()).why, 'conflict');
  const two = await h.resolution(ra, rb, ra, { about: 'rotation', by: h.keys.slice(0, 2) });
  assert.equal(await admit(h.service, 'resolution', two), null, 'two of three can not choose');
  papers.put(all, 'resolution', await h.resolution(ra, rb, ra, { about: 'rotation' }), P + 10);
  assert.equal((await w.check()).ok, true);
  papers.put(all, 'rotation', rc, P);
  assert.equal((await w.check()).ok, true);
  assert.equal(w.judge().generations[1].fp, await h.fp('rotation', ra));
  const again = await watchOf(h, papers, clock);
  assert.equal((await again.check()).ok, true, 'a fresh reader comes to the same answer');
  // The same for two operators.
  const other = await newKey(), twin = await h.permission({ operator: other.key, address: 'https://other.example' });
  papers.put(all, 'permission', twin, T0);
  assert.equal((await w.check()).why, 'conflict');
  papers.put(all, 'resolution', await h.resolution(one, twin, twin), P + 10);
  assert.equal((await w.check()).current.record.operator, other.key);
  papers.put(all, 'permission', await h.permission({ operator: (await newKey()).key }), T0);
  assert.equal((await w.check()).current.record.operator, other.key, 'a third rival changes nothing');
  assert.equal((await (await Watch.open({ pin: w.pin, read: papers.read, store, now: clock.now })).check()).current.record.operator, other.key);
});

test('63: a stop counts at once, from one source, and never goes away', async () => {
  const h = await Holders.make(), op = await newKey(), clock = new Clock(T0 + 10), papers = new Papers(h.service), store = memory();
  const one = await h.permission({ operator: op.key });
  papers.put([0, 1, 2], 'permission', one, T0);
  const w = await watchOf(h, papers, clock, store);
  assert.equal((await w.check()).ok, true);
  papers.put(2, 'stop', await h.stop({ operator: op.key, issued: T0 + 10 }), T0 + 10);
  papers.all[2].events.push({ type: 'permission', listed: T0 + 10, record: { broken: true } }); // the rest of that answer is bad
  assert.equal((await w.check()).why, 'stopped');
  papers.all[2].down = true;
  assert.equal((await w.check()).why, 'stopped');
  const again = await Watch.open({ pin: w.pin, read: papers.read, store, now: clock.now });
  assert.equal((await again.check()).why, 'stopped', 'also after a restart');
  const later = await h.permission({ number: 2, before: await h.fp('permission', one), operator: op.key, start: T0 + 13 * DAY });
  papers.put([0, 1], 'permission', later, T0 + 10);
  clock.go(13 * DAY);
  assert.equal((await again.check()).why, 'stopped', 'a later permission for the same key is refused');
});

test('64: two of three agree in any order, a lost source is replaced, and rights end after an hour without agreement', async () => {
  const h = await Holders.make(), op = await newKey(), clock = new Clock(T0 + 10), papers = new Papers(h.service, 4), P = T0 + 5;
  const one = await h.permission({ operator: op.key, end: T0 + 13 * DAY }), rot = await h.rotation({ published: P, incoming: await three() });
  papers.put([0, 2, 3], 'permission', one, T0); papers.put([0, 3], 'rotation', rot, P);
  papers.put(1, 'rotation', rot, P + 0); papers.put(1, 'permission', one, T0 + 3);
  papers.all[2].down = true;
  const w = await Watch.open({ pin: { ...h.pin, sources: papers.sources.slice(0, 3) }, read: papers.read, store: memory(), now: clock.now });
  assert.equal((await w.check()).agreed, true);
  await w.replace(papers.sources[2], papers.sources[3]);
  assert.equal(w.sources.get(papers.sources[3]).cursor, 2);
  papers.all.forEach((s) => { s.down = true; });
  clock.go(3599);
  assert.equal((await w.check()).ok, true, 'one second before the hour');
  clock.go(1);
  const r = await w.check();
  assert.deepEqual([r.ok, r.why, r.agreed], [false, 'stale', false]);
  papers.all.forEach((s) => { s.down = false; });
  papers.all[0].events = []; papers.all[1].events = []; papers.all[3].events = papers.all[3].events.slice(0, 1);
  await w.check();
  assert.deepEqual([w.judge().chain.length, w.judge().generations.length], [1, 2], 'a source that forgot things takes nothing away');
});
