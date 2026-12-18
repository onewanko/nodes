// Opens a world of your own beside the network that runs: npm run world -- <folder> <port> "<name>" "<what it is>"
import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ONLINE, folder, readJson } from '../setup.mjs';
import { ask } from '../shared/net.mjs';

const [where, port, name, about] = process.argv.slice(2), page = where && (isAbsolute(where) ? where : resolve(process.env.INIT_CWD ?? '.', where));
if (!page || !existsSync(join(page, 'index.html')) || !(Number(port) > 1023 && Number(port) < 65536) || !name) {
  console.error('Like this: npm run world -- ../my-world 4720 "My World" "What it is, in one sentence"\nThe folder needs an index.html. world/plain is an example to copy.');
  process.exit(1);
}
if (ONLINE) { console.error('This opens a world only for a test on one computer. Online, a world goes in "worlds" in online.json.'); process.exit(1); }
const network = readJson('network.json'), origin = 'http://127.0.0.1:' + port, list = network.lists[0].origin;
Object.assign(process.env, { PORT: port, ORIGIN: origin, PAGE: page, NAME: name, ABOUT: about ?? name, LOCAL: '1', PINS: fileURLToPath(folder('')) + 'network.json', LISTS: list, DATA: fileURLToPath(folder('world-' + port)) });
await import('./start.mjs');
await ask(list + '/worlds/v1/submissions', { address: origin }, { local: true, fine: [200, 202] })
  .then(({ status }) => console.log(`${name} is open at ${origin}. The list says: ${status}. Look in the app, it can take a minute.`))
  .catch(() => console.log(`${name} is open at ${origin}. The list doesn’t answer, so type this address in the app.`));
