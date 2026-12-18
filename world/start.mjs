// Starts one world. It listens only on this computer. Settings come from the environment, see README.md.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isAbsolute } from 'node:path';
import { request } from '../shared/net.mjs';
import { allSaved, fileStore, seconds } from '../shared/serve.mjs';
import { Services } from './accounts.mjs';
import { createWorld } from './node.mjs';

const env = process.env, PORT = Number(env.PORT ?? 4711), page = env.PAGE ?? 'lantern', data = env.DATA;
const memory = () => { let v; return { get: () => v, set: (x) => { v = x; } }; };
const keep = (name) => (data ? fileStore(`${data}/${name}.json`) : memory());
// The account services that the owner of this world chose: a list of pins, or the public file of the network on this computer.
const chosen = env.PINS ? JSON.parse(readFileSync(env.PINS, 'utf8')) : [], pins = Array.isArray(chosen) ? chosen : [chosen.service];
const local = env.LOCAL === '1' || env.TEST === '1';
// Online, parts of our own network on the same server are reached directly.
const inside = env.INSIDE ? JSON.parse(env.INSIDE) : null;
const read = (url) => request(url, { local, inside });
const services = pins.length ? await Services.open({ pins, read, stores: (s) => keep('service-' + s.slice(0, 12)), now: seconds, local }) : null;
await services?.tick();
const bans = keep('banned');
const list = (v) => (v ? v.split(',') : []);

await createWorld({
  ports: [PORT, ...(env.PORT2 ? [Number(env.PORT2)] : [])],
  origin: env.ORIGIN ?? 'http://127.0.0.1:' + PORT,
  about: { name: env.NAME ?? 'Lantern Meadow', description: env.ABOUT ?? 'Walk with a lantern at dusk, and light the stones.', creator: 'Onewanko', permissions: list(env.PERMISSIONS), ...(env.LISTS ? { lists: list(env.LISTS) } : {}), ...(env.COVER ? { cover: env.COVER } : {}), ...(env.WORLD_COLOR ? { color: env.WORLD_COLOR } : {}) },
  folder: isAbsolute(page) ? page : fileURLToPath(new URL('./' + page + '/', import.meta.url)),
  max: Number(env.MAX ?? 50), seconds: Number(env.SECONDS ?? 60), sourceLimit: Number(env.SOURCE_LIMIT ?? 0), guests: env.GUESTS !== '0', services, saves: keep('saves'),
  // The owner's own list: [{ "iss": "...", "sub": "..." }]. It counts only in this world (SEC-22).
  banned: (a) => !!a && (bans.get() ?? []).some((b) => b.iss === a.iss && b.sub === a.sub),
  cover: env.COVER_FILE ?? null, steer: { bridge: env.BRIDGE ?? '', bridges: env.BRIDGES ? JSON.parse(env.BRIDGES) : [] }, test: env.TEST === '1',
});
const leave = () => { setTimeout(() => process.exit(), 3000).unref(); allSaved().catch(() => {}).finally(() => process.exit()); };
process.on('disconnect', leave); // the starter is gone
process.on('SIGTERM', leave);
console.log('ready ' + (env.ORIGIN ?? 'http://127.0.0.1:' + PORT));
