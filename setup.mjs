// Makes everything that a network needs, once: keys for each role in a folder of its own, and the public part.
// With `online/online.json` the parts have the public addresses of that file. Without it they are on this computer only.
// Nothing here is ever printed, and `data/` never goes into Git.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PILOT, readOnline } from './online/settings.mjs';
import { identityOf } from './shared/authority.mjs';
import { loadKey, newKey, saveKey } from './shared/text.mjs';
import { newBox } from './shared/seal.mjs';

export const ONLINE = (() => { try { return readOnline(); } catch (e) { console.error(e.message); process.exit(1); } })(); // the owner reads this, so no list of technical lines
/** Are addresses on this computer allowed? Only in the test on one computer (WLD-7, MSG-62). */
export const local = !ONLINE;
const B = Number(process.env.BASE ?? 4700); // a test can run a second network beside the real one
/** The doors behind the addresses. They are always on this computer only. */
export const PORTS = { app: B, sources: [B + 1, B + 2, B + 3], accounts: B + 4, backup: B + 5, mail: [B + 6, B + 8], list: B + 7, overview: B + 9, network: B + 10, worlds: (ONLINE?.worlds ?? [0, 1]).map((_, i) => B + 11 + i) };
const at = (port) => 'http://localhost:' + port;
/** Where everybody finds the parts. The owner's page has no public address. */
export const ADDRESS = ONLINE
  ? { app: ONLINE.app, network: ONLINE.network, accounts: ONLINE.accounts, sources: ONLINE.sources, list: ONLINE.list.address, backup: ONLINE.backup, mail: [ONLINE.mail.address], worlds: ONLINE.worlds.map((w) => w.address), overview: at(PORTS.overview) }
  : { app: at(PORTS.app), network: at(PORTS.network), accounts: at(PORTS.accounts), sources: PORTS.sources.map(at), list: at(PORTS.list), backup: at(PORTS.backup), mail: PORTS.mail.map(at), worlds: PORTS.worlds.map((p) => 'http://127.0.0.1:' + p), overview: at(PORTS.overview) };
export const NOTE = 'This is a private test on one computer. One person runs the service, its backup, its three sources and its three holders, so nobody independent watches over it yet. Use it only for accounts that you can lose.';
const NAMES = ONLINE ? [ONLINE.mail.name] : ['Local mailbox', 'Second mailbox'];
const data = process.env.DATA_FOLDER ? pathToFileURL(process.env.DATA_FOLDER + '/') : new URL('./data/', import.meta.url);
const here = (path) => new URL('./' + path, data);
export const folder = (name) => here(name + '/');
export const readJson = (path) => JSON.parse(readFileSync(here(path), 'utf8'));
export const keyOf = async (name) => loadKey(readJson(name + '/key.json'));

/** Every part, as the starter calls it. `here` in the settings leaves parts to another server (IDN-28, IDN-37). */
export const ALL = ['overview', 'network', 'source-1', 'source-2', 'source-3', 'holders', 'backup', ...ADDRESS.mail.map((_, i) => `mail-${i + 1}`), 'list', 'accounts', ...PORTS.worlds.map((_, i) => `world-${i + 1}`), 'app'];
export const runs = (id) => ALL.includes(id) && (!ONLINE || ((!ONLINE.here || ONLINE.here.includes(id)) && !(id.startsWith('mail') && !ONLINE.email)));
/** Every part with a door: its name, its public address and its port. */
export const DOORS = [['app', ADDRESS.app, PORTS.app], ['network', ADDRESS.network, PORTS.network], ['accounts', ADDRESS.accounts, PORTS.accounts], ...ADDRESS.sources.map((a, i) => [`source-${i + 1}`, a, PORTS.sources[i]]), ['list', ADDRESS.list, PORTS.list], ['backup', ADDRESS.backup, PORTS.backup], ...ADDRESS.mail.map((a, i) => [`mail-${i + 1}`, a, PORTS.mail[i]]), ...ADDRESS.worlds.map((a, i) => [`world-${i + 1}`, a, PORTS.worlds[i]])];
/** Parts on this same server talk to each other directly, see `inside` in shared/net.mjs. Null in the test on one computer. */
export const INSIDE = ONLINE ? Object.fromEntries(DOORS.filter(([id]) => runs(id)).map(([, address, port]) => [address, 'http://127.0.0.1:' + port])) : null;

function write(path, value) {
  mkdirSync(new URL('./', here(path)), { recursive: true });
  writeFileSync(here(path + '.new'), JSON.stringify(value, null, 1), { mode: 0o600 });
  renameSync(here(path + '.new'), here(path));
}

/** The first start makes the network. Later starts find it again. The last file that is written says that it is whole. */
export async function setup() {
  if (existsSync(here('network.json'))) return same(readJson('network.json'));
  if (ONLINE?.here) throw new Error('This server runs only a few parts. Copy network.json and the folders of those parts from the first server.');
  if (existsSync(here('holder-1/key.json'))) throw new Error('data/ holds a network that was only half made. Move that folder away to begin again.');
  const keys = [];
  for (let i = 1; i <= 3; i++) {
    const k = await saveKey(await newKey(true));
    write(`holder-${i}/key.json`, k);
    write(`successor-${i}/key.json`, k); // the copy that a successor keeps somewhere else (IDN-48)
    keys.push(k.key);
  }
  keys.sort();
  const made = {};
  for (const name of ['operator', 'backup', ...NAMES.map((_, i) => `mail-${i + 1}`), 'list']) { const k = await saveKey(await newKey(true)); write(name + '/key.json', k); made[name] = k.key; }
  const box = await newBox();
  write('backup/box.json', box);
  const network = {
    made: new Date().toISOString(),
    service: { service: await identityOf(keys), keys, sources: ADDRESS.sources, name: ONLINE ? 'Onewanko accounts' : 'Onewanko test service', note: ONLINE ? ONLINE.note ?? PILOT : NOTE },
    operator: { key: made.operator, address: ADDRESS.accounts },
    backup: { address: ADDRESS.backup, key: made.backup, box: box.key },
    providers: Object.fromEntries(NAMES.map((name, i) => [name, { address: ADDRESS.mail[i], key: made[`mail-${i + 1}`] }])),
    lists: [{ origin: ADDRESS.list, key: made.list, name: ONLINE?.list.name ?? 'Worlds on this computer' }],
  };
  write('network.json', network);
  return network;
}

/** The addresses are part of what was signed and of every player's account. So they stay, as long as this folder is used. */
function same(network) {
  const was = [network.operator.address, ...network.service.sources, network.backup.address, network.lists[0].origin, ...Object.values(network.providers).map((p) => p.address)], is = [ADDRESS.accounts, ...ADDRESS.sources, ADDRESS.backup, ADDRESS.list, ...ADDRESS.mail];
  if (ONLINE || was.some((a) => a.startsWith('https:'))) {
    const other = was.filter((a) => !is.includes(a));
    if (other.length || was.length !== is.length) throw new Error(`This data folder belongs to a network with other addresses: ${other.join(', ')}.\nPut those back in the settings, or start with an empty data folder. A new folder is a new network: earlier accounts don't work there.`);
  }
  return network;
}
