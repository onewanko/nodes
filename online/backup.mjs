// Encrypted copies of the data folder. The server holds only the half of the key that closes a copy. The half that opens one is with
// the owner, so a copy is worth nothing to whoever finds it, also on this server.
//
//   node online/backup.mjs key <new file>                         once, at home: makes the recovery key
//   node online/backup.mjs make                                   a copy now. The starter does this every day
//   node online/backup.mjs list                                   which copies there are
//   node online/backup.mjs keys                                   once: the private keys, in four separate files for four places
//   node online/backup.mjs check <copy> <recovery key>            can this copy be opened, and is it whole?
//   node online/backup.mjs restore <recovery key> <empty folder> <copy> [more copies]
//
// A daily copy never holds a private key, so it can't sign for anybody (ACC-25). The three transfer keys are in three files of their
// own and never in one (IDN-34, IDN-37, IDN-48).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGunzip, createGzip } from 'node:zlib';
import { newBox, seal, unseal } from '../shared/seal.mjs';
import { fromText, isKeyText, toText } from '../shared/text.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), FORMAT = 'onewanko.copy.v1', DAY = 86400;
export const DATA = () => resolve(process.env.DATA_FOLDER ?? join(root, 'data'));
export const COPIES = () => resolve(process.env.COPIES ?? join(root, 'online', 'copies'));
const about = (h) => `${FORMAT} ${h.kind} ${h.made}`;
const PRIVATE = /^(?:[a-z0-9-]+\/key\.json|backup\/box\.json|(?:holder|successor)-\d\/.*)$/;
const PASSING = /(?:\.new|\.last)$|^mail-\d\/mailboxes\.json$/; // half-written files, and letters that are on their way

function files(dir, under = '') {
  return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(dir, under + f.name + '/') : f.isFile() ? [under + f.name] : []));
}
/** Writes `all` ([{ path, bytes() }]) into one closed file. It gets its name only when it is whole and on the disk. */
async function close(target, kind, all, key, made = Math.floor(Date.now() / 1000)) {
  if (!isKeyText(key)) throw new Error('Without "backups.key" in the settings no copy can be made.');
  mkdirSync(dirname(target), { recursive: true });
  const secret = randomBytes(32), iv = randomBytes(12), head = { format: FORMAT, kind, made, iv: toText(iv) };
  head.sealed = await seal(toText(secret), key, about(head));
  const line = Buffer.from(JSON.stringify(head) + '\n'), cipher = createCipheriv('aes-256-gcm', secret, iv), part = `${target}.${process.pid}.part`; // two at the same moment don't write in one file
  cipher.setAAD(line);
  async function* pack() {
    for (const f of all) { const bytes = f.bytes(); yield Buffer.from(JSON.stringify({ path: f.path, size: bytes.length }) + '\n'); yield bytes; }
    yield Buffer.from(JSON.stringify({ end: all.length }) + '\n');
  }
  writeFileSync(part, line, { mode: 0o600 });
  try {
    await pipeline(Readable.from(pack(), { objectMode: false }), createGzip(), cipher, createWriteStream(part, { flags: 'a', flush: false }));
    writeFileSync(part, cipher.getAuthTag(), { flag: 'a', flush: true });
    renameSync(part, target);
  } catch (e) { rmSync(part, { force: true }); throw e; }
  return target;
}
/** The first line of a copy. It says when the copy was made, and nothing about what is in it. */
export function head(file) {
  const f = openSync(file, 'r');
  try {
    const b = Buffer.alloc(4096), n = readSync(f, b, 0, 4096, 0), at = b.subarray(0, n).indexOf(10), h = JSON.parse(b.subarray(0, at).toString());
    if (h.format !== FORMAT) throw 0;
    return { ...h, line: b.subarray(0, at + 1) };
  } catch { throw new Error(`${file} is not a copy of this network.`); } finally { closeSync(f); }
}
/** Opens a copy and gives every file in it to `each(path, bytes)`. Throws when one letter of it was changed. */
async function opened(file, box, each) {
  const h = head(file), size = statSync(file).size, wrong = () => new Error('This copy can’t be opened. It is damaged, or it belongs to another recovery key.');
  if (size < h.line.length + 16) throw wrong();
  let secret;
  try { secret = fromText(await unseal(h.sealed, box, about(h)), 32); } catch { throw wrong(); }
  const tag = Buffer.alloc(16), f = openSync(file, 'r');
  readSync(f, tag, 0, 16, size - 16);
  closeSync(f);
  const open = createDecipheriv('aes-256-gcm', secret, fromText(h.iv, 12));
  open.setAAD(h.line); open.setAuthTag(tag);
  let rest = Buffer.alloc(0), now = null, parts = [], count = 0, end = null;
  const take = new Writable({
    write(chunk, _e, done) {
      rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      try {
        for (;;) {
          if (!now) {
            const at = rest.indexOf(10);
            if (at < 0) break;
            now = JSON.parse(rest.subarray(0, at).toString()); rest = rest.subarray(at + 1); parts = [];
            if ('end' in now) { end = now.end; now = null; break; }
            if (!/^[a-z0-9-]+(?:\.json|(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+)$/.test(now.path) || !(now.size >= 0)) throw wrong();
            now.left = now.size;
          }
          const piece = rest.subarray(0, now.left);
          parts.push(piece); now.left -= piece.length; rest = rest.subarray(piece.length);
          if (now.left) break;
          each(now.path, Buffer.concat(parts)); count++; now = null;
        }
        done();
      } catch (e) { done(e); }
    },
  });
  try { await pipeline(createReadStream(file, { start: h.line.length, end: size - 17 }), open, createGunzip(), take); } catch (e) { throw /unable to authenticate|incorrect|invalid|unexpected end/i.test(e.message) ? wrong() : e; }
  if (end !== count) throw wrong();
  return { ...h, count };
}

/**
 * The accounts and the copy at the backup holder have to be of the same moment. Otherwise the service could never save again after
 * coming back. Every file is whole by itself, so it is enough to look until the two fit.
 */
async function pair(data) {
  const a = join(data, 'accounts', 'accounts.json'), h = join(data, 'backup', 'copies.json');
  if (!existsSync(a) || !existsSync(h)) return {};
  for (let i = 0; i < 400; i++) {
    const accounts = readFileSync(a), holder = readFileSync(h), s = JSON.parse(accounts), k = JSON.parse(holder);
    if (s.sequence === k.sequence && s.digest === k.digest && (!s.pending || i > 200)) return { 'accounts/accounts.json': accounts, 'backup/copies.json': holder };
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('The accounts and their backup never stood still together. Is the backup node running?');
}
export async function make({ key, data = DATA(), copies = COPIES(), settings = null, made } = {}) {
  const all = files(data).filter((p) => !PRIVATE.test(p) && !PASSING.test(p));
  const room = statfsSync(data), need = all.reduce((s, p) => s + statSync(join(data, p)).size, 0);
  if (room.bavail * room.bsize < need + 5e7) throw new Error('There is not enough room on the disk for a copy.');
  const same = await pair(data), list = all.map((path) => ({ path, bytes: () => same[path] ?? readFileSync(join(data, path)) }));
  if (settings) list.push({ path: 'online.json', bytes: () => readFileSync(settings) });
  const t = made ?? Math.floor(Date.now() / 1000), name = new Date(t * 1000).toISOString().slice(0, 16).replace('T', '-').replace(':', '');
  const file = await close(join(copies, `onewanko-${name}.copy`), 'daily', list, key, t);
  const kept = listAll(copies), stay = keepers(kept.map((c) => c.made));
  for (const c of kept) if (!stay.has(c.made)) rmSync(c.file);
  return file;
}
/** The daily copies, newest first. */
function listAll(copies = COPIES()) {
  if (!existsSync(copies)) return [];
  return readdirSync(copies).filter((f) => /^onewanko-.*\.copy$/.test(f)).flatMap((f) => { try { const file = join(copies, f), { made, kind } = head(file); return kind === 'daily' ? [{ file, made, size: statSync(file).size }] : []; } catch { return []; } }).sort((a, b) => b.made - a.made);
}
export { listAll as all };
export const newest = (copies) => listAll(copies)[0] ?? null;
/** Which copies stay: the last of each of 7 days, of 4 weeks and of 6 months. */
export function keepers(times) {
  const stay = new Set(), sorted = [...times].sort((a, b) => b - a);
  const unit = { day: [7, (t) => Math.floor(t / DAY)], week: [4, (t) => Math.floor((t / DAY + 3) / 7)], month: [6, (t) => new Date(t * 1000).toISOString().slice(0, 7)] };
  for (const [most, of] of Object.values(unit)) { const seen = new Set(); for (const t of sorted) { const u = of(t); if (!seen.has(u) && seen.size < most) { seen.add(u); stay.add(t); } } }
  return stay;
}

/** The private keys, each in the file of whoever has to keep it. They hardly ever change, so one time is enough. */
export async function keys({ key, holders = [], data = DATA(), copies = COPIES() }) {
  const t = Math.floor(Date.now() / 1000), all = files(data).filter((p) => PRIVATE.test(p)), out = [];
  const some = (test) => all.filter(test).map((path) => ({ path, bytes: () => readFileSync(join(data, path)) }));
  const groups = [['service', (p) => !/^(holder|successor)-/.test(p), key], ...[1, 2, 3].map((n) => [`holder-${n}`, (p) => p.startsWith(`holder-${n}/`), holders[n - 1] ?? key])];
  for (const [name, test, to] of groups) { const list = some(test); if (list.length) out.push(await close(join(copies, 'keys', `keys-${name}.copy`), 'keys', list, to, t)); }
  return out;
}

/**
 * Puts copies back into an empty folder. First everything is checked, and only then something is written.
 * What was going on when the copy was made can have ended since. So recoveries and jobs stop, numbers that may never go back jump
 * ahead, and every player hears that something changed (ACC-28, IDN-28, LST-10).
 */
export async function restore({ box, target, from, now = Math.floor(Date.now() / 1000) }) {
  if (existsSync(target) && readdirSync(target).length) throw new Error(`${target} is not empty. Restoring never writes over something.`);
  const part = target.replace(/[\\/]+$/, '') + '.part', heads = [];
  for (const f of from) heads.push(await opened(f, box, () => {}));
  rmSync(part, { recursive: true, force: true });
  for (const f of from) await opened(f, box, (path, bytes) => { const to = join(part, ...path.split('/')); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, bytes, { mode: 0o600, flush: true }); });
  const change = (path, work) => { const to = join(part, path); if (existsSync(to)) { const v = JSON.parse(readFileSync(to, 'utf8')); work(v); writeFileSync(to, JSON.stringify(v), { mode: 0o600, flush: true }); } };
  change('accounts/accounts.json', (s) => {
    for (const one of [s, s.pending?.next].filter(Boolean)) {
      one.jobs = {}; one.count = (one.count ?? 0) + 1e6;
      for (const a of Object.values(one.accounts)) {
        if (a.recovery.pending) a.events.push({ id: toText(randomBytes(9)), kind: 'recovery-stopped', time: now, by: 'a copy that was put back' });
        a.recovery.pending = null;
        a.news = [...a.news.filter((n) => n.kind !== 'recovery'), { id: toText(randomBytes(9)), kind: 'restored', time: now }].slice(-30);
      }
    }
  });
  change('list/worlds.json', (s) => { s.number += 100000; s.index = null; s.issued = 0; });
  if (existsSync(target)) rmSync(target, { recursive: true });
  mkdirSync(dirname(target), { recursive: true });
  renameSync(part, target);
  const has = files(target), missing = ['operator', 'list', 'backup'].filter((n) => !has.includes(n + '/key.json')).concat([1, 2, 3].map((n) => `holder-${n}`).filter((n) => !has.includes(n + '/key.json')));
  const daily = heads.find((h) => h.kind === 'daily'), chain = has.includes('source-1/history.json') ? Object.values(JSON.parse(readFileSync(join(target, 'source-1', 'history.json'), 'utf8')))[0] ?? [] : [];
  const right = chain.filter((e) => e.type === 'permission').at(-1)?.record;
  return { files: has.length, missing, made: daily?.made ?? null, renewed: right ? right.end - 7 * DAY : null };
}

// --- as a command ---

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , what, ...more] = process.argv, readBox = (f) => { const b = JSON.parse(readFileSync(f, 'utf8')); if (!isKeyText(b.key) || typeof b.secret !== 'string') throw new Error(`${f} is not a recovery key.`); return b; };
  const when = (t) => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const settings = async () => { const { PATH, readOnline } = await import('./settings.mjs'), s = readOnline(); if (!s?.backups?.key) throw new Error('Without "backups.key" in online.json no copy can be made.'); return { s, PATH }; };
  try {
    if (what === 'key' && more[0]) {
      const b = await newBox();
      writeFileSync(more[0], JSON.stringify({ what: 'Opens the copies of my Onewanko server. Keep this file in two safe places, and never on the server.', ...b }, null, 1), { flag: 'wx', mode: 0o600 });
      console.log(`Your recovery key is in ${more[0]}. Keep it in two safe places, never on the server. Without it no copy can be opened.\n\nPut this line in online.json, under "backups":\n\n  "key": "${b.key}"`);
    } else if (what === 'make') { const { s, PATH } = await settings(), f = await make({ key: s.backups.key, settings: PATH }); console.log(`A new copy: ${f}`); }
    else if (what === 'list') { const all = listAll(); console.log(all.length ? all.map((c) => `${when(c.made)}  ${(c.size / 1024).toFixed(0).padStart(7)} KB  ${c.file}`).join('\n') : 'There is no copy yet.'); }
    else if (what === 'keys') { const { s } = await settings(), all = await keys({ key: s.backups.key, holders: s.backups.holders }); if (!all.length) throw new Error('There are no keys yet. Start the network first.'); console.log(`${all.join('\n')}\n\nBring these files to ${all.length} different places, outside this server. Never keep two of the holder files together.`); }
    else if (what === 'check' && more.length === 2) { let n = 0; const h = await opened(more[0], readBox(more[1]), (p, b) => { n += b.length; if (p.endsWith('.json')) JSON.parse(b); }); console.log(`This copy is whole. It was made on ${when(h.made)} and has ${h.count} files, ${(n / 1024).toFixed(0)} KB.`); }
    else if (what === 'restore' && more.length >= 3) {
      const [key, target, ...from] = more, r = await restore({ box: readBox(key), target: resolve(target), from });
      console.log(`${r.files} files are back in ${target}.${r.made ? ` They are from ${when(r.made)}. What happened later is gone.` : ''}`);
      if (r.missing.length) console.log(`Still missing: the keys of ${r.missing.join(', ')}. Restore again into an empty folder, and name the files with the keys too.`);
      if (r.renewed) console.log(`Did the old server still run after ${when(r.renewed)}? Then it made a newer permission that isn't in this copy. Use a later copy, or ask for help first: two different permissions with one number stop all account play (IDN-36).`);
    } else { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(3, 9).map((l) => l.replace(/^\/\/ {0,3}/, '')).join('\n')); process.exitCode = 1; }
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
