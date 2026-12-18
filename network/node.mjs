// The public page of the network: which worlds are open, and whether everything works. Anyone may see it.
// It runs on its own and only knows what `open()` in overview/node.mjs gives it. So it can't show a letter or an address.
import { readFile } from 'node:fs/promises';
import { Problem, serve } from '../shared/serve.mjs';

const TYPES = { 'index.html': 'text/html; charset=utf-8', 'page.js': 'text/javascript', 'style.css': 'text/css', 'icon.svg': 'image/svg+xml' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** `host`: the name under which people find this page. `app`: where they can play. */
export async function createNetworkPage({ port, host = 'localhost:' + port, app, name = 'Onewanko', now }) {
  let news = null;
  const node = await serve(port, async ({ method, path, headers }) => {
    if (headers.host !== host) throw new Problem(404, { error: 'path' });
    if (method !== 'GET') throw new Problem(405, { error: 'method' });
    // Other pages may show the same numbers. There is nothing private in them.
    if (path === '/status.json') return { json: { ...(news ?? { time: null }), name, app, fresh: !!news && now() - news.time < 120 }, headers: { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=10' } };
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (!Object.hasOwn(TYPES, file)) throw new Problem(404, { error: 'path' });
    return { type: TYPES[file], text: await readFile(new URL('./page/' + file, import.meta.url), 'utf8'), headers: { 'content-security-policy': CSP } };
  });
  return { ...node, tell: (value) => { news = value; } };
}
