// Gives the app to the browser. Only files, no other work: the app talks to the worlds, the service and the lists by itself.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OFTEN, addressOf, careful, listen } from '../shared/serve.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml' };
const WEB = ['index.html', 'style.css', 'main.js', 'crossing.js', 'visit.js', 'frame.js', 'world.js', 'clock.js', 'ticks.js', 'send.js', 'store.js', 'account.js', 'lists.js', 'panel.js', 'keys.js', 'sent.js', 'qr.js', 'parts.js', 'icon.svg'];
const SHARED = ['strict.mjs', 'text.mjs', 'authority.mjs', 'watch.mjs', 'entry.mjs', 'description.mjs', 'listing.mjs'];
const same = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' };

/** `local`: worlds, services and lists on this computer may be used. `service`: the account service's pin. `lists`: `[{ origin, key, name }]`. */
export async function createApp({ port, local = false, service = null, lists = [] }) {
  const here = local ? ' http://127.0.0.1:* ws://127.0.0.1:* http://localhost:* ws://localhost:*' : '';
  const server = createServer(OFTEN, careful(async (req, res) => {
    const url = addressOf(req), name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (name === 'frame') {
      // An empty page of the app around each game. It is the same for every world, so this server never hears which one a player opens (SEC-17).
      // The app adds to its policy that the game has to stay at its own address (frame.js, SEC-33).
      res.writeHead(200, { ...same, 'content-type': TYPES['.html'], 'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-src https:${local ? ' http://127.0.0.1:* http://localhost:*' : ''}; frame-ancestors 'self'` });
      return res.end('<!doctype html><meta charset="utf-8"><title>World</title><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block;overflow:hidden;background:#0b1020}</style><script src="/send.js"></script>');
    }
    if (name === 'config.js') { res.writeHead(200, { ...same, 'content-type': TYPES['.js'] }); return res.end(`export const TEST = ${local};\nexport const SERVICE = ${JSON.stringify(service)};\nexport const LISTS = ${JSON.stringify(lists)};\n`); }
    const file = WEB.includes(name) ? './web/' + name : SHARED.includes(name) ? '../shared/' + name : null;
    const data = file && (await readFile(new URL(file, import.meta.url)).catch(() => null));
    if (!data) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { ...same, 'content-type': TYPES[extname(name)], 'content-security-policy': `default-src 'self'; img-src 'self' blob:; connect-src https: wss:${here}; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` });
    res.end(data);
  }));
  await listen(server, port);
  return { server, close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env, port = Number(env.PORT ?? 4700), network = env.NETWORK && existsSync(env.NETWORK) ? JSON.parse(readFileSync(env.NETWORK, 'utf8')) : {};
  await createApp({ port, local: env.TEST === '1' || env.LOCAL === '1', service: network.service ?? null, lists: network.lists ?? [] });
  process.on('disconnect', () => process.exit()); // the starter is gone
  console.log('ready http://localhost:' + port + '/');
}
