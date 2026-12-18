// On your own computer: puts everything that the server needs in one file, out/onewanko.tar.gz. Nothing is sent anywhere.
// Only what is in Git goes along, so never the folder `data` or a secret. Plus the built documentation, and games from other folders.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)), out = join(root, 'out'), all = join(out, 'onewanko');
const docs = join(root, '..', 'docs', 'out'), cloud = join(root, '..', 'server-connection-example', 'cloud-sea', 'world', 'page');
// The folder goes along as the place to work in. A path with a drive letter in it confuses some versions of tar.
const run = (program, args, cwd = root) => execFileSync(program, args, { cwd, encoding: 'utf8' });
try {
  const open = run('git', ['status', '--porcelain']).trim();
  if (open) console.log(`Careful: ${open.split('\n').length} files were changed and are not committed. The file gets the last committed version of them.`);
  rmSync(all, { recursive: true, force: true });
  mkdirSync(join(all, 'code'), { recursive: true });
  // The server runs Linux. Without these two, packing on Windows gives every line a Windows ending.
  run('git', ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'archive', '--format=tar', '-o', 'out/nodes.tar', process.argv[2] ?? 'HEAD']);
  run('tar', ['-xf', '../../nodes.tar'], join(all, 'code'));
  rmSync(join(out, 'nodes.tar'));
  if (existsSync(join(docs, 'index.html'))) cpSync(docs, join(all, 'docs'), { recursive: true }); else console.log('The documentation isn’t built, so it doesn’t go along. Run `npm run build` in the folder docs first.');
  if (existsSync(join(cloud, 'index.html'))) cpSync(cloud, join(all, 'worlds', 'cloud-sea'), { recursive: true });
  run('tar', ['-czf', 'onewanko.tar.gz', 'onewanko'], out);
  rmSync(all, { recursive: true, force: true });
  console.log(`Ready: ${join(out, 'onewanko.tar.gz')} (${(statSync(join(out, 'onewanko.tar.gz')).size / 1e6).toFixed(1)} MB)`);
} catch (e) { console.error(`That didn't work: ${e.message}`); process.exit(1); }
