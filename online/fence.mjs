// Online, every part may open only the code and its own folders. A mistake in a world then can't reach the keys of another part (IDN-47).
// This is Node's own permission model. It is a second lock: the first one is that every part is a program of its own.
import { mkdirSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
/** The code by name, and never the whole folder: `data` and the secrets can be in it. */
const CODE = [
  ...readdirSync(root, { withFileTypes: true }).filter((f) => (f.isDirectory() ? !['data', 'online', 'out', 'tests', '.git'].includes(f.name) : /\.mjs$|^package\.json$/.test(f.name))).map((f) => join(root, f.name) + (f.isDirectory() ? sep : '')),
  ...readdirSync(join(root, 'online')).filter((f) => f.endsWith('.mjs')).map((f) => join(root, 'online', f)),
];
/** The flags for a part. `data` is the data folder, `own` are its folders there, `more` are other files and folders it may read. */
export function fence({ data, own = [], more = [] }) {
  const mine = own.map((w) => join(data, w));
  for (const w of mine) mkdirSync(w, { recursive: true, mode: 0o700 }); // Node only knows a folder that is there already
  return ['--permission', '--allow-net', '--disable-warning=ExperimentalWarning', ...[...CODE, join(data, 'network.json'), ...more, ...mine.map((w) => w + sep)].map((p) => '--allow-fs-read=' + p), ...mine.map((w) => `--allow-fs-write=${w}${sep}`)];
}
