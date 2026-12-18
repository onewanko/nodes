// One node, as one program of its own. `node role.mjs accounts`. Started by start.mjs, and stops together with it.
import { mkdirSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADDRESS, INSIDE, ONLINE, PORTS, folder, keyOf, local, readJson, runs } from './setup.mjs';
import { allSaved, fileStore, seconds as now } from './shared/serve.mjs';
import { ask, request } from './shared/net.mjs';
import { EVERY, Watch } from './shared/watch.mjs';

const role = process.argv[2], network = readJson('network.json'), near = { local, inside: INSIDE };
const read = (url) => request(url, near);
const keep = (name, file = name) => { const dir = fileURLToPath(folder(role)); mkdirSync(dir, { recursive: true }); return fileStore(join(dir, file + '.json')); };
const say = (port) => console.log('ready http://localhost:' + port);
const often = (seconds, work) => { let busy = false; setInterval(async () => { if (busy) return; busy = true; try { await work(); } catch (e) { console.error(`${role}: ${e.message}`); } busy = false; }, seconds * 1000); };

/** Tells the starter how many there are of something, for your own page. Never who. */
const tell = (get) => { let before = ''; const send = () => { const numbers = get(), text = JSON.stringify(numbers); if (text !== before) { before = text; process.send?.({ numbers }); } }; send(); setInterval(send, 5000); };

/** Every role looks at the sources itself, and never takes another role's word for it (ACC-40). */
async function watching(name = 'authority') {
  const w = await Watch.open({ pin: network.service, read, store: keep(name), now, local });
  await w.check();
  let last = now();
  // A clock that was put back may not stop the looking: then it looks at once.
  often(5, async () => { const t = now(), fresh = w.agreedAt !== null && t >= w.agreedAt && t - w.agreedAt < EVERY; if (t < last || t - last >= (fresh ? EVERY : 30)) { last = t; await w.check(); } });
  return w;
}

const ROLES = {
  async source(n) {
    const { createSource } = await import('./authority/source.mjs'), port = PORTS.sources[n - 1];
    await createSource({ port, services: [network.service], store: keep('history'), now, local, peers: network.service.sources, read });
    say(port);
  },
  /** The three holders. Each has its own key and its own view. Two of them renew the permission in time (IDN-34). */
  async holders() {
    const { Seat, agree } = await import('./authority/seat.mjs'), seats = [];
    for (let i = 1; i <= 3; i++) seats.push(new Seat({ me: await keyOf('holder-' + i), watch: await watching('view-' + i), now }));
    const send = async (record) => {
      const answers = await Promise.allSettled(network.service.sources.map((s) => ask(s + '/v1/submit', { service: network.service.service, type: 'permission', record }, near)));
      if (answers.filter((a) => a.status === 'fulfilled').length < 2) throw new Error('fewer than two sources took the permission');
      for (const s of seats) await s.watch.check();
    };
    // A permission with a wrong date can't be taken back, so nothing is signed while the clock is wrong.
    const clockIsRight = async () => { if (!ONLINE || ONLINE.clock === false) return true; const { offBy } = await import('./online/outside.mjs'), off = await offBy(ONLINE.clock); return off === null || Math.abs(off) <= 60; };
    while (!(await clockIsRight())) { console.error('holders: the clock of this server is wrong. Nothing is signed until it is right.'); await new Promise((r) => setTimeout(r, 60000)); }
    const [first] = seats, t = now();
    if (!first.watch.judge().chain.length) await send(await agree(seats, { transferKeys: network.service.keys, number: 1, before: 'first', operator: network.operator.key, address: network.operator.address, start: t, end: t + 14 * 86400 }));
    const renew = async () => { for (const s of seats) await s.watch.check(); const r = first.next(); if (r && (await clockIsRight())) await send(await agree(seats, r)); };
    await renew();
    often(3600, renew);
    tell(() => ({ until: first.watch.status(now()).current?.record.end ?? null }));
    console.log('ready');
  },
  async backup() {
    const { createHolder } = await import('./backup/holder.mjs');
    await createHolder({ port: PORTS.backup, me: await keyOf('backup'), box: readJson('backup/box.json'), watch: await watching(), store: keep('copies'), now });
    say(PORTS.backup);
  },
  async mail(n) {
    const { createProvider } = await import('./mail/provider.mjs'), port = PORTS.mail[n - 1];
    const send = ONLINE ? (await import('./mail/smtp.mjs')).mailer((await import('./online/deliver.mjs')).mailSettings()) : null;
    const p = await createProvider({ port, me: await keyOf('mail-' + n), watch: await watching(), store: keep('mailboxes'), now, name: Object.keys(network.providers)[n - 1], send });
    if (send) often(30, p.tick);
    say(port);
  },
  async accounts() {
    const { createAccounts } = await import('./accounts/service.mjs');
    const letters = keep('letters'), node = await createAccounts({
      port: PORTS.accounts, address: network.operator.address, operator: await keyOf('operator'), watch: await watching(), store: keep('accounts'), letters, now, holder: network.backup, providers: ONLINE && !ONLINE.email ? {} : network.providers,
      ask: (url, value) => ask(url, value, near), local, about: { note: network.service.note, mailbox: ONLINE ? null : Object.values(network.providers)[0].address },
    });
    often(20, () => node.tick());
    tell(() => { const all = Object.values(node.book.state.accounts); return { accounts: all.length, recoveries: all.filter((a) => a.recovery.pending).length, letters: (letters.get() ?? []).slice(-50) }; });
    say(PORTS.accounts);
  },
  async list() {
    const { createList } = await import('./list/node.mjs'), [{ origin, name }] = network.lists;
    const l = await createList({ port: PORTS.list, origin, name, runBy: ONLINE?.runBy ?? 'the owner of this computer', me: await keyOf('list'), store: keep('worlds'), now, local });
    often(300, () => l.tick());
    tell(() => { const all = Object.values(l.state.worlds), n = (s) => all.filter((w) => w.status === s).length; return { listed: n('listed'), waiting: n('pending'), worlds: all.filter((w) => w.status === 'listed' && w.entry).map((w) => w.entry.address), letters: l.state.letters.slice(-50) }; });
    say(PORTS.list);
  },
  /** The page for everyone. It gets the public numbers from the starter, and has no folder and no keys. */
  async network() {
    const { createNetworkPage } = await import('./network/node.mjs');
    const n = await createNetworkPage({ port: PORTS.network, host: new URL(ADDRESS.network).host, app: ADDRESS.app + '/', now });
    process.on('message', (m) => { if (m.open) n.tell(m.open); });
    say(PORTS.network);
  },
  /** The owner's page. The starter sends it what the other nodes say. */
  async overview() {
    const { createOverview } = await import('./overview/node.mjs'), { PARTS } = await import('./overview/parts.mjs');
    const { Alerts } = await import('./overview/alerts.mjs'), { sender } = await import('./online/deliver.mjs'), here = fileURLToPath(folder(role));
    const alerts = new Alerts({ store: keep('alerts'), now, send: sender(ONLINE, { local: process.env.ALERT_TEST === '1' }) }); // ALERT_TEST: a receiver on this computer
    const o = await createOverview({ port: PORTS.overview, parts: PARTS, store: keep('overview'), read, now, local, alerts, copies: !!ONLINE?.backups, space: () => { const d = statfsSync(here); return { free: d.bavail * d.bsize, total: d.blocks * d.bsize }; } });
    process.on('message', (m) => (m.always ? o.always(m.always) : m.id ? o.tell(m.id, m.news) : 0));
    process.send?.({ ready: true });
    if (ONLINE) {
      // One public address after the other, each about every two minutes, and the clock once an hour.
      const { door, endsSoon, offBy } = await import('./online/outside.mjs'), doors = ONLINE.alerts?.doors === false ? [] : [...new Set([...Object.entries(INSIDE).map(([a]) => a).filter((a) => !(runs('accounts') && (a === ONLINE.backup || a === ONLINE.mail.address))), ONLINE.docs, ...(ONLINE.game?.port ? [ONLINE.game.address, ONLINE.game.visitors] : [])].filter(Boolean))];
      let next = 0;
      if (doors.length) often(10, async () => { const a = doors[next++ % doors.length], d = await door(a); o.seen.door(a, { ...d, soon: endsSoon(d) }); });
      if (ONLINE.clock !== false) { const ticks = async () => o.seen.clock((await offBy(ONLINE.clock)) ?? 0); ticks(); often(3600, ticks); }
    }
    const look = () => o.round().then(() => process.send?.({ open: o.open() })).catch((e) => console.error(`overview: ${e.message}`));
    setTimeout(look, 1500);
    setInterval(look, 10000);
    say(PORTS.overview);
  },
};

const leave = () => { setTimeout(() => process.exit(), 3000).unref(); allSaved().catch(() => {}).finally(() => process.exit()); };
process.on('disconnect', leave); // the starter is gone
process.on('SIGTERM', leave);
const [, name, n] = /^([a-z]+)(?:-(\d))?$/.exec(role ?? '') ?? [];
if (!Object.hasOwn(ROLES, name ?? '')) throw new Error('which node?');
await ROLES[name](Number(n));
