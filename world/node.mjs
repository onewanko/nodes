// A world with a server. The game is a folder of files; this is everything around it that the network needs.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import { OFTEN, addressOf, careful, isTooMuch, listen, sourceOf } from '../shared/serve.mjs';
import { strictJson } from '../shared/strict.mjs';
import { Entrance } from './entrance.mjs';
import { Places } from './places.mjs';
import { Sky } from './together.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.json': 'application/json' };
const json = (res, status, body, extra) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra }); res.end(JSON.stringify(body)); };

/**
 * `about`: name, description, creator, devices, age, permissions, cover, color, lists. `folder`: the game's files.
 * `services`: from `Services.open`, or null. `saves`: a store for the progress of players with an account (ACC-15).
 * `steer`: values that the game page gets. `test`: allows the questions that the guest checks ask.
 */
export async function createWorld({ ports, origin, about, folder, max = 50, seconds = 60, sourceLimit = 0, guests = true, services = null, saves, banned, cover = null, steer = {}, test = false, now }) {
  const places = new Places({ max, seconds, sourceLimit, stands: (a) => services.stands(a), banned, ...(now ? { now } : {}) });
  const world = { places, speaks: null, admitAfter: 0, guests, services, origin }, extra = {}, sky = new Sky(places);

  const description = () => ({
    devices: ['computer', 'phone'], age: 'everyone', permissions: [], ...about, protocol: ['0.6'], enter: origin.replace('http', 'ws') + '/enter',
    accepts: { guests, accounts: services?.ids ?? [] }, players: { now: places.visits.size, max: places.max },
  });
  async function body(req) {
    const parts = []; let size = 0;
    for await (const p of req) { size += p.length; if (size > 4096) throw new Error('too big'); parts.push(p); }
    return strictJson(Buffer.concat(parts).toString('utf8'));
  }
  /** Progress belongs to the service and the player's ID here, never to a key or a name (BRG-13). Guests keep nothing. */
  const shelf = (a) => `${a.iss} ${a.sub}`;

  async function answer(req, res) {
    const path = addressOf(req).pathname;
    if (path === '/bridge.json' && req.method === 'GET') return json(res, 200, description(), { 'access-control-allow-origin': '*' });
    // The page shows its ticket to its own server, so the server knows who this is (MSG-47).
    if ((path === '/me' || path === '/save') && req.method === 'POST') {
      const m = await body(req), visit = places.byTicket(m.ticket), a = visit?.account;
      if (!visit) return json(res, 403, { error: 'ticket' });
      if (path === '/save') {
        places.count.saves++;
        if (a && visit.arrived && m.save !== undefined) { const all = saves.get() ?? {}; all[shelf(a)] = m.save; saves.set(all); await saves.saved?.(); }
      }
      return json(res, 200, { name: visit.player.name, account: !!a, save: a ? saves.get()?.[shelf(a)] ?? null : null });
    }
    if (test && path === '/test/state') {
      places.tidy();
      const all = [...places.visits.values()], arrived = all.filter((v) => v.arrived).length;
      return json(res, 200, { places: all.length, reserved: all.length - arrived, arrived, ...places.count, players: all.map((v) => v.player.name) });
    }
    if (test && path === '/test/set' && req.method === 'POST') {
      const { forget, admitAfter, speaks, ...page } = await body(req);
      if (forget) for (const v of [...places.visits.values()]) { v.owner = null; places.close(v); }
      if (admitAfter !== undefined) world.admitAfter = admitAfter;
      if (speaks !== undefined) world.speaks = speaks;
      Object.assign(extra, page);
      return json(res, 200, {});
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'method' });
    if (path === '/visit.js') { res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-cache' }); return res.end(await readFile(new URL('./visit.js', import.meta.url))); }
    if (path === '/steer.js') { res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }); return res.end('window.steer=' + JSON.stringify({ ...steer, ...extra }).replaceAll('<', '\\u003c')); }
    if (path === '/cover.jpg' && cover) { res.writeHead(200, { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff' }); return res.end(await readFile(cover)); }
    const file = normalize(join(folder, path === '/' ? 'index.html' : decodeURIComponent(path)));
    if (!file.startsWith(folder.endsWith(sep) ? folder : folder + sep)) return json(res, 404, { error: 'not here' });
    const data = await readFile(file).catch(() => null);
    if (!data) return json(res, 404, { error: 'not here' });
    const headers = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' };
    if (extra.framing === false) headers['x-frame-options'] = 'DENY';
    res.writeHead(200, headers); res.end(data);
  }

  const servers = [];
  for (const port of ports) {
    const http = createServer(OFTEN, careful((req, res) => answer(req, res).catch((e) => { if (!res.headersSent) json(res, e.disk ? 503 : 400, { error: e.disk ? 'later' : 'request' }); else res.end(); })));
    // Over 65,536 bytes the connection closes without an answer (MSG-37). Every app may connect (MSG-3, APP-2).
    const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536, perMessageDeflate: false, skipUTF8Validation: true });
    sockets.on('connection', (socket, req) => new Entrance(socket, test && req.headers['x-test-source'] || sourceOf(req), world));
    // The game's own connection, for seeing each other. The protocol has nothing to say about it (VIS-10).
    const playing = new WebSocketServer({ noServer: true, maxPayload: 512, perMessageDeflate: false });
    playing.on('connection', (socket) => sky.join(socket));
    http.on('upgrade', (req, socket, head) => {
      // A connection can break at any moment, also before it is a WebSocket. Nobody else listens for that here.
      socket.on('error', () => socket.destroy());
      const path = addressOf(req)?.pathname, to = path === '/enter' ? sockets : path === '/play' ? playing : null;
      if (to && !isTooMuch(req)) to.handleUpgrade(req, socket, head, (ws) => to.emit('connection', ws, req)); else socket.destroy();
    });
    await listen(http, port);
    servers.push({ http, sockets, playing });
  }
  const timer = setInterval(() => places.tidy(), 100);
  let looking = null;
  const minute = services && setInterval(() => { looking ??= services.tick().catch(() => {}).finally(() => { looking = null; }); }, 1000);
  return {
    places, world, origin,
    async close() {
      clearInterval(timer); clearInterval(minute);
      for (const { http, sockets, playing } of servers) { for (const s of [...sockets.clients, ...playing.clients]) s.terminate(); await new Promise((done) => { http.close(done); http.closeAllConnections(); }); }
    },
  };
}
