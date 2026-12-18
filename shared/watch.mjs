// Follows one account service at several independent sources (ACC-29, ACC-30, ACC-40). Used by apps, worlds and operators.
import { admit, identityOf, judge } from './authority.mjs';
import { isAddress, isNumber, isObject, strictJson } from './text.mjs';

export const EVERY = 900, STALE = 3600;
const TYPES = ['permission', 'rotation', 'stop', 'resolution'];

export class Watch {
  /**
   * `pin`: { service, keys, checkpoint?, sources: [at least three addresses] }. `read(url)` gives `{ status, text }`.
   * `store` has `get()` and `set(value)`, for what may never be forgotten. `now()` gives whole seconds.
   */
  constructor({ pin, read, store, now, local = false }) {
    Object.assign(this, { pin, read, store, now, local });
    const kept = store.get() ?? {};
    this.entries = new Map((kept.entries ?? []).map((e) => [e.fp, e]));
    this.sources = new Map(pin.sources.map((s) => [s, kept.sources?.[s] ?? { cursor: 0, events: [] }]));
    this.agreed = new Set(kept.agreed ?? []);
    this.settled = kept.settled ?? {};
    this.agreedAt = kept.agreedAt ?? null;
    this.running = null;
  }
  static async open(options) {
    const { pin, local } = options;
    if (!Array.isArray(pin.sources) || new Set(pin.sources).size < 3 || !pin.sources.every((s) => isAddress(s, local))) throw new Error('three different sources are needed');
    if (await identityOf(pin.keys) !== pin.service) throw new Error('these are not the first keys of this service');
    return new Watch(options);
  }

  save() {
    this.store.set({ entries: [...this.entries.values()], sources: Object.fromEntries(this.sources), agreed: [...this.agreed], settled: this.settled, agreedAt: this.agreedAt });
  }
  judge(now = this.now()) { return judge(this.pin, [...this.entries.values()], now, { settled: this.settled }); }

  /** What counts now: `{ ok, why, current, next, fresh, until }`. `current` is null whenever account rights are suspended. */
  status(now = this.now()) {
    const j = this.judge(now), fresh = this.agreedAt !== null && now - this.agreedAt < STALE && now >= this.agreedAt;
    const why = j.why ?? (fresh ? null : 'stale');
    return { ...j, fresh, why, ok: !why, current: why ? null : j.current };
  }

  add(entry, source, listed) {
    const known = this.entries.get(entry.fp) ?? { ...entry, seen: this.now(), listed: {} };
    if (source && known.listed[source] === undefined) known.listed[source] = listed;
    this.entries.set(entry.fp, known);
    return known;
  }

  /** Asks all sources once. A failed check changes nothing except that a stop always counts. */
  check() { return (this.running ??= this.#check().finally(() => { this.running = null; })); }
  async #check() {
    const started = this.now();
    const answers = await Promise.all([...this.sources].map(async ([address, kept]) => {
      const got = [];
      try { await this.#drain(address, kept.cursor, got); return { address, kept, got, whole: true }; }
      catch (error) { return { address, kept, got, whole: false, error: String(error.message ?? error) }; }
    }));
    const now = this.now();
    for (const a of answers) {
      for (const { entry, listed } of a.got) if (a.whole || entry.type === 'stop') this.add(entry, a.whole ? a.address : null, listed);
      if (!a.whole) continue;
      a.kept.events = [...a.kept.events, ...a.got.map((g) => g.entry.fp)];
      a.kept.cursor += a.got.length;
    }
    const j = this.judge(now), set = (a) => new Set(a.kept.events.filter((f) => j.valid.has(f)));
    const whole = answers.filter((a) => a.whole).map(set), must = [...this.agreed].filter((f) => j.valid.has(f));
    const equal = (a, b) => a.size === b.size && a.size > 0 && [...a].every((f) => b.has(f)) && must.every((f) => a.has(f));
    const pair = whole.flatMap((a, i) => whole.slice(i + 1).map((b) => [a, b])).find(([a, b]) => equal(a, b));
    if (pair) { this.agreed = new Set([...this.agreed, ...pair[0]]); this.agreedAt = started; }
    this.settled = j.settled;
    this.save();
    return { agreed: !!pair, sources: answers.map(({ address, whole, error }) => ({ address, whole, error })), ...this.status(now) };
  }

  async #drain(address, after, got) {
    for (let more = true; more; ) {
      const url = `${address}/v1/authority?service=${this.pin.service}&after=${after}`;
      const { status, text } = await this.read(url);
      const page = status === 200 ? strictJson(text) : null;
      if (!isObject(page) || !Array.isArray(page.events) || page.events.length > 100 || typeof page.more !== 'boolean') throw new Error('no proper answer');
      if (page.next !== after + page.events.length || (page.more && !page.events.length)) throw new Error('the positions are wrong');
      for (const e of page.events) {
        if (!isObject(e) || !TYPES.includes(e.type) || !isNumber(e.listed) || e.listed > this.now()) throw new Error('a wrong event');
        const entry = await admit(this.pin.service, e.type, e.record, { local: this.local });
        if (!entry) throw new Error('an event without the right signatures');
        got.push({ entry, listed: e.listed });
      }
      after = page.next;
      more = page.more;
    }
  }

  /** A permission that came with a player. Gives its place in the chain when it is right, or null (ACC-4). */
  async learn(record) {
    const entry = await admit(this.pin.service, 'permission', record, { local: this.local });
    if (!entry) return null;
    const find = () => this.judge().chain.find((c) => c.fp === entry.fp) ?? null;
    if (this.entries.has(entry.fp)) return find();
    const last = this.judge().chain.at(-1)?.number ?? 0;
    if (entry.record.number > last + 1) await this.#fill(last, entry.record.number);
    // Kept only when it really belongs to the history, or when it proves a conflict.
    const trial = judge(this.pin, [...this.entries.values(), { ...entry, seen: this.now(), listed: {} }], this.now(), { settled: this.settled });
    if (!trial.valid.has(entry.fp)) return null;
    this.add(entry);
    this.save();
    return find();
  }
  async #fill(after, until) {
    if (this.now() - (this.filledAt ?? -60) < 5) return;
    this.filledAt = this.now();
    for (const address of this.sources.keys()) {
      try {
        for (let n = after; n < until - 1; ) {
          const { status, text } = await this.read(`${address}/v1/permissions?service=${this.pin.service}&after=${n}`);
          const { permissions } = status === 200 ? strictJson(text) : {};
          if (!Array.isArray(permissions) || !permissions.length || permissions.length > 100) throw new Error('a gap');
          for (const p of permissions) {
            const entry = await admit(this.pin.service, 'permission', p, { local: this.local });
            if (!entry || entry.record.number !== ++n) throw new Error('a wrong record');
            this.add(entry);
            if (this.judge().chain.at(-1)?.number < n) { this.entries.delete(entry.fp); throw new Error('not in the chain'); }
          }
        }
        return;
      } catch { /* the next source */ }
    }
  }

  /** Another source in place of one that was lost. It is read from zero and has to agree with one that was there (ACC-29). */
  async replace(old, address) {
    if (!this.sources.has(old) || this.sources.has(address) || !isAddress(address, this.local)) throw new Error('this source cannot be replaced like that');
    const fresh = { cursor: 0, events: [] }, got = [];
    await this.#drain(address, 0, got);
    const j = this.judge(), theirs = new Set(got.map((g) => g.entry.fp).filter((f) => j.valid.has(f)));
    const twin = [...this.sources].some(([a, s]) => a !== old && s.events.length && s.events.filter((f) => j.valid.has(f)).every((f) => theirs.has(f)));
    if (!twin || ![...this.agreed].filter((f) => j.valid.has(f)).every((f) => theirs.has(f))) throw new Error('the new source has another history');
    for (const { entry, listed } of got) this.add(entry, address, listed);
    fresh.events = got.map((g) => g.entry.fp);
    fresh.cursor = got.length;
    this.sources = new Map([...this.sources].map(([a, s]) => (a === old ? [address, fresh] : [a, s])));
    this.pin = { ...this.pin, sources: [...this.sources.keys()] };
    this.save();
  }
}
