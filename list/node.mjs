// A list of worlds (chapter 12). It knows addresses, descriptions and small pictures, and never the worlds themselves.
import { DAY, fingerprint, isObject, isSecret, sign, strictJson } from '../shared/text.mjs';
import { isDescription, isOrigin } from '../shared/description.mjs';
import { COVER, indexLines, pictureSize } from '../shared/listing.mjs';
import { Limit, Problem, serve } from '../shared/serve.mjs';
import { request } from '../shared/net.mjs';

const OPEN = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type' };
const SOURCE = 10, HOUR = 3600, WAITING = 200, KNOWN = ['computer', 'phone', 'windows', 'mac', 'linux', 'android', 'ios'];
const html = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * `me`: the list's signing key. `local`: worlds on this computer may be listed, only in a private test (LST-1).
 * `decide(address, description)` gives `{ ok, reason }`. Without it every world with a right description is listed.
 */
export async function createList({ port, origin, name, runBy, me, store, now, local = false, decide = () => ({ ok: true }), limits = {} }) {
  const s = { worlds: {}, removed: [], letters: [], number: 0, index: null, pages: {}, covers: {}, ...(store.get() ?? {}) };
  const save = () => store.set(s), slow = new Limit(limits.source ?? SOURCE, HOUR), letters = new Limit(limits.letters ?? 5, HOUR), queue = [];
  let working = null, dirty = !s.index;

  // --- checking (LST-4, LST-5, LST-6) ---

  const take = (world, status, reason) => { const was = world.status; Object.assign(world, { status, reason: reason ?? null, checked: now() }); if (was !== status || status === 'listed') dirty = true; };
  async function check(address) {
    const w = s.worlds[address];
    if (!w || w.out) return; // the operator took it out for a reason
    let d = null;
    try {
      const { status, text } = await request(address + '/bridge.json', { max: 65536, seconds: 5, local });
      d = status === 200 && text !== null ? strictJson(text) : null;
    } catch { /* not reachable */ }
    if (!d || !isDescription(d, address, local)) return take(w, w.status === 'pending' ? 'declined' : w.status === 'listed' ? 'resting' : w.status, 'The world doesn’t answer with a right description.');
    if (!(d.lists ?? []).includes(origin)) return take(w, w.entry ? 'withdrawn' : 'declined', 'The world doesn’t name this list in its description.');
    if (!d.devices.some((x) => KNOWN.includes(x))) return take(w, 'declined', 'No device that this list knows.');
    const verdict = await decide(address, d);
    if (!verdict.ok) return take(w, 'declined', verdict.reason);
    w.entry = { address, name: d.name, description: d.description ?? '', devices: d.devices, age: d.age, permissions: d.permissions };
    w.cover = d.cover ? await cover(address, d.cover) : null;
    take(w, 'listed');
  }
  async function cover(address, path) {
    try {
      const u = new URL(path, address + '/');
      if (u.origin !== address || u.search || u.hash) return null;
      const { status, bytes } = await request(u.href, { max: COVER, seconds: 10, local }), size = status === 200 && pictureSize(bytes);
      if (!size) return null;
      const print = await fingerprint(bytes);
      s.covers[print] = { type: size.type, data: bytes.toString('base64') };
      return print;
    } catch { return null; }
  }
  const work = () => (working ??= (async () => { while (queue.length) await check(queue.shift()); if (dirty) await publish(); save(); })().finally(() => { working = null; }));
  const ask = (address) => { if (!queue.includes(address)) queue.push(address); return work(); };

  // --- publishing ---

  async function publish() {
    const entries = Object.values(s.worlds).filter((w) => w.status === 'listed' && now() - w.checked < DAY).sort((a, b) => a.since - b.since)
      .map((w) => ({ ...w.entry, badge: 'none', paid: false, ...w.claim, ...(w.cover ? { cover: w.cover } : {}) }));
    const pages = {};
    for (let i = 0; i < entries.length; i += 100) { const text = JSON.stringify({ worlds: entries.slice(i, i + 100) }); pages[await fingerprint(text)] = text; }
    const issued = now(), text = JSON.stringify({ origin, number: s.number + 1, issued, expires: issued + DAY, pages: Object.keys(pages) });
    s.index = JSON.stringify({ key: me.key, text, signature: await sign(me.secret, await indexLines(text, me.key)) });
    Object.assign(s, { number: s.number + 1, issued, pages });
    const used = new Set(Object.values(s.worlds).map((w) => w.cover));
    for (const k of Object.keys(s.covers)) if (!used.has(k)) delete s.covers[k];
    dirty = false;
  }
  /** Looks at every listed world again within the day, and signs a fresh index twice a day. */
  async function tick() {
    for (const [address, w] of Object.entries(s.worlds)) if (['listed', 'resting'].includes(w.status) && Math.abs(now() - w.checked) >= DAY / 4 && !queue.includes(address)) queue.push(address);
    if (Math.abs(now() - (s.issued ?? 0)) >= DAY / 2) dirty = true;
    if (queue.length || dirty) await work();
  }

  // --- the operator ---

  /** Takes a world out, with a reason that everybody can read (SEC-23, GOV-12). */
  async function remove(address, reason) {
    const w = s.worlds[address];
    if (!w || !reason) throw new Error('an address from the list, and a reason');
    w.out = true;
    take(w, 'declined', reason);
    s.removed.push({ address, reason, time: now() });
    dirty = true;
    await work();
  }
  async function restore(address) { delete s.worlds[address].out; s.worlds[address].status = 'pending'; await ask(address); }
  /** `{ badge, date, paid }`. A world on somebody's server can be `visited`, never `reviewed` (SEC-20). */
  async function claim(address, c) {
    if (c.badge === 'reviewed') throw new Error('only exact files can be reviewed (LST-13)');
    s.worlds[address].claim = c; dirty = true; await work();
  }

  // --- pages for people ---

  const page = (title, body) => ({ type: 'text/html; charset=utf-8', headers: { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" }, text: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${html(title)}</title><style>:root{color-scheme:light dark}body{font:17px/1.55 "Segoe UI",system-ui,sans-serif;max-width:40rem;margin:2.5rem auto;padding:0 1.2rem}textarea,input{font:inherit;width:100%;box-sizing:border-box;padding:.5rem;border-radius:8px;border:1px solid #8888}button{font:inherit;font-weight:600;padding:.5rem 1rem;border-radius:8px;border:1px solid #8888;margin-top:.8rem}label{display:block;margin-top:.8rem}</style><h1>${html(title)}</h1>${body}</html>` });
  const form = (title, text, where) => page(title, `<p>${text}</p><form method="post" action="${where}"><label>Address of the world<input name="address" maxlength="200" required></label><label>What happened<textarea name="text" rows="6" maxlength="2000" required></textarea></label><button>Send</button></form>`);
  const PAGES = {
    '/rules': () => page(`Rules of ${name}`, `<p>${html(name)} is run by ${html(runBy)}.</p><p>A world is listed when its own description names this list and is complete. A program checks that. Being listed is not a review: the list says so when somebody visited a world, and never that a world is safe.</p><p>No world pays for its place. If that ever changes, it is written beside the world.</p><p>One address can be sent in ${limits.source ?? SOURCE} times an hour from one place, and at most ${WAITING} wait at the same time. Sending more often changes nothing.</p><p>Every world is checked again at least once a day. It leaves the list when it doesn’t answer, when it no longer names this list, or when the list takes it out. <a href="/removed">Worlds that were taken out, and why</a>.</p><p><a href="/report">Report a world or a security problem</a>. <a href="/appeal">Object to a decision</a>. Both are read within 3 days, by ${html(runBy)} only.</p>`),
    '/report': () => form('Report a world', 'Also for security problems of this list. Only the person who runs the list can read it. Don’t write passwords, codes or private details of others.', '/report'),
    '/appeal': () => form('Object to a decision', 'Say why the decision about your world is wrong.', '/appeal'),
    '/removed': () => page('Worlds that were taken out', s.removed.map((r) => `<p><strong>${html(r.address)}</strong><br>${html(r.reason)}</p>`).join('') || '<p>None so far.</p>'),
    '/': () => page(name, '<p>This is a list of Onewanko worlds. You read it in an app. <a href="/rules">How this list works</a>.</p>'),
  };

  const node = await serve(port, async ({ method, path, body, headers, source, req }) => {
    if (method === 'OPTIONS') return { status: 204, text: '', headers: OPEN };
    if (path === '/worlds/v1/submissions' && method === 'POST') {
      const m = await body(1024).catch((e) => { throw e instanceof Problem && e.status === 413 ? new Problem(413, { error: 'size' }) : new Problem(400, { error: 'message' }); });
      if (!isObject(m) || !/^application\/json\b/.test(headers['content-type'] ?? '') || !isOrigin(m.address, local) || m.address === origin) throw new Problem(400, { error: 'address' });
      const wait = slow.take(source, now());
      if (wait || (!s.worlds[m.address] && Object.values(s.worlds).filter((w) => w.status === 'pending').length >= WAITING)) return { status: 429, json: { error: 'slow', wait: wait || HOUR }, headers: { ...OPEN, 'retry-after': String(wait || HOUR) } };
      const known = s.worlds[m.address];
      if (!known) s.worlds[m.address] = { status: 'pending', since: now(), checked: 0 };
      else if (known.status !== 'listed' && !known.out && now() - known.checked > 60) known.status = known.entry ? known.status : 'pending';
      save();
      ask(m.address).catch(() => {});
      const { status } = s.worlds[m.address];
      return { status: known ? 200 : 202, json: { address: m.address, status: status === 'resting' ? 'withdrawn' : status }, headers: OPEN };
    }
    if ((path === '/report' || path === '/appeal') && method === 'POST') {
      if (headers.origin !== origin) throw new Problem(404, { error: 'path' });
      if (letters.take(source, now())) return { status: 429, ...page('Too many for now', '<p>Try again in an hour.</p>') };
      const parts = []; let size = 0;
      for await (const p of req) { size += p.length; if (size > 16384) throw new Problem(413, { error: 'size' }); parts.push(p); }
      const f = new URLSearchParams(Buffer.concat(parts).toString('utf8'));
      s.letters = [...s.letters, { kind: path.slice(1), address: (f.get('address') ?? '').slice(0, 200), text: (f.get('text') ?? '').slice(0, 2000), time: now() }].slice(-1000);
      save();
      return page('Thank you', '<p>It was kept for the person who runs this list.</p>');
    }
    if (method !== 'GET') throw new Problem(405, { error: 'method' });
    if (path === '/worlds/v1/policy') return { json: { policy: origin + '/rules', report: origin + '/report', appeal: origin + '/appeal' }, headers: OPEN };
    if (path === '/worlds/v1/index.json' && s.index) return { type: 'application/json', text: s.index, headers: OPEN };
    const [, kind, print] = /^\/worlds\/v1\/(pages|covers)\/([A-Za-z0-9_-]{43})(?:\.json)?$/.exec(path) ?? [];
    if (kind === 'pages' && isSecret(print) && s.pages[print]) return { type: 'application/json', text: s.pages[print], headers: OPEN };
    if (kind === 'covers' && s.covers[print]) return { type: s.covers[print].type, bytes: Buffer.from(s.covers[print].data, 'base64'), headers: OPEN };
    if (Object.hasOwn(PAGES, path)) return PAGES[path]();
    throw new Problem(404, { error: 'path' });
  }, { errors: OPEN });
  await tick();
  return { ...node, origin, key: me.key, state: s, tick, remove, restore, claim, idle: () => working ?? Promise.resolve() };
}
