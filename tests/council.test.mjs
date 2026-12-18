// The governance checks and trials of chapter 08, with the protocol's own example and with made-up keys.
import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { follows, history, readRecord, rightFiles } from '../council/check.mjs';
import { DAY, fingerprint, lines, newKey, random, sign } from '../shared/text.mjs';

// The protocol's own example, from https://github.com/onewanko/protocol. Without it these tests are skipped.
const file = process.env.PROTOCOL ? process.env.PROTOCOL + '/examples/governance.json' : new URL('../../protocol/examples/governance.json', import.meta.url);
const ready = existsSync(file);
const test = ready ? nodeTest : (name) => nodeTest(name, { skip: 'needs the examples of the protocol: put the protocol folder next to this one, or set PROTOCOL to it' }, () => {});
const g = ready ? JSON.parse(readFileSync(file, 'utf8')) : { records: {} };
const { handover, release, rotation, update, competing, freeze, recovery } = g.records, at = (r) => JSON.parse(r.text).effective;
const run = (records, now, o) => history(records, { founder: g.founder, now, ...o });

test('1: handover, release and rotation, each after its notice', async () => {
  assert.equal((await run([handover, release, rotation], at(handover) - 1)).trusted, null);
  for (const [i, r] of [handover, release, rotation].entries()) {
    assert.equal((await run([handover, release, rotation], at(r))).trusted.id, r.id);
    assert.equal((await run([handover, release, rotation], at(r) - 1)).trusted?.id, [undefined, handover.id, release.id][i]);
  }
  assert.ok(await rightFiles(await readRecord(rotation), { 'example.md': g.files['sample.md'] }));
  assert.ok(!(await rightFiles(await readRecord(rotation), { 'example.md': g.files['sample.md'] + ' ' })));
  const without = (r, key) => ({ ...r, votes: r.votes.filter((v) => v.key !== key) });
  assert.equal((await run([without(handover, g.founder)], at(handover))).trusted, null);
  const before = JSON.parse(release.text).council.map((s) => s.key), fresh = JSON.parse(rotation.text).council.map((s) => s.key).find((k) => !before.includes(k));
  assert.equal((await run([handover, release, without(rotation, fresh)], at(rotation))).trusted.id, release.id);
});

test('2 and 3: two releases at once, a freeze, and a recovery that has to be accepted', async () => {
  const chain = [handover, release, rotation], now = at(recovery);
  for (const r of [update, competing]) assert.equal((await run([...chain, r], at(r))).trusted.id, r.id);
  const both = await run([...chain, update, competing], at(update));
  assert.equal(both.trusted.id, rotation.id);
  assert.deepEqual(new Set(both.conflict), new Set([update.id, competing.id]));
  const all = [...chain, update, competing, freeze, recovery], frozen = await run(all, now);
  assert.equal(frozen.trusted.id, rotation.id);
  assert.equal(frozen.freeze.id, freeze.id);
  const done = await run(all, now, { accept: new Set([recovery.id]) });
  assert.equal(done.trusted.id, recovery.id);
  assert.ok(done.rejected.has(update.id) && done.rejected.has(competing.id));
  assert.deepEqual(done.trusted.p.files, frozen.trusted.p.files, 'a recovery is no edition of its own');
});

test('4: one changed byte', async () => {
  const text = update.text.replace('Synthetic', 'synthetic');
  assert.equal(await readRecord({ ...update, text }), null);
  const r = await readRecord({ ...update, text, id: await fingerprint(text) });
  assert.equal(r.votes.size, 0);
  assert.equal(await readRecord(JSON.stringify({ ...update, text: update.text.replace('{"action"', '{"number":4,"action"') })), null);
});

/** A council of our own, to try everything that must fail. */
async function council() {
  const founder = await newKey(), seats = await Promise.all(['founder', 'world', 'world', 'app', 'player'].map(async (role, i) => ({ seat: 's' + i, role, k: await newKey() }))), guards = await Promise.all([0, 1, 2].map(async (i) => ({ seat: 'g' + i, role: 'guardian', k: await newKey() })));
  const open = (l) => l.map(({ seat, role, k }) => ({ seat, role, key: k.key }));
  const make = async (p, signers) => {
    const text = JSON.stringify({ version: '1.0', files: { 'rules.md': await fingerprint('rules') }, reason: 'r', impact: 'i', objections: 'o', council: open(seats), recovery: open(guards), ...p }), id = await fingerprint(text);
    return { id, text, votes: await Promise.all(signers.map(async (k) => ({ key: k.key, signature: await sign(k.secret, lines('onewanko.governance.v1', id, k.key)) }))) };
  };
  const K = (l) => l.map((x) => x.k), T = 1800000000, first = await make({ action: 'handover', number: 1, previous: 'first', issued: T, effective: T + 30 * DAY }, [founder, ...K(seats), ...K(guards)]);
  return { founder, seats, guards, open, make, K, T: T + 30 * DAY, first };
}

test('the trials: votes that are not enough, and changes that hide in a release', async () => {
  const c = await council(), { K, T } = c, trusted = await readRecord(c.first), next = { number: 2, previous: c.first.id, issued: T }, week = { ...next, effective: T + 7 * DAY }, month = { ...next, effective: T + 30 * DAY };
  const says = async (p, signers, o = {}) => { const r = await readRecord(await c.make(p, signers)); return !!r && (await follows(r, trusted, { founder: c.founder.key, now: p.effective, ...o })).ok; };
  assert.ok((await follows(trusted, null, { founder: c.founder.key, now: T })).ok);
  assert.ok(!(await says({ action: 'release', ...week }, [c.founder])), 'the founder alone');
  assert.ok(!(await says({ action: 'release', ...week }, [c.seats[0].k, c.seats[0].k, c.seats[0].k])), 'one key three times');
  assert.ok(!(await says({ action: 'release', ...week }, K(c.seats).slice(0, 2))));
  assert.ok(await says({ action: 'release', ...week }, K(c.seats).slice(2)), 'also when two seats are away');
  assert.ok(!(await says({ action: 'release', ...week, effective: T + 7 * DAY - 1 }, K(c.seats))), 'the notice is too short');
  assert.ok(!(await says({ action: 'release', ...week }, K(c.seats), { seen: T + 1 })), 'the notice counts from the first time it was seen');
  assert.ok(!(await says({ action: 'release', ...week }, K(c.guards))));
  const fresh = { seat: 's9', role: 'player', k: await newKey() }, changed = c.open([...c.seats.slice(0, 4), fresh]);
  assert.ok(!(await says({ action: 'release', ...week, council: changed }, [...K(c.seats), fresh.k])), 'a roster change inside a release');
  assert.ok(!(await says({ action: 'governance', ...month, council: changed }, [...K(c.seats).slice(0, 3), fresh.k])), 'three votes');
  assert.ok(!(await says({ action: 'governance', ...month, council: changed }, K(c.seats).slice(0, 4))), 'nobody new accepted');
  assert.ok(await says({ action: 'governance', ...month, council: changed }, [...K(c.seats).slice(0, 4), fresh.k]));
  const guard = { seat: 'g9', role: 'guardian', k: await newKey() }, guards = c.open([...c.guards.slice(0, 2), guard]);
  assert.ok(!(await says({ action: 'governance', ...month, recovery: guards }, [...K(c.seats), guard.k])));
  assert.ok(await says({ action: 'governance', ...month, recovery: guards }, [...K(c.seats), guard.k, ...K(c.guards).slice(0, 2)]));
  for (const wrong of [{ files: {} }, { files: { '../x': random() } }, { files: { 'a.md': random(), 'A.md': random() } }, { council: [...c.open(c.seats).slice(0, 4), c.open(c.seats)[0]] }, { extra: 1 }, { action: 'vote' }, { number: 0 }])
    assert.equal(await readRecord(await c.make({ action: 'release', ...week, ...wrong }, K(c.seats))), null, JSON.stringify(wrong));
  assert.ok(!(await says({ action: 'release', ...week, number: 3 }, K(c.seats))), 'a gap');
});

test('an old key never votes or comes back', async () => {
  const c = await council(), { K, T } = c, fresh = { seat: 's4', role: 'player', k: await newKey() }, council5 = [...c.seats.slice(0, 4), fresh];
  const change = await c.make({ action: 'governance', number: 2, previous: c.first.id, issued: T, effective: T + 30 * DAY, council: c.open(council5) }, [...K(c.seats).slice(0, 4), fresh.k]);
  const T2 = T + 30 * DAY, o = { founder: c.founder.key, now: T2 + 30 * DAY };
  const vote = (signers, council = c.open(council5), action = 'release', days = 7) => c.make({ action, number: 3, previous: change.id, issued: T2, effective: T2 + days * DAY, council }, signers);
  const old = c.seats[4].k;
  assert.equal((await history([c.first, change, await vote([...K(c.seats).slice(0, 2), old])], o)).trusted.id, change.id);
  assert.notEqual((await history([c.first, change, await vote([...K(c.seats).slice(0, 2), fresh.k])], o)).trusted.id, change.id);
  assert.equal((await history([c.first, change, await vote([...K(c.seats)], c.open(c.seats), 'governance', 30)], o)).trusted.id, change.id);
});
