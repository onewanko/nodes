// Which account services this world accepts, and whether their word counts right now (ACC-13, ACC-14, ACC-29, ACC-40).
import { checkEntry } from '../shared/entry.mjs';
import { fingerprint, isObject, isSecret, strictJson } from '../shared/text.mjs';
import { EVERY, Watch } from '../shared/watch.mjs';

const HOUR = 3600, MINUTE = 60;

export class Services {
  /** `pins`: the services that the owner chose. `stores(service)` gives a place to keep what may never be forgotten. */
  static async open({ pins, read, stores, now, local = false }) {
    const s = new Services();
    Object.assign(s, { read, now, watches: new Map(), taken: new Map(), cursors: new Map(), seen: new Map(), next: 0, nextList: 0 });
    for (const pin of pins) s.watches.set(pin.service, await Watch.open({ pin, read, store: stores(pin.service), now, local }));
    return s;
  }
  get ids() { return [...this.watches.keys()]; }

  async check(m, o) {
    const r = await checkEntry(m, {
      ...o, accepts: this.watches, now: this.now(), removed: (jti) => this.taken.has(jti),
      used: (jti) => this.seen.has(jti) && this.seen.get(jti).text !== m.confirmation, // two confirmations with one number
    });
    if (r.ok) { this.seen.set(r.jti, { text: m.confirmation, until: r.until }); r.operator = this.watches.get(r.iss).status(this.now()).current?.record.operator; }
    return r;
  }

  /** May this player stay? Not when the confirmation ran out or was taken back, or when its service doesn't count any more. */
  stands(a) {
    const s = this.watches.get(a.iss)?.status(this.now());
    return this.now() < a.until && !this.taken.has(a.jti) && !!s && (s.ok || s.why === 'none') && !s.stopped.has(a.operator);
  }

  /** Every second: the sources every 15 minutes, and what the services took back every minute. */
  async tick() {
    const t = this.now();
    if (this.next - t > EVERY) this.next = this.nextList = 0; // the clock was put back
    if (t >= this.next) { this.next = t + EVERY; await Promise.all([...this.watches.values()].map((w) => w.check())); if ([...this.watches.values()].some((w) => w.agreedAt === null || t - w.agreedAt > EVERY)) this.next = t + 30; }
    if (t >= this.nextList) { this.nextList = t + MINUTE; await Promise.all([...this.watches.values()].map((w) => this.#takenBack(w).catch(() => {}))); }
    for (const [jti, until] of this.taken) if (t >= until) this.taken.delete(jti);
    for (const [jti, v] of this.seen) if (t >= v.until) this.seen.delete(jti);
  }
  async #takenBack(w) {
    const { current } = w.status(this.now());
    if (!current) return;
    const { address } = current.record;
    for (let i = 0; i < 100; i++) {
      const after = this.cursors.get(address) ?? 0, { status, text } = await this.read(`${address}/v1/removed?after=${after}`);
      const m = status === 200 ? strictJson(text) : null;
      if (!isObject(m) || !Number.isInteger(m.next) || m.next < after || !Array.isArray(m.removed) || m.removed.length > 1000 || !m.removed.every(isSecret)) throw new Error('no proper list');
      for (const jti of m.removed) this.taken.set(jti, this.now() + HOUR);
      this.cursors.set(address, m.next);
      if (m.removed.length < 1000) return;
    }
  }
}
export { fingerprint };
