// One independent source: the public history of who may run an account service (ACC-4, ACC-29, ACC-30, ACC-40).
// It only adds. What was published stays, with the second in which this source published it.
import { admit, judge } from '../shared/authority.mjs';
import { isObject, isSecret } from '../shared/text.mjs';
import { Problem, serve } from '../shared/serve.mjs';
import { Watch } from '../shared/watch.mjs';

const OPEN = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
const bad = (status, error) => new Problem(status, { error });

/** `services`: [{ service, keys }]. `peers`: other sources, only for catching up after a loss. */
export async function createSource({ port, services, store, now, local = false, peers = [], read }) {
  const kept = store.get() ?? {}, books = new Map();
  for (const pin of services) books.set(pin.service, { pin, events: kept[pin.service] ?? [] });
  const save = () => store.set(Object.fromEntries([...books].map(([s, b]) => [s, b.events])));
  const me = 'me';
  for (const b of books.values()) {
    b.entries = [];
    for (const e of b.events) b.entries.push({ ...(await admit(b.pin.service, e.type, e.record, { local })), seen: e.seen ?? e.listed, listed: { [me]: e.listed } });
  }
  const look = (b, more = []) => judge(b.pin, [...b.entries, ...more], now(), { quorum: 1 });

  /** Publishes one record that the holders signed. Too late, too early or not in order is refused (ACC-38). */
  async function publish(service, type, record, seen = now()) {
    const b = books.get(service), listed = now();
    if (!b) throw bad(404, 'service');
    const entry = await admit(service, type, record, { local });
    if (!entry) throw bad(400, 'record');
    const known = b.entries.findIndex((e) => e.fp === entry.fp);
    if (known >= 0) return { position: known + 1, listed: b.events[known].listed };
    if (type === 'rotation' && entry.record.published > listed) throw bad(400, 'early');
    const full = { ...entry, seen, listed: { [me]: seen } };
    if (!look(b, [full]).valid.has(entry.fp)) throw bad(409, 'order');
    b.entries.push({ ...full, listed: { [me]: seen } });
    b.events.push({ type, listed, record: entry.record, ...(seen !== listed ? { seen } : {}) });
    save();
    return { position: b.events.length, listed };
  }

  /** Copies what two other sources already proved. The listing time stays the real one, from now. */
  async function catchUp(service) {
    const b = books.get(service);
    const w = new Watch({ pin: { ...b.pin, sources: peers }, read, store: { get: () => undefined, set() {} }, now, local });
    await w.check();
    const j = w.judge();
    for (let again = true; again; ) {
      again = false;
      for (const e of w.entries.values()) {
        if (!j.valid.has(e.fp) || b.entries.some((x) => x.fp === e.fp)) continue;
        try { await publish(service, e.type, e.record, Math.min(now(), ...Object.values(e.listed))); again = true; } catch { /* perhaps after another one */ }
      }
    }
    return b.events.length;
  }

  const node = await serve(port, async ({ method, path, query, body }) => {
    if (path === '/v1/submit' && method === 'POST') {
      const m = await body(65536);
      if (!isObject(m) || typeof m.type !== 'string') throw bad(400, 'record');
      return { json: await publish(m.service, m.type, m.record), headers: OPEN };
    }
    if (method !== 'GET') throw bad(405, 'method');
    const b = books.get(query.get('service')), after = /^(0|[1-9]\d{0,15})$/.test(query.get('after') ?? '') ? Number(query.get('after')) : null;
    if (!isSecret(query.get('service')) || !b) throw bad(404, 'service');
    if (path === '/v1/operator') {
      const { current, next } = look(b);
      if (!current) throw bad(404, 'none');
      return { json: { current: current.record, ...(next ? { next: next.record } : {}) }, headers: OPEN };
    }
    if (after === null) throw bad(400, 'after');
    if (path === '/v1/permissions') return { json: { permissions: look(b).chain.filter((c) => c.number > after).slice(0, 100).map((c) => c.record) }, headers: OPEN };
    if (path === '/v1/authority') {
      if (after > b.events.length) throw bad(404, 'after');
      const events = b.events.slice(after, after + 100).map(({ type, listed, record }) => ({ type, listed, record }));
      return { json: { events, next: after + events.length, more: after + events.length < b.events.length }, headers: OPEN };
    }
    throw bad(404, 'path');
  }, { errors: OPEN });
  return { ...node, publish, catchUp, books };
}
