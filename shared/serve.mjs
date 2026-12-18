// A small web server for a node, and a file that a node keeps its things in. It listens only on this computer.
import http from 'node:http';
import { closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { open, rename } from 'node:fs/promises';
import { isIP } from 'node:net';
import { basename, dirname, resolve } from 'node:path';
import { strictJson } from './strict.mjs';

/** The address of a request, or null when it isn't one. `//` for example can't be read, and may not stop the node. */
export const addressOf = (req) => { try { return new URL(req.url, 'http://x'); } catch { return null; } };

/** All of a home network with IPv6 counts as one, like a home network with IPv4. */
function house(ip) {
  const four = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (four || isIP(ip) === 4) return four ?? ip;
  const [before, after] = new URL(`http://[${ip.split('%')[0]}]`).hostname.slice(1, -1).split('::').map((s) => s.split(':').filter(Boolean));
  return (after ? [...before, ...Array(8 - before.length - after.length).fill('0'), ...after] : before).slice(0, 4).join(':') + '::';
}
/**
 * Who asks (MSG-66). Online everything comes in through our own web server. Then it is the last address of `x-forwarded-for`:
 * only that one was written by our side, and everything before it can be made up.
 */
export function sourceOf(req) {
  const direct = req.socket.remoteAddress ?? '';
  if (process.env.BEHIND_PROXY !== '1' || !/^(?:::ffff:)?127\.|^::1$/i.test(direct)) return direct;
  const said = String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim();
  return isIP(said) ? house(said) : direct;
}

/** Online one visitor may ask 600 things at once, and 60 more each second. Enough for a school behind one address. */
const MOST = 600, EACH_SECOND = 60, crowd = new Map();
let swept = 0;
export function isTooMuch(req, now = performance.now() / 1000) {
  if (process.env.BEHIND_PROXY !== '1' || !req.headers['x-forwarded-for']) return false;
  const source = sourceOf(req), c = crowd.get(source) ?? { left: MOST, at: now };
  Object.assign(c, { left: Math.min(MOST, c.left + (now - c.at) * EACH_SECOND) - 1, at: now });
  if (now - swept > 10) { swept = now; for (const [k, v] of crowd) if (v.left + (now - v.at) * EACH_SECOND >= MOST) crowd.delete(k); if (crowd.size > 200000) crowd.clear(); }
  crowd.set(source, c);
  if (c.left < 0) c.left = 0;
  return c.left < 1;
}

/** Around the work of every web server here: a strange address, too many requests or a mistake in the work never stops the node. */
export const careful = (work) => async (req, res) => {
  try {
    if (!addressOf(req)) { res.writeHead(400, { connection: 'close' }); return res.end(); }
    if (isTooMuch(req)) { res.writeHead(429, { 'retry-after': '10', 'access-control-allow-origin': '*' }); return res.end(); }
    await work(req, res);
  } catch (e) {
    if (!req.destroyed) console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
};
/**
 * Opens the door, only for this computer. A request has to be whole within 10 seconds. A connection without work stays open longer
 * than our own web server keeps it (30 seconds), so that this side never closes one just when a new request is on its way.
 */
export function listen(server, port) {
  Object.assign(server, { headersTimeout: 10000, requestTimeout: 10000, keepAliveTimeout: 75000 });
  return new Promise((ok, no) => { server.on('error', no); server.listen(port, '127.0.0.1', ok); });
}
export const OFTEN = { connectionsCheckingInterval: 2000 };

export class Problem extends Error { constructor(status, body) { super(body.error ?? 'problem'); this.status = status; this.body = body; } }

/** `answer({ method, path, query, headers, source, body(max) })` gives `{ status, json, text, bytes, type, headers }`. */
export async function serve(port, answer, { errors = {} } = {}) {
  const server = http.createServer(OFTEN, careful(async (req, res) => {
    const u = addressOf(req);
    const body = async (max, plain = false) => {
      const parts = [];
      let size = 0;
      for await (const p of req) { size += p.length; if (size > max) throw new Problem(413, { error: 'signature' }); parts.push(p); }
      try { const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(parts)); return plain ? text : strictJson(text); } catch { throw new Problem(400, { error: 'signature' }); }
    };
    let r;
    try {
      r = await answer({ method: req.method, path: u.pathname, query: u.searchParams, headers: req.headers, source: sourceOf(req), body, req });
      if (r.json !== undefined && unsaved()) await allSaved();
    } catch (e) {
      if (!(e instanceof Problem) && !req.destroyed) console.error(e);
      r = e instanceof Problem ? { status: e.status, json: e.body, headers: errors } : { status: e.disk ? 503 : 500, json: { error: 'later' }, headers: errors };
    }
    if (r.handled) return;
    const data = r.json !== undefined ? JSON.stringify(r.json) : r.bytes ?? r.text ?? '';
    res.writeHead(r.status ?? 200, { 'content-type': r.json !== undefined ? 'application/json' : r.type ?? 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', ...r.headers });
    res.end(data);
  }));
  await listen(server, port);
  return { server, close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) };
}

// --- files ---

const stores = new Set();
const unsaved = () => [...stores].some((s) => s.late);
/** Resolves when everything that was changed up to now is really on the disk. Rejects when the disk refuses, for example because it is full. */
export const allSaved = () => Promise.all([...stores].map((s) => s.saved()));
// A node that stops still writes down what was changed a moment ago.
process.on('exit', () => { for (const s of stores) s.last(); });

/** A new file of which every write is really on the disk when it is done. `fsync` does the same, but Node's fence forbids it (see start.mjs). */
const WHOLE = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_SYNC;
/** Windows refuses for a moment when another program looks at the file, such as a virus scanner. Then it is tried again, for about 3 seconds. */
async function patient(work) { for (let i = 0; ; i++) { try { return await work(); } catch (e) { if (i >= 7 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; await new Promise((r) => setTimeout(r, 25 * 2 ** i)); } } }
/**
 * Everything in one file. A new version replaces the old one in one step, and only once it is really on the disk. `set` counts at
 * once. Writing goes on beside the other work: a slow disk holds up nobody, and changes that come together share one write. An answer
 * of `serve` waits until everything is written, so nobody hears "done" too early.
 */
export function fileStore(file) {
  const path = resolve(file); // Node's own fence doesn't understand a path with // in it
  mkdirSync(dirname(path), { recursive: true });
  let value, changed = 0, written = 0, writing = false, again = null, waiting = [], trouble = false;
  // The error of JSON.parse shows a piece of the text, and that can be private.
  // Only a file that can't be understood is damaged. A folder that may not be read is another problem, and says so itself.
  try { value = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined; } catch (e) { if (!(e instanceof SyntaxError)) throw e; throw new Error(`${basename(path)} is damaged. Put back a copy of it.`); }
  const report = (bad) => { if (bad !== trouble) { trouble = bad; if (process.connected) process.send({ disk: bad ? 'refuses' : 'works' }); } };
  async function write() {
    if (writing) return;
    writing = true;
    clearTimeout(again);
    try {
      while (written < changed) {
        const version = changed, f = await patient(() => open(path + '.new', WHOLE, 0o600));
        try { await f.writeFile(JSON.stringify(value)); } finally { await f.close(); }
        await patient(() => rename(path + '.new', path));
        written = Math.max(written, version);
        report(false);
        waiting = waiting.filter((w) => (w.version <= written ? w.ok() : true));
      }
    } catch (e) {
      console.error(`${basename(path)} could not be written: ${e.code ?? e.message}`);
      report(true);
      for (const w of waiting) w.no(Object.assign(new Error('the disk refuses'), { disk: true }));
      waiting = [];
      again = setTimeout(write, 5000).unref();
    }
    writing = false;
  }
  const store = {
    get: () => value,
    set(v) { value = v; changed++; write(); },
    saved: () => (written >= changed ? Promise.resolve() : new Promise((ok, no) => { waiting.push({ version: changed, ok, no }); write(); })),
    get late() { return written < changed; },
    last() {
      if (written >= changed) return;
      try {
        const f = openSync(path + '.last', WHOLE, 0o600);
        try { writeFileSync(f, JSON.stringify(value)); } finally { closeSync(f); }
        renameSync(path + '.last', path);
        written = changed;
      } catch (e) { console.error(`${basename(path)} could not be written: ${e.code ?? e.message}`); }
    },
  };
  stores.add(store);
  return store;
}
export const seconds = () => Math.floor(Date.now() / 1000);

/** How often something may happen: `new Limit(5, 3600).take(name, now)` gives 0, or the seconds to wait. */
export class Limit {
  constructor(most, per) { Object.assign(this, { most, per, all: new Map() }); }
  take(name, now) {
    const list = (this.all.get(name) ?? []).filter((t) => t > now - this.per);
    if (list.length >= this.most) return list[0] + this.per - now;
    list.push(now);
    this.all.set(name, list);
    if (this.all.size > 10000) for (const [k, l] of this.all) if (l.at(-1) <= now - this.per) this.all.delete(k);
    return 0;
  }
}
