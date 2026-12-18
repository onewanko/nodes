// The holders of the transfer keys look for themselves before they sign (IDN-34, IDN-37, IDN-41).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Seat, agree } from '../authority/seat.mjs';
import { Watch } from '../shared/watch.mjs';
import { DAY, newKey } from '../shared/text.mjs';
import { Clock, Holders, Papers, T0, memory } from './kit.mjs';

async function table() {
  const clock = new Clock(), h = await Holders.make(), operator = await newKey(), papers = new Papers(h.service), seats = [];
  const first = await h.permission({ operator: operator.key });
  papers.put([0, 1, 2], 'permission', first, T0);
  for (const me of h.keys) { const watch = await Watch.open({ pin: { ...h.pin, sources: papers.sources }, read: papers.read, store: memory(), now: clock.now }); await watch.check(); seats.push(new Seat({ me, watch, now: clock.now })); }
  const look = () => Promise.all(seats.map((s) => s.watch.check()));
  return { clock, h, papers, seats, first, look };
}

test('IDN-34: nothing to renew while there is time, and the next one follows the last one', async () => {
  const t = await table();
  assert.equal(t.seats[0].next(), null);
  t.clock.go(8 * DAY);
  await t.look();
  const signed = await agree(t.seats, t.seats[0].next());
  assert.equal(signed.number, 2);
  t.papers.put([0, 1, 2], 'permission', signed, t.clock.now());
  await t.look();
  assert.equal(t.seats[2].watch.status(t.clock.now()).current.number, 2);
});

test('IDN-37 and IDN-41: a holder refuses what does not fit', async () => {
  const t = await table();
  t.clock.go(8 * DAY);
  await t.look();
  const good = t.seats[0].next(), other = await newKey();
  for (const wrong of [{ number: 3 }, { before: 'first' }, { end: good.start + 15 * DAY }, { start: good.start - DAY }, { operator: other.key }, { operator: other.key, start: good.start + 5 * DAY, end: good.start + 15 * DAY }])
    await assert.rejects(t.seats[0].sign({ ...good, ...wrong }), /a holder refuses/, JSON.stringify(Object.keys(wrong)));
  await t.seats[0].sign({ ...good, operator: other.key, start: t.clock.now() + 14 * DAY, end: t.clock.now() + 28 * DAY });
  t.clock.go(2 * 3600);
  await assert.rejects(t.seats[0].sign(good), /not checked/);
});
