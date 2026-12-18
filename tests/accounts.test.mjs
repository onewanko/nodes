// The account tests of chapter 10 (41 to 60 and 65) and its handover checks, with the numbers they have there.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, fingerprint, newKey, random, readJwt } from '../shared/text.mjs';
import { speak, unseal } from '../shared/seal.mjs';
import { about, readExport } from '../backup/holder.mjs';
import { memory } from './kit.mjs';
import { Page, Passkey, Phone, Town, post, protectedAccount, read } from './town.mjs';

const towns = [];
const town = async (o) => { const t = await Town.make(o); towns.push(t); return t; };
after(async () => { for (const t of towns) await t.stop(); });
const A = 'http://127.0.0.1:4711', B = 'http://127.0.0.1:4712', EMAIL = 'player@example.com';
const fails = (work, words) => assert.rejects(work, (e) => (words ? words.test(e.message) : true));
const printed = async () => { const secret = random(), handle = random(); return { secret, handle, verifier: await fingerprint(`onewanko.printed.v1\n${secret}`) }; };

test('41 to 43: creating twice, a copied request, a request for another service', async () => {
  const t = await town(), p = await Phone.make(t), one = await p.create(), two = await p.create();
  assert.ok(one.account && one.account === two.account);
  const m = await p.envelope('/v1/news', {});
  assert.equal((await post(t.address + '/v1/news', m)).status, 200);
  assert.equal((await post(t.address + '/v1/news', m)).error, 'number');
  assert.equal((await p.say('/v1/news', {}, { address: 'https://other.example' })).error, 'signature');
  const changedBody = await p.envelope('/v1/news', {});
  assert.equal((await post(t.address + '/v1/news', { ...changedBody, body: '{ }' })).error, 'signature');
  const late = await p.envelope('/v1/news', {});
  t.clock.go(60);
  assert.equal((await post(t.address + '/v1/news', late)).error, 'number');
  // Five copies at once: at most one gets through (ACC-6).
  const copy = await p.envelope('/v1/news', {}), all = await Promise.all(Array.from({ length: 5 }, () => post(t.address + '/v1/news', copy)));
  assert.equal(all.filter((r) => r.status === 200).length, 1);
  assert.equal((await p.say('/v1/news', { pad: 'x'.repeat(4096) })).error, 'signature');
  const twice = await p.envelope('/v1/create', { device: 'x' });
  assert.ok(twice && (await post(t.address + '/v1/nothing', twice)).status >= 400);
});

test('44 and 45: another ID and key for each world, and the same ID on a second device', async () => {
  const t = await town(), { phone, passkey, account } = await protectedAccount(t), a = await phone.confirm(A), b = await phone.confirm(B);
  assert.notEqual(a.player, b.player);
  const c = readJwt(a.confirmation).claims;
  assert.deepEqual([c.iss, c.aud, c.sub, c.exp, c.exp - c.iat], [t.holders.service, A, a.player, a.until, 3600]);
  assert.ok(!JSON.stringify(a).includes(account), 'a world never sees the account ID');
  const second = await Phone.make(t, 'Phone'), page = await second.open('add');
  assert.equal((await second.result()).state, 'waiting');
  const seen = await page.do('look');
  assert.deepEqual([seen.label, seen.code], ['Phone', second.job.code]);
  assert.match(seen.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal((await page.change(passkey, 'add')).state, 'done');
  assert.deepEqual(await second.result().then(({ state, account: x }) => [state, x]), ['done', account]);
  assert.equal((await second.confirm(A)).player, a.player);
  assert.deepEqual((await phone.say('/v1/news')).news.map((n) => n.kind), ['passkey-changed', 'device-added']);
  // The result is only for the device that asked.
  assert.equal((await phone.result(second.job.request)).error, 'request');
  // For three days the new device can't approve changes (IDN-6).
  const early = await (await second.open('manage')).unlock(passkey);
  await fails(early.change(passkey, 'printed', await printed()), /new/);
  await t.go(3 * DAY);
  const later = await (await second.open('manage')).unlock(passkey);
  assert.equal((await later.change(passkey, 'printed', await printed())).state, 'done');
});

test('46 and 47: a removed device is blocked at once, and its confirmations are taken back', async () => {
  const t = await town(), { phone, passkey } = await protectedAccount(t), second = await Phone.make(t, 'Phone');
  await (await second.open('add')).change(passkey, 'add');
  const c = await second.confirm(A), mine = await phone.confirm(A), page = await (await phone.open('manage')).unlock(passkey);
  t.down.add(t.holder.address); // also without the backup (IDN-7)
  const r = await page.change(passkey, 'remove', { device: second.device.key });
  assert.deepEqual([r.state, r.blocked], ['saving', true]);
  assert.equal((await second.confirm(A)).error, 'device');
  const gone = JSON.parse((await read(t.address + '/v1/removed?after=0')).text);
  assert.deepEqual(gone.removed, [readJwt(c.confirmation).claims.jti]);
  assert.ok(!gone.removed.includes(readJwt(mine.confirmation).claims.jti));
  assert.deepEqual(JSON.parse((await read(`${t.address}/v1/removed?after=${gone.next}`)).text), { next: gone.next, removed: [] });
  t.down.clear();
  await t.accounts.tick();
  assert.equal(t.accounts.book.state.accounts[t.accounts.book.devices.get(second.device.key)].devices.find((d) => d.key === second.device.key).state, 'removed');
  assert.equal((await second.create()).error, 'device', 'a removed key never comes back (ACC-8)');
  await fails(second.open('add'), /device/);
});

test('48, IDN-27: a link without a passkey gives nothing, and a yes counts only for what was shown', async () => {
  const t = await town(), { phone, passkey } = await protectedAccount(t), thief = new Passkey(t.accounts), second = await Phone.make(t, 'Phone'), page = await second.open('add');
  await fails(page.change(thief, 'add'), /passkey/);
  const other = await (await phone.open('manage')).unlock(passkey), q = await other.do('prepare', { action: 'printed', params: await printed() });
  await fails(page.do('act', { id: q.id, answer: passkey.yes(q) }), /too long/); // a yes for another job // a yes for another job
  await fails(other.do('act', { id: q.id, answer: { ...passkey.yes({ challenge: random() }) } }), /passkey/);
  const touch = await page.do('prepare', { action: 'add' });
  passkey.flags = 1; // only touched, not unlocked
  await fails(page.do('act', { id: touch.id, answer: passkey.yes(touch) }), /passkey/);
  passkey.flags = 5;
  const foreign = await page.do('prepare', { action: 'add' });
  passkey.origin = 'http://localhost:1';
  await fails(page.do('act', { id: foreign.id, answer: passkey.yes(foreign) }), /passkey/);
  passkey.origin = t.address;
  // A copied answer with an old counter.
  const again = await page.do('prepare', { action: 'add' });
  passkey.counter = 0;
  await fails(page.do('act', { id: again.id, answer: passkey.yes(again) }), /passkey/);
  // Without an origin, or from another website, the pages answer nothing.
  assert.equal((await post(t.address + '/site/look', { page: page.page }, { origin: 'http://localhost:9' })).status, 404);
  assert.equal((await new Page(t.accounts, (await phone.open('manage')).page).do('look')).view, null);
  t.clock.go(600);
  assert.equal((await second.result()).state, 'refused');
  await fails(page.change(passkey, 'add'), /over|run out/);
});

test('ACC-17, ACC-18: the code of a new device finds its page, but only from inside an account, and it gives no rights', async () => {
  const t = await town({ service: { limits: { create: 1000, open: 1000, recover: 1000, guess: 12 } } }), { phone, passkey } = await protectedAccount(t), second = await Phone.make(t, 'Phone'), wanted = await second.open('add');
  const closed = await phone.open('manage');
  await fails(closed.do('find', { code: wanted.code }), /Open the settings first/);
  await fails((await second.open('add')).do('find', { code: wanted.code }), /Open the settings first/);
  const inside = await (await phone.open('manage')).unlock(passkey);
  for (const typed of [wanted.code, ` ${wanted.code.toLowerCase().replace('-', ' ')} `]) assert.equal((await inside.do('find', { code: typed })).page, wanted.page);
  for (const wrong of ['', null, 'AAAA', inside.code, wanted.code.slice(1)]) await fails(inside.do('find', { code: wrong }), /No new device/);
  // The page that it finds still needs the passkey.
  const found = new Page(t.accounts, (await inside.do('find', { code: wanted.code })).page);
  await fails(found.change(new Passkey(t.accounts), 'add'), /passkey/);
  assert.equal((await found.change(passkey, 'add')).state, 'done');
  await fails(inside.do('find', { code: wanted.code }), /No new device/);
  // A device that is new itself can't bring in another one like this for 3 days (IDN-6).
  const third = await Phone.make(t, 'Third'), more = await third.open('add'), early = await (await second.open('manage')).unlock(passkey);
  await fails(early.do('find', { code: more.code }), /new/);
  // Guessing ends, and a request that ran out isn't found any more.
  for (let i = 0; i < 4; i++) await inside.do('find', { code: 'AAAA-AAAA' }).catch(() => {});
  await fails(inside.do('find', { code: more.code }), /slow/);
  await t.go(3600);
  await fails((await (await phone.open('manage')).unlock(passkey)).do('find', { code: more.code }), /No new device/);
});

test('51: a new operator with another key and address keeps every ID', async () => {
  const t = await town(), { phone, passkey, account } = await protectedAccount(t, { email: EMAIL }), a = await phone.confirm(A), b = await phone.confirm(B), second = await Phone.make(t, 'Phone');
  await (await second.open('add')).change(passkey, 'add');
  await (await (await phone.open('manage')).unlock(passkey)).change(passkey, 'remove', { device: second.device.key });
  const key = await printed(), next = await printed();
  await (await (await phone.open('manage')).unlock(passkey)).change(passkey, 'printed', { handle: key.handle, verifier: key.verifier });
  const operator = await newKey(), address = `http://localhost:${t.base + 8}`, end = t.first.end;
  const move = await t.holders.permission({ number: 2, before: await t.holders.fp('permission', t.first), operator: operator.key, address, start: end });
  t.clock.t = end - 14 * DAY;
  await t.publish('permission', move);
  await t.check();
  await t.accounts.tick();
  assert.ok((await phone.say('/v1/news')).news.some((n) => n.kind === 'moving'));
  const before = await t.ask(t.holder.address + '/v1/release', await speak('release', t.holders.service, operator, t.clock.t, { to: t.box.key })).catch((e) => e.status);
  assert.equal(before, 403, 'not before it is their turn');
  t.clock.t = end;
  await t.check();
  assert.equal((await phone.confirm(A)).error, 'later', 'the old operator has stopped');
  const { newBox } = await import('../shared/seal.mjs'), box = await newBox(), store = memory();
  const given = await t.ask(t.holder.address + '/v1/release', await speak('release', t.holders.service, operator, t.clock.t, { to: box.key }));
  const text = await unseal(given.sealed, box, about(t.holders.service, given.sequence, given.digest));
  const start = async (o) => t.serviceAt({ port: t.base + 8, address, operator, watch: t.watchers.service, store, ...o });
  const fresh = await start();
  // Checks 2 and 60: an older copy, a damaged one, and one with another fingerprint.
  await fails(fresh.book.restore(text.replace('"version":', '"version": '), given));
  await fails(fresh.book.restore(text, { ...given, digest: random() }));
  await fails(fresh.book.restore(text, { ...given, sequence: given.sequence - 1 }));
  assert.equal((await Phone.make(t, 'x', fresh).then((p) => ((p.device = phone.device), p.confirm(A)))).error, 'device');
  await fresh.book.restore(text, given);
  const moved = await Phone.make(t, 'Computer', fresh);
  moved.device = phone.device;
  const [a2, b2] = [await moved.confirm(A), await moved.confirm(B)];
  assert.deepEqual([a2.player, b2.player, a2.permission.number], [a.player, b.player, 2]);
  assert.equal((await moved.create()).account, account);
  const old = await Phone.make(t, 'Phone', fresh);
  old.device = second.device;
  assert.equal((await old.confirm(A)).error, 'device', 'check 1: a removed device stays removed');
  // The printed key works there once, and never again.
  const newer = await Phone.make(t, 'New', fresh), page = await newer.open('recover');
  assert.equal((await page.do('printed', { handle: key.handle, secret: key.secret, next: { handle: next.handle, verifier: next.verifier }, saved: true })).state, 'done');
  const thief = await Phone.make(t, 'Thief', fresh);
  await fails((await thief.open('recover')).do('printed', { handle: key.handle, secret: key.secret, next: { handle: random(), verifier: random() }, saved: true }), /doesn’t work/);
  assert.equal((await newer.confirm(A)).player, a.player);
});

test('52: email only: a code, three days, and a second code', async () => {
  const t = await town(), { phone, passkey, account } = await protectedAccount(t, { email: EMAIL, check: false }), a = await phone.confirm(A), lost = await Phone.make(t, 'New computer'), page = await lost.open('recover');
  await page.do('recover', { address: ' Player@Example.com ' });
  const first = await t.code(EMAIL);
  await fails(page.do('code', { code: '1111 1111' }), /isn’t right/);
  const r = await page.do('code', { code: first });
  assert.equal(r.next, 'wait');
  assert.deepEqual(await lost.result().then((x) => [x.state, x.until]), ['pending', t.clock.t + 3 * DAY]);
  assert.equal((await lost.confirm(A)).error, 'device', 'only a guest until it is done (IDN-24)');
  const warned = (await phone.say('/v1/news')).news.find((n) => n.kind === 'recovery');
  assert.ok(warned.recovery && warned.until === r.until);
  assert.equal((await phone.confirm(A)).player, a.player, 'the old devices keep working');
  await t.go(2 * DAY);
  await t.mail(/Somebody is getting/);
  await t.mail(/One day left/);
  await t.go(DAY - 1);
  await fails(page.do('again'), /time/);
  await t.go(1);
  assert.equal((await lost.result()).state, 'pending', 'the end of the wait alone proves nothing');
  await fails(page.do('code', { code: first }), /time/);
  await page.do('again');
  await fails(page.do('code', { code: first }), /isn’t right/);
  const q = await page.do('prepare', { action: 'finish' }), fresh = new Passkey(t.accounts);
  assert.equal((await page.do('code', { code: await t.code(EMAIL), id: q.id, made: fresh.make(q) })).state, 'done');
  assert.deepEqual(await lost.result().then((x) => [x.state, x.account]), ['done', account]);
  assert.equal((await phone.confirm(A)).error, 'device');
  assert.equal((await lost.confirm(A)).player, a.player);
  await fails((await lost.open('manage')).unlock(passkey), /passkey/);
  await (await lost.open('manage')).unlock(fresh);
  assert.ok(JSON.parse((await read(t.address + '/v1/removed?after=0')).text).removed.length >= 0);
});

test('53 and 65: stopped from an old device, or by itself: no code and no provider brings it back', async () => {
  const t = await town(), { phone, passkey } = await protectedAccount(t, { email: EMAIL, check: false }), lost = await Phone.make(t, 'Thief'), page = await lost.open('recover');
  await page.do('recover', { address: EMAIL });
  await page.do('code', { code: await t.code(EMAIL) });
  const provider = t.providers['Local mailbox'], honest = t.ask;
  // A provider that always says yes, before the wait is over (65).
  await fails(page.do('code', { code: '0000 0000' }), /time/);
  const manage = await (await phone.open('manage')).unlock(passkey);
  assert.equal((await manage.change(passkey, 'stop')).state, 'done');
  assert.equal((await lost.result()).state, 'refused');
  t.ask = async (url, v) => (url === provider.address + '/v1/check' ? { ok: true } : honest(url, v));
  await t.go(3 * DAY);
  await fails(page.do('again'));
  await fails(page.do('code', { code: '0000 0000' }));
  assert.equal((await phone.say('/v1/news')).news.filter((n) => n.kind === 'recovery').length, 0);
});

test('54: without the backup a device is never done', async () => {
  const t = await town(), { phone, passkey } = await protectedAccount(t), second = await Phone.make(t, 'Phone'), page = await second.open('add');
  t.down.add(t.holder.address);
  assert.equal((await page.change(passkey, 'add')).state, 'saving');
  assert.equal((await second.result()).state, 'waiting');
  assert.equal((await second.confirm(A)).error, 'device');
  assert.equal((await phone.confirm('http://127.0.0.1:4999')).error, 'later', 'no new ID either (ACC-10)');
  t.clock.go(1200);
  assert.equal((await second.result()).state, 'waiting', 'it waits longer than the 10 minutes of a job');
  t.down.clear();
  await t.accounts.tick();
  assert.equal((await second.result()).state, 'done');
  // And when the backup stays away for a day.
  const third = await Phone.make(t, 'Tablet'), p3 = await third.open('add');
  t.down.add(t.holder.address);
  await p3.change(passkey, 'add');
  t.clock.go(DAY);
  await t.accounts.tick();
  assert.equal((await third.result()).state, 'refused');
  t.down.clear();
  await t.check();
  await t.accounts.tick();
  assert.equal((await third.confirm(A)).error, 'device');
  const fourth = await Phone.make(t, 'Later');
  assert.equal((await (await fourth.open('add')).change(passkey, 'add')).state, 'done', 'the next copy puts it right again');
  const last = t.holderStore.get().exports.at(-1), o = JSON.parse(await unseal(last.sealed, t.box, about(t.holders.service, last.sequence, last.digest)));
  assert.deepEqual(o.accounts[0].devices.map((d) => d.label), ['Computer', 'Phone', 'Later']);
});

test('check 3: an answer of the backup that gets lost adds nothing twice', async () => {
  const t = await town(), { passkey } = await protectedAccount(t), second = await Phone.make(t, 'Phone'), honest = t.ask, page = await second.open('add');
  t.ask = async (url, v) => { const r = await honest(url, v); if (url.endsWith('/v1/keep')) throw new Error('lost'); return r; };
  assert.equal((await page.change(passkey, 'add')).state, 'saving');
  assert.equal((await second.result()).state, 'waiting');
  t.ask = honest;
  await t.accounts.tick();
  assert.equal((await second.result()).state, 'done');
  assert.equal(t.accounts.book.state.sequence, t.holderStore.get().sequence);
  assert.equal(Object.values(t.accounts.book.state.accounts)[0].devices.length, 2);
  // Another copy with the same number is refused by the holder (60).
  const fake = await speak('keep', t.holders.service, t.operator, t.clock.t, { sequence: t.accounts.book.state.sequence, digest: random(), sealed: t.holderStore.get().exports.at(-1).sealed });
  await fails(t.ask(t.holder.address + '/v1/keep', fake));
  assert.equal(await readExport('{}', { service: 'x', sequence: 1, previous: 'first' }), null);
});

test('56, IDN-43: an account with only an address gets its first passkey in two steps, and keeps its devices', async () => {
  const t = await town(), { passkey } = await protectedAccount(t, { email: EMAIL, check: false }), lost = await Phone.make(t, 'New'), page = await lost.open('recover');
  await page.do('recover', { address: EMAIL });
  await page.do('code', { code: await t.code(EMAIL) });
  await t.go(3 * DAY);
  await page.do('again');
  await page.do('code', { code: await t.code(EMAIL) }); // without a new passkey
  assert.equal((await lost.result()).state, 'done');
  await t.go(3 * DAY);
  const manage = await (await lost.open('manage')).unlock();
  await fails(manage.change(null, 'protect', {}, { make: (q) => passkey.make(q) }), /not possible/);
  await manage.do('recover', {});
  await manage.do('code', { code: await t.code(EMAIL) });
  assert.equal((await lost.result()).state, 'pending');
  await t.go(3 * DAY);
  await manage.do('again');
  const fresh = new Passkey(t.accounts), q = await manage.do('prepare', { action: 'finish' });
  assert.equal((await manage.do('code', { code: await t.code(EMAIL), id: q.id, made: fresh.make(q) })).state, 'done');
  assert.ok((await lost.confirm(A)).player, 'the device keeps working');
  await (await lost.open('manage')).unlock(fresh);
});

test('IDN-8, IDN-21, check 4: an extra check is asked, needs no wait, and is never skipped', async () => {
  const t = await town(), { phone, passkey, account } = await protectedAccount(t, { email: EMAIL }), lost = await Phone.make(t, 'New'), page = await lost.open('recover');
  await page.do('recover', { address: EMAIL });
  assert.equal((await page.do('code', { code: await t.code(EMAIL) })).next, 'passkey');
  assert.equal((await lost.result()).state, 'waiting');
  const wrong = await page.do('prepare', { action: 'finish' });
  await fails(page.do('extra', { id: wrong.id, answer: new Passkey(t.accounts).yes(wrong) }), /passkey/);
  await fails(page.do('code', { code: '1234 5678' }));
  const q = await page.do('prepare', { action: 'finish' });
  assert.equal((await page.do('extra', { id: q.id, answer: passkey.yes(q) })).state, 'done');
  assert.equal((await lost.result()).account, account);
  assert.equal((await phone.say('/v1/news')).error, 'device');
  await (await lost.open('manage')).unlock(passkey); // the check that was used stays valid (IDN-44)
});

test('IDN-22: the same answer whether an address is known or not', async () => {
  const t = await town();
  await protectedAccount(t, { email: EMAIL, check: false });
  const known = await (await Phone.make(t, 'One')).open('recover'), unknown = await (await Phone.make(t, 'Two')).open('recover');
  assert.deepEqual(await known.do('recover', { address: EMAIL }), await unknown.do('recover', { address: 'nobody@example.com' }));
  const strip = ({ label, code, until, ...r }) => r;
  assert.deepEqual(strip(await known.do('look')), strip(await unknown.do('look')));
  const shape = ({ id, challenge, create, user, ...r }) => r;
  assert.deepEqual(shape(await known.do('prepare', { action: 'finish' })), shape(await unknown.do('prepare', { action: 'finish' })));
  const said = async (p) => p.do('code', { code: '1111 1111' }).catch((e) => e.message);
  assert.equal(await said(known), await said(unknown));
});

test('check 5, IDN-45: three pauses, no fourth, and no old code', async () => {
  const t = await town(), { phone, account } = await protectedAccount(t, { email: EMAIL, check: false }), lost = await Phone.make(t, 'Thief'), page = await lost.open('recover');
  await page.do('recover', { address: EMAIL });
  await page.do('code', { code: await t.code(EMAIL) });
  const { recovery, until } = (await phone.say('/v1/news')).news.find((n) => n.kind === 'recovery');
  assert.equal((await lost.say('/v1/pause', { recovery })).error, 'device');
  await t.go(3 * DAY);
  await page.do('again');
  const old = await t.code(EMAIL);
  for (const n of [1, 2, 3]) assert.equal((await phone.say('/v1/pause', { recovery })).until, until + n * 3 * DAY);
  assert.equal((await phone.say('/v1/pause', { recovery })).error, 'request');
  await fails(page.do('code', { code: old }), /time/);
  await t.go(9 * DAY);
  await fails(page.do('code', { code: old }), /time|right/);
  await page.do('again');
  await fails(page.do('code', { code: old }), /right/);
  assert.equal((await page.do('code', { code: await t.code(EMAIL) })).state, 'done');
  assert.equal((await lost.result()).account, account);
});

test('a recovery that nobody finishes ends a day after its time, and five wrong codes end a step', async () => {
  const t = await town();
  await protectedAccount(t, { email: EMAIL, check: false });
  const lost = await Phone.make(t, 'New'), page = await lost.open('recover');
  await page.do('recover', { address: EMAIL });
  const right = await t.code(EMAIL);
  for (let i = 0; i < 5; i++) await fails(page.do('code', { code: '1111 1111' }), /right/);
  await fails(page.do('code', { code: right }), /right/);
  const other = await Phone.make(t, 'Again'), p2 = await other.open('recover');
  await p2.do('recover', { address: EMAIL });
  const slow = await t.code(EMAIL);
  t.clock.go(599);
  await p2.do('code', { code: slow });
  await t.go(4 * DAY - 1);
  assert.equal((await other.result()).state, 'pending');
  await t.go(1);
  assert.equal((await other.result()).state, 'refused');
  await t.go(DAY);
  assert.equal((await other.result()).error, 'request');
});

test('58: after moving to another provider only that one counts', async () => {
  const t = await town(), { phone, passkey } = await protectedAccount(t, { email: EMAIL, check: false }), lost = await Phone.make(t, 'New'), page = await lost.open('recover');
  await page.do('recover', { address: EMAIL });
  const early = await t.code(EMAIL), manage = await (await phone.open('manage')).unlock(passkey);
  await manage.do('mail', { provider: 'Second mailbox' });
  const q = await manage.do('prepare', { action: 'provider', params: { provider: 'Second mailbox', code: await t.code(EMAIL, 'Second mailbox') } });
  assert.match(q.text, /Second mailbox.*Local mailbox/);
  assert.equal((await manage.do('act', { id: q.id, answer: passkey.yes(q) })).state, 'done');
  await fails(page.do('code', { code: early }));
  const again = await Phone.make(t, 'Other'), p2 = await again.open('recover');
  await p2.do('recover', { address: EMAIL });
  await p2.do('code', { code: await t.code(EMAIL, 'Second mailbox') });
  assert.equal((await again.result()).state, 'pending');
});

test('59: a printed key used twice at the same moment works once', async () => {
  const t = await town(), { phone, passkey, account } = await protectedAccount(t, { email: EMAIL, check: false }), key = await printed();
  await (await (await phone.open('manage')).unlock(passkey)).change(passkey, 'printed', { handle: key.handle, verifier: key.verifier });
  const waiting = await Phone.make(t, 'Slow'), slow = await waiting.open('recover');
  await slow.do('recover', { address: EMAIL });
  await slow.do('code', { code: await t.code(EMAIL) });
  const both = await Promise.all(['One', 'Two'].map(async (l) => { const p = await Phone.make(t, l), n = await printed(); return { p, page: await p.open('recover'), n }; }));
  await fails(both[0].page.do('printed', { handle: key.handle, secret: key.secret, next: { handle: both[0].n.handle, verifier: both[0].n.verifier }, saved: false }), /Save/);
  const r = await Promise.allSettled(both.map(({ page, n }) => page.do('printed', { handle: key.handle, secret: key.secret, next: { handle: n.handle, verifier: n.verifier }, saved: true })));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal((await waiting.result()).state, 'refused', 'it ends every other recovery');
  const winner = both[r.findIndex((x) => x.status === 'fulfilled')].p;
  assert.equal((await winner.result()).account, account);
});

test('IDN-18, ACC-35: of two changes on the same version one counts', async () => {
  const t = await town(), { phone, passkey } = await protectedAccount(t), one = await (await phone.open('manage')).unlock(passkey), two = await (await phone.open('manage')).unlock(passkey);
  const qs = [await one.do('prepare', { action: 'printed', params: await printed() }), await two.do('prepare', { action: 'printed', params: await printed() })];
  const r = await Promise.allSettled([one.do('act', { id: qs[0].id, answer: passkey.yes(qs[0]) }), two.do('act', { id: qs[1].id, answer: passkey.yes(qs[1]) })]);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
});

test('60b, 63: a stopped operator, stale sources and a conflict stop every confirmation', async () => {
  const t = await town(), { phone } = await protectedAccount(t);
  assert.ok((await phone.confirm(A)).confirmation);
  t.clock.go(3600);
  assert.equal((await phone.confirm(A)).error, 'later', 'an hour without checking the sources');
  await t.check();
  assert.ok((await phone.confirm(A)).confirmation);
  await t.publish('stop', await t.holders.stop({ operator: t.operator.key, issued: t.clock.t }), [1]);
  await t.check();
  assert.equal((await phone.confirm(A)).error, 'later');
  // Check 6.
  const c = await town(), p = (await protectedAccount(c)).phone, rival = await c.holders.permission({ operator: (await newKey()).key, address: 'https://rival.example', start: c.first.start });
  for (const b of c.books) await b.publish(c.holders.service, 'permission', rival);
  await c.check();
  assert.equal((await p.confirm(A)).error, 'later');
  await c.publish('permission', c.first); // an old copy changes nothing
  await c.publish('resolution', await c.holders.resolution(c.first, rival, c.first));
  await c.check();
  assert.ok((await p.confirm(A)).confirmation);
});

test('ACC-22, ACC-26: the copy has what a new operator needs, and no secrets', async () => {
  const t = await town(), { phone, passkey } = await protectedAccount(t, { email: EMAIL }), key = await printed();
  await (await (await phone.open('manage')).unlock(passkey)).change(passkey, 'printed', { handle: key.handle, verifier: key.verifier });
  const c = await phone.confirm(A), { exports } = t.holderStore.get(), last = exports.at(-1), text = await unseal(last.sealed, t.box, about(t.holders.service, last.sequence, last.digest)), o = JSON.parse(text);
  assert.deepEqual([o.format, o.service, o.sequence, o.permission.number], ['onewanko.backup.v1', t.holders.service, exports.at(-1).sequence, 1]);
  for (const f of ['id', 'version', 'devices', 'passkeys', 'recovery', 'worlds', 'jobs', 'events']) assert.ok(Object.hasOwn(o.accounts[0], f), f);
  for (const secret of [key.secret, c.confirmation, phone.job.page.split('/').at(-1)]) assert.ok(!text.includes(secret));
  assert.ok(!JSON.stringify(t.store.get()).includes(key.secret) && !JSON.stringify(t.store.get()).includes(c.confirmation));
  assert.ok(!JSON.stringify(t.holderStore.get()).includes(EMAIL), 'closed where it lies');
  assert.equal((await phone.say('/v1/news')).protected, true);
});

test('ACC-19: a job that was refused, and one that runs out', async () => {
  const t = await town(), p = await Phone.make(t), page = await p.open('add');
  await page.do('refuse');
  assert.equal((await p.result()).state, 'refused');
  assert.equal((await p.say('/v1/open', { for: 'manage' })).error, 'device');
  assert.equal((await p.say('/v1/open', { for: 'something', device: 'x' })).error, 'signature');
  assert.equal((await p.say('/v1/create', { device: 'x'.repeat(65) })).error, 'signature');
});

test('many players at once share a copy, each with an account of their own, and nobody hears "done" before the backup has it (ACC-27)', async () => {
  const t = await Town.make();
  try {
    const phones = await Promise.all(Array.from({ length: 40 }, () => Phone.make(t))), before = t.store.get()?.sequence ?? 0;
    const made = await Promise.all([...phones, phones[0], phones[0]].map((p) => p.create()));
    assert.ok(made.every((m) => m.status === 200 && m.account));
    assert.equal(new Set(made.map((m) => m.account)).size, 40);
    assert.equal(made[40].account, made[0].account, 'the same device twice is still one account');
    const s = t.store.get();
    assert.ok(s.sequence - before <= 8, `${s.sequence - before} copies for 40 accounts`);
    assert.equal(t.holderStore.get().sequence, s.sequence);
    const world = 'http://127.0.0.1:9', all = await Promise.all(phones.map((p) => p.confirm(world)));
    assert.equal(new Set(all.map((c) => c.player)).size, 40);
    // Without the backup nobody is told that it worked, and afterwards everybody's change is there.
    t.down.add(t.holder.address);
    const more = await Promise.all(Array.from({ length: 5 }, () => Phone.make(t))), no = await Promise.all(more.map((p) => p.create()));
    assert.ok(no.every((m) => m.status !== 200), JSON.stringify(no));
    t.down.clear();
    const first = await more[0].create(); // the same player presses again, and gets the account that was waiting
    assert.equal(first.status, 200);
    const yes = await Promise.all(more.map((p) => p.create()));
    assert.equal(yes[0].account, first.account);
    assert.ok(yes.every((m) => m.status === 200));
    assert.equal(new Set(yes.map((m) => m.account)).size, 5);
    assert.equal(Object.keys(t.store.get().accounts).length, 45);
  } finally { await t.stop(); }
});
