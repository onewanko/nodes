// The lists of worlds that the player chose, and what each of them says (chapter 12). Reading a list never contacts a world.
import { fingerprint, isKey, isObject, keyFingerprint, strictJson } from './text.mjs';
import { COVER, INDEX, PAGE, POLICY, pictureSize, readIndex, readPage, readPolicy } from './listing.mjs';
import { isOrigin } from './description.mjs';
import { read } from './sent.js';
import { shelf } from './store.js';
import { seconds } from './account.js';

export class Lists {
  /** `first`: lists that came with the app, with their keys: `[{ origin, key, name }]`. The player can take them away. */
  static async open(first, { local, changed }) {
    const l = new Lists();
    Object.assign(l, { local, changed, store: await shelf('lists'), pictures: new Map() });
    l.all = l.store.get() ?? { subscriptions: first.map((s) => ({ ...s, number: 0, print: null })), covers: true };
    l.state = new Map(); // what was read in this session: origin to { entries, expires, complete, conflict, policy, raw }
    l.read = l.refresh();
    setInterval(() => l.refresh(), 600000);
    return l;
  }
  save() { this.store.set(this.all); }
  get subscriptions() { return this.all.subscriptions; }

  async refresh() { await Promise.all(this.subscriptions.map((s) => this.load(s).catch(() => {}))); this.changed(); }

  async load(s) {
    const { origin, key } = s, now = seconds(), { status, text } = await read(origin + '/worlds/v1/index.json', { max: INDEX });
    const i = status === 200 ? await readIndex(text, { origin, key, now }) : null, was = this.state.get(origin);
    if (!i) return;
    // Never back to an older one. Two texts with one number are a conflict: no badges until a newer one comes (LST-10).
    if (i.number < s.number) return;
    if (i.number === s.number && s.print && i.print !== s.print) { if (was) was.conflict = true; s.conflict = true; return this.save(); }
    Object.assign(s, { number: i.number, print: i.print, conflict: i.number === s.number ? s.conflict : false });
    this.save();
    const entries = [], seen = new Set();
    let complete = true;
    for (const print of i.pages) {
      const r = await read(`${origin}/worlds/v1/pages/${print}.json`, { max: PAGE }).catch(() => null), page = r?.status === 200 ? await readPage(r.text, print, i.issued, this.local) : null;
      if (!page) { complete = false; continue; }
      for (const e of page) if (!seen.has(e.address)) { seen.add(e.address); entries.push(e); }
    }
    const p = await read(origin + '/worlds/v1/policy', { max: POLICY }).catch(() => null);
    this.state.set(origin, { entries, expires: i.expires, complete, conflict: !!s.conflict, policy: p?.status === 200 ? readPolicy(p.text, origin) : null });
  }
  /** What this list says now. Nothing when its index ran out (LST-11). */
  of(origin) { const s = this.state.get(origin); return s && seconds() < s.expires ? s : null; }

  /** One line for each world, with every list's own claim beside it, in the player's order of lists (LST-12, LST-17). */
  worlds(search = '', only = null) {
    const found = new Map(), words = search.trim().toLowerCase();
    for (const s of this.subscriptions) {
      if (only && s.origin !== only) continue;
      const state = this.of(s.origin);
      for (const e of state?.entries ?? []) {
        if (words && !e.name.toLowerCase().includes(words)) continue;
        if (!found.has(e.address)) found.set(e.address, { address: e.address, entry: e, list: s, claims: [] });
        found.get(e.address).claims.push({ list: s, badge: state.conflict ? 'none' : e.badge, date: e.date, paid: e.paid, entry: e });
      }
    }
    return [...found.values()];
  }
  claims(address) { return this.worlds().find((w) => w.address === address)?.claims ?? []; }

  /** The small picture, from the list and never from the world (LST-14). */
  async picture(w) {
    const print = w.entry.cover, name = w.list.origin + ' ' + print;
    if (!print || !this.all.covers) return null;
    if (!this.pictures.has(name)) this.pictures.set(name, (async () => {
      const r = await read(`${w.list.origin}/worlds/v1/covers/${print}`, { max: COVER }), size = r.status === 200 && (await fingerprint(r.bytes)) === print && pictureSize(r.bytes);
      return size ? URL.createObjectURL(new Blob([r.bytes], { type: size.type })) : null;
    })().catch(() => null));
    return this.pictures.get(name);
  }
  showCovers(yes) { this.all.covers = yes; this.save(); this.changed(); }

  // --- choosing lists (LST-7, WLD-15) ---

  /** Looks at a new list, so that the player can see its address and the fingerprint of its key before saying yes. */
  async meet(origin) {
    if (!isOrigin(origin, this.local) || this.subscriptions.some((s) => s.origin === origin)) return null;
    const r = await read(origin + '/worlds/v1/index.json', { max: INDEX }).catch(() => null);
    let o = null;
    try { o = strictJson(r.text); } catch { return null; }
    if (!isObject(o) || !(await isKey(o.key)) || !(await readIndex(r.text, { origin, key: o.key, now: seconds() }))) return null;
    return { origin, key: o.key, print: await keyFingerprint(o.key) };
  }
  async add({ origin, key }) { this.all.subscriptions.push({ origin, key, name: new URL(origin).host, number: 0, print: null }); this.save(); await this.refresh(); }
  remove(origin) { this.all.subscriptions = this.subscriptions.filter((s) => s.origin !== origin); this.state.delete(origin); this.save(); this.changed(); }
  first(origin) { this.all.subscriptions.sort((a, b) => (b.origin === origin) - (a.origin === origin)); this.save(); this.changed(); }
}
