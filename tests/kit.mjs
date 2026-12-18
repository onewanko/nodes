// Small helpers for the tests: transfer keys, records, a clock that stands still, and stores in memory.
import { identityOf, text } from '../shared/authority.mjs';
import { DAY, fingerprint, newKey, sign } from '../shared/text.mjs';

export const T0 = 1800000000;
export class Clock { constructor(t = T0) { this.t = t; this.now = () => this.t; } go(s) { this.t += s; return this.t; } }
export const memory = (value) => { let v = value; return { get: () => (v === undefined ? undefined : structuredClone(v)), set: (x) => { v = structuredClone(x); }, get value() { return v; } }; };

export const signAll = async (people, said) => Promise.all(people.map(async (p) => ({ key: p.key, signature: await sign(p.secret, said) })));
export async function three() { return (await Promise.all([newKey(), newKey(), newKey()])).sort((a, b) => (a.key < b.key ? -1 : 1)); }

/** The people who hold the transfer keys of one service, and what they can sign. */
export class Holders {
  static async make() { const h = new Holders(); h.first = h.keys = await three(); h.service = await identityOf(h.keys.map((k) => k.key)); return h; }
  get pin() { return { service: this.service, keys: this.first.map((k) => k.key) }; }
  async permission({ number = 1, before = 'first', operator, address = 'https://accounts.example', start = T0, end = start + 14 * DAY, by = this.keys, signs = by.slice(0, 2) }) {
    const r = { transferKeys: by.map((k) => k.key), number, before, operator, address, start, end };
    return { ...r, signatures: await signAll(signs, text.permission(this.service, r)) };
  }
  async rotation({ generation = 1, before = this.service, published, effective = published + 30 * DAY, incoming, by = this.keys, outgoing = by.slice(0, 2), signs = incoming }) {
    const r = { service: this.service, generation, before, published, effective, keys: incoming.map((k) => k.key) };
    const said = text.rotation(this.service, r);
    return { ...r, outgoing: await signAll(outgoing, said), incoming: await signAll(signs, said) };
  }
  async stop({ operator, issued, generation = 0, by = this.keys.slice(0, 2) }) {
    const r = { service: this.service, generation, operator, issued };
    return { ...r, signatures: await signAll(by, text.stop(this.service, r)) };
  }
  async resolution(a, b, chosen, { by = this.keys, about = 'permission' } = {}) {
    const [first, second] = [await this.fp(about, a), await this.fp(about, b)].sort(), r = { first, second, chosen: await this.fp(about, chosen) };
    return { ...r, signatures: await signAll(by, text.resolution(this.service, r, about)) };
  }
  fp(type, r) { return fingerprint(text[type](this.service, r)); }
}

/** Pretend sources in memory: `put(i, type, record, listed)`. `down` makes one fail. */
export class Papers {
  constructor(service, n = 3) { this.service = service; this.all = Array.from({ length: n }, () => ({ events: [], down: false })); this.asked = 0; }
  get sources() { return this.all.map((_, i) => `https://source-${i + 1}.example`); }
  put(which, type, record, listed) { for (const i of [which].flat()) this.all[i].events.push({ type, listed, record }); }
  read = async (url) => {
    this.asked++;
    const u = new URL(url), s = this.all[Number(/\d+/.exec(u.hostname)[0]) - 1], after = Number(u.searchParams.get('after'));
    if (!s || s.down || u.searchParams.get('service') !== this.service) throw new Error('down');
    if (u.pathname === '/v1/permissions') return { status: 200, text: JSON.stringify({ permissions: s.events.filter((e) => e.type === 'permission' && e.record.number > after).map((e) => e.record).slice(0, 100) }) };
    const events = s.events.slice(after, after + 100);
    return { status: 200, text: JSON.stringify({ events, next: after + events.length, more: after + events.length < s.events.length }) };
  };
}
