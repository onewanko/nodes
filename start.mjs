// Starts the whole network: every node is a program of its own, with its own folder and keys in `data/`.
// Nothing listens outside this computer. With `online/online.json` our own web server stands in front, see online/README.md.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./', import.meta.url)), children = new Map();
let stopping = false;
/** Every node may finish what it is writing. Whoever takes longer than 5 seconds is stopped. */
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children.keys()) { if (c.connected) c.disconnect(); if (process.platform !== 'win32') c.kill(); }
  const end = performance.now() + 5000, look = setInterval(() => { if (performance.now() > end) for (const c of children.keys()) c.kill('SIGKILL'); if (!children.size || performance.now() > end + 1000) { clearInterval(look); process.exit(code); } }, 50);
}
process.on('SIGINT', () => stop());
process.on('disconnect', () => stop()); // started by a test that is gone
process.on('SIGTERM', () => stop());

const { ADDRESS, INSIDE, ONLINE, PORTS, folder, runs, setup } = await import('./setup.mjs').catch((e) => { console.error(e.message); process.exit(1); });
const { PATH, SECRETS, pageOf } = await import('./online/settings.mjs');
const { fence } = await import('./online/fence.mjs');
const { ask } = await import('./shared/net.mjs');

/** What every node said last. The owner's page hears it, also when it starts later than the others. */
const last = new Map();
let page = null, open = null, everyone = null;
const speak = (c, m) => { if (c?.connected) c.send(m, () => {}); };
function tell(id, news) { last.set(id, { ...last.get(id), ...news }); speak(page, { id, news }); }

const data = fileURLToPath(folder('')).replace(/[\\/]+$/, '') + sep;
/** See online/fence.mjs. In the test on one computer there is none. */
const closed = (name, more = [], own = [name]) => (ONLINE ? fence({ data, own, more: [PATH, ...more] }) : []);

/** A node that falls over starts again. It waits longer each time, at most a minute, and begins anew after ten good minutes. */
const waits = (n) => Math.min(60000, 1000 * 2 ** n), GOOD = 600000, SILENT = 60000;
function run(name, file, args = [], env = {}, flags = []) {
  let tries = 0, began = 0;
  const begin = () => new Promise((ok, no) => {
    const c = spawn(process.execPath, [...flags, '--import', './shared/pulse.mjs', file, ...args], { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
    began = performance.now();
    if (process.env.TEST_PIDS === '1') console.log(`pid ${name} ${c.pid}`);
    children.set(c, { name, heard: began });
    if (name === 'network') { everyone = c; if (open) speak(c, { open }); }
    c.on('error', () => {});
    c.on('message', (m) => {
      if (m?.pulse) { children.get(c).heard = performance.now(); if (process.connected) process.send({ name, pulse: m.pulse }, () => {}); }
      else if (m?.disk) tell(name, { disk: m.disk });
      else if (name === 'overview' && m?.ready) { page = c; speak(page, { always }); for (const [id, news] of last) speak(page, { id, news }); }
      else if (name === 'overview' && m?.open) { open = m.open; speak(everyone, { open }); }
      else if (m?.numbers) { if (name === 'holders' && m.numbers.until !== last.get(name)?.numbers?.until) soon(); tell(name, { numbers: m.numbers }); }
    });
    let out = '';
    c.stdout.on('data', (d) => { out = (out + d).slice(-4096); if (/^ready/m.test(out)) { out = ''; tell(name, { state: 'running' }); ok(); } });
    c.on('exit', (code, signal) => {
      children.delete(c);
      tell(name, { state: 'stopped' });
      no(new Error(`${name} stopped (${code ?? signal})`));
      if (stopping || (!started && !ONLINE)) return;
      if (performance.now() - began > GOOD) tries = 0;
      const wait = waits(tries++);
      console.error(`${name} stopped (${code ?? signal}). It starts again in ${wait / 1000} seconds.`);
      if (name === 'overview' && tries === 5) warn('The part that watches the others stops again and again.');
      setTimeout(() => { if (!stopping) begin().catch(() => {}); }, wait);
    });
  });
  return begin();
}
/** The overview tells what is wrong. Only when it falls over itself, the starter has to say so. */
async function warn(text) { try { const { sender } = await import('./online/deliver.mjs'); await sender(ONLINE, { local: process.env.ALERT_TEST === '1' })?.(text); } catch (e) { console.error(`an alert could not be sent: ${e.message}`); } }

// A node that runs but is stuck says nothing any more. When this program itself slept, nobody could be heard: then everybody gets new time.
let looked = performance.now();
setInterval(() => {
  const t = performance.now(), slept = t - looked > 20000;
  looked = t;
  for (const [c, x] of children) if (slept) x.heard = t; else if (t - x.heard > SILENT) { console.error(`${x.name} doesn't answer any more.`); x.heard = t; c.kill('SIGKILL'); }
}, 5000).unref();

// --- the daily copy ---

let soon = () => {};
async function copies() {
  const { newest } = await import('./online/backup.mjs');
  let made = newest()?.made ?? 0, failed = false, busy = false, next = 0;
  const say = () => tell('copies', { numbers: { made: made || null, failed } });
  const make = () => {
    if (busy || stopping) return;
    busy = true;
    const c = spawn(process.execPath, ['online/backup.mjs', 'make'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
    c.on('error', () => {});
    c.on('close', (code) => { busy = false; failed = code !== 0; if (!failed) made = newest()?.made ?? made; next = Date.now() + 3600000; say(); });
  };
  say();
  // At the chosen hour, or as soon as possible when the server was off at that hour.
  setInterval(() => { const age = Date.now() / 1000 - made; if (Date.now() >= next && ((age > 12 * 3600 && new Date().getUTCHours() === ONLINE.backups.hour) || age > 25 * 3600)) make(); }, 30000);
  // A permission is public at once. An older copy without it would lead to two different ones with the same number (IDN-36).
  soon = () => setTimeout(make, 20000);
}

let started = false;
const names = ONLINE ? ONLINE.worlds.map((w) => w.name) : ['Lantern Meadow', 'Cloud Sea'], always = ADDRESS.worlds.map((address, i) => ({ address, name: names[i], i })).filter(({ i }) => runs(`world-${i + 1}`)).map(({ address, name }) => ({ address, name }));

try {
  const network = await setup(), dir = (name) => fileURLToPath(folder(name));
  const net = fileURLToPath(folder('')) + 'network.json', list = network.lists[0].origin;
  /** The folders of other parts that a role may open too. */
  const ALSO = { holders: [1, 2, 3].map((n) => `${data}holder-${n}${sep}`), accounts: [`${data}operator${sep}`], overview: [join(SECRETS, 'alerts.json'), join(SECRETS, 'mail.json')], 'mail-1': [join(SECRETS, 'mail.json')] };
  // In the test on one computer a node that doesn't start stops everything, so that it is noticed. Online the others go on without it.
  const go = (work) => (ONLINE ? Promise.race([work.catch(() => {}), new Promise((r) => setTimeout(r, 20000))]) : work);
  const role = (name) => (runs(name) ? go(run(name, 'role.mjs', [name], {}, closed(name, ALSO[name], name === 'network' ? [] : [name]))) : null);
  if (ONLINE) Object.assign(process.env, { BEHIND_PROXY: '1', ONLINE_CHECKED: '1' });
  if (ONLINE?.backups?.key) await copies();
  await Promise.all([role('overview'), role('network')]);
  await Promise.all([1, 2, 3].map((n) => role('source-' + n)));
  await role('holders');
  await Promise.all(['backup', ...ADDRESS.mail.map((_, i) => `mail-${i + 1}`), 'list'].map(role));
  await role('accounts');

  let worlds;
  if (ONLINE) {
    const shared = { LOCAL: '', TEST: '', PINS: net, LISTS: list, INSIDE: JSON.stringify(INSIDE) };
    // Every world has a bridge to the others, and to the worlds in "bridges" of the settings: [{ "to": "https://…", "name": "…", "color": "#…" }].
    const doorsOf = (w) => [...ONLINE.worlds.filter((x) => x !== w).map((x) => ({ to: x.address, name: x.name, color: x.color ?? '#8fe0b0' })), ...(ONLINE.bridges ?? [])];
    worlds = ONLINE.worlds.map((w, i) => {
      const id = `world-${i + 1}`, folder = pageOf(w), cover = [join(folder, 'cover.jpg'), w.cover && join(root, 'world', 'covers', w.cover)].find((f) => f && existsSync(f));
      // One address may not fill a whole world, but a family or a class behind one address can play together (MSG-66).
      return runs(id) && go(run(id, 'world/start.mjs', [], { ...shared, PORT: PORTS.worlds[i], ORIGIN: w.address, PAGE: folder, NAME: w.name, ABOUT: w.about ?? w.name, MAX: w.max, SOURCE_LIMIT: w.perAddress ?? Math.max(4, Math.ceil(w.max / 3)), BRIDGES: JSON.stringify(doorsOf(w)), DATA: dir(id), ...(w.color ? { WORLD_COLOR: w.color } : {}), ...(cover ? { COVER: 'cover.jpg', COVER_FILE: cover } : {}) }, closed(id, [folder + sep])));
    });
  } else {
    const [meadow, sea] = ADDRESS.worlds, cloud = fileURLToPath(new URL('../server-connection-example/cloud-sea/world/page/', import.meta.url)), has = existsSync(cloud + 'index.html');
    const shared = { LOCAL: '1', TEST: '', PINS: net, LISTS: list };
    // Each of the two has a bridge to the other one, and to the worlds in world/neighbours.json.
    const neighbours = JSON.parse(readFileSync(new URL('world/neighbours.json', import.meta.url), 'utf8')), bridges = (to, name, color) => JSON.stringify([{ to, name, color }, ...neighbours]);
    worlds = [
      run('world-1', 'world/start.mjs', [], { ...shared, PORT: PORTS.worlds[0], ORIGIN: meadow, PAGE: 'lantern', NAME: 'Lantern Meadow', BRIDGES: bridges(sea, has ? 'Cloud Sea' : 'Second Meadow', '#ff9fc0'), DATA: dir('world-1'), WORLD_COLOR: '#27406a', COVER: 'cover.jpg', COVER_FILE: root + 'world/covers/lantern.jpg' }),
      run('world-2', 'world/start.mjs', [], { ...shared, PORT: PORTS.worlds[1], ORIGIN: sea, BRIDGES: bridges(meadow, 'Lantern Meadow', '#8fe0b0'), DATA: dir('world-2'), ...(has ? { PAGE: cloud, NAME: 'Cloud Sea', ABOUT: 'Fly between islands above the clouds.', WORLD_COLOR: '#b0607a', COVER: 'cover.jpg', COVER_FILE: root + 'world/covers/cloud-sea.jpg' } : { PAGE: 'lantern', NAME: 'Second Meadow' }) }),
    ];
  }
  await Promise.all(worlds);
  if (runs('app')) await go(run('app', 'app/start.mjs', [], { LOCAL: ONLINE ? '' : '1', TEST: '', NETWORK: net, PORT: PORTS.app }, closed('app', [], [])));
  // The owner of these worlds asks for a place on the list, as anybody could (LST-2). The list looks at them from outside, so online
  // that works only once the addresses and their certificates do. Then it is asked again, less often each time.
  const enlist = async ({ address }, wait = 60) => {
    const r = await ask(list + '/worlds/v1/submissions', { address }, { local: !ONLINE, inside: INSIDE, fine: [200, 202] }).catch(() => null);
    if (ONLINE && !stopping && r?.status !== 'listed') setTimeout(() => enlist({ address }, Math.min(3600, wait * 2)), wait * 1000);
  };
  for (const w of always) await enlist(w);
  started = true;
  console.log(`What is going on: ${ADDRESS.overview}/${ONLINE ? ' (only on the server itself)' : ''}\nFor everyone: ${ADDRESS.network}/\nready ${ADDRESS.app}/`);
} catch (e) {
  console.error(/EADDRINUSE/.test(String(e)) ? 'One of the doors is in use. Is the network already running?' : e.message);
  stop(1);
}
