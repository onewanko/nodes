// The player's account at the service they chose: this device's keys, confirmations for worlds, and news (chapters 04 and 10).
import { fingerprint, isNumber, isObject, isSecret, keyFingerprint, lines, newKey, readJwt, sign, strictJson, verify } from './text.mjs';
import { entryLines } from './entry.mjs';
import { EVERY, Watch } from './watch.mjs';
import { read, sent } from './sent.js';
import { get, set, shelf } from './store.js';

export const seconds = () => Math.floor(Date.now() / 1000);
const HOUR = 3600;
export class Refused extends Error { constructor(error, wait) { super(error); this.error = error; this.wait = wait; } }

export class Account {
  /** `pin`: the service that the player chose, with its first keys and its sources. `changed()` is called when something can be shown. */
  static async open(pin, { local, changed }) {
    const a = new Account(), name = 'service ' + pin.service;
    Object.assign(a, { pin, local, changed, name, news: [], isProtected: true, proofs: new Map(), lastCheck: -Infinity, lastNews: -Infinity });
    a.watch = await Watch.open({ pin, read, store: await shelf(name + ' authority'), now: seconds, local });
    a.me = (await get(name)) ?? { device: await newKey(), account: null, worlds: {}, job: null, seen: [] };
    a.print = await keyFingerprint(a.me.device.key);
    await a.keep();
    a.check();
    setInterval(() => a.tick(), 5000);
    return a;
  }
  keep() { return set(this.name, this.me); }
  get id() { return this.pin.service; }
  get has() { return !!this.me.account; }

  // --- may this service be trusted right now? (ACC-39, ACC-40) ---

  status() { return this.watch.status(seconds()); }
  async check() { this.lastCheck = seconds(); await this.watch.check().catch(() => {}); this.changed(); }
  /** Before anything that needs the service: never with knowledge that is too old. */
  async ready() { if (!this.status().fresh || seconds() - this.lastCheck >= EVERY) await this.check(); return this.status(); }
  async tick() {
    const t = seconds();
    if (t - this.lastCheck >= (this.status().fresh ? EVERY : 30)) await this.check();
    if (this.me.job) await this.look();
    if (this.has && t - this.lastNews >= HOUR) await this.readNews();
  }

  // --- asking the service (ACC-6, ACC-32) ---

  async ask(path, body = {}) {
    const { ok, current } = await this.ready();
    if (!ok) throw new Refused('authority');
    const { address } = current.record, device = this.me.device;
    const post = async (where, value) => {
      let r, o;
      try { r = await read(address + where, { method: 'POST', body: JSON.stringify(value) }); o = strictJson(r.text); } catch { throw new Refused('later'); }
      if (!isObject(o)) throw new Refused('later');
      if (r.status !== 200) throw new Refused(typeof o.error === 'string' ? o.error : 'later', isNumber(o.wait, 1) ? o.wait : undefined);
      return o;
    };
    for (let again = true; ; again = false) {
      const { number } = await post('/v1/number', {}), text = JSON.stringify(body);
      if (!isSecret(number)) throw new Refused('later');
      try {
        return await post(path, { body: text, key: device.key, number, signature: await sign(device.secret, lines('onewanko.account.v1', address, path, number, device.key, await fingerprint(text))) });
      } catch (e) { if (e.error !== 'number' || !again) throw e; }
    }
  }

  async create(label) {
    const { account } = await this.ask('/v1/create', { device: label });
    if (!isSecret(account)) throw new Refused('later');
    Object.assign(this.me, { account, label });
    await this.keep();
    this.lastNews = -Infinity;
    await this.readNews();
  }
  /** A job on the service's own website: `add`, `recover` or `manage`. The app never sees a code, an address or a passkey (ACC-16). `part`: what to show there first. */
  async start(what, label, part = '') {
    const { page, request, code, until } = await this.ask('/v1/open', what === 'manage' ? { for: what } : { for: what, device: label });
    const { address } = this.status().current.record;
    if (typeof page !== 'string' || new URL(page).origin !== address || !isSecret(request) || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new Refused('later');
    this.me.job = { what, request, code, until, page, part, label, state: 'waiting' };
    await this.keep();
    this.changed();
  }
  async look() {
    const { job } = this.me;
    if (!job || this.looking) return;
    this.looking = true;
    try {
      const r = await this.ask('/v1/result', { request: job.request });
      if (this.me.job !== job) return;
      if (r.state === 'waiting' || r.state === 'pending') {
        Object.assign(job, { state: r.state, until: r.until });
        if (job.what === 'manage' && seconds() - this.lastNews >= 15) this.lastNews = -Infinity; // something may be different already
      }
      else {
        this.me.job = null;
        if (r.state === 'done' && job.what !== 'manage' && isSecret(r.account)) { Object.assign(this.me, { account: r.account, label: job.label, worlds: {} }); this.said = 'This device is in your account now.'; }
        else if (r.state === 'refused' && job.what !== 'manage') this.said = 'That didn’t go through. Nothing changed.';
        this.lastNews = -Infinity;
      }
      await this.keep();
    } catch (e) { if (e.error === 'request' || e.error === 'device') { this.me.job = null; await this.keep(); } }
    finally { this.looking = false; }
    if (this.has && this.lastNews === -Infinity) await this.readNews();
    this.changed();
  }
  /**
   * Where the player goes on. For a new device the code comes along after the `#`, which a browser never sends to a server: the page
   * can then say when a picture belongs to another request. For `manage` it never does, because there the code opens something (ACC-17).
   */
  static pageOf({ what, page, code, part }) { return page + (what === 'add' ? '#' + code : part ? '#' + part : ''); }
  async stopWaiting() { this.me.job = null; this.lastNews = -Infinity; await this.keep(); if (this.has) await this.readNews(); this.changed(); }

  /** This device was taken out of the account, or the player wants another one. A used key never comes back (ACC-8). */
  async forget() {
    this.me = { device: await newKey(), account: null, worlds: {}, job: null, seen: [] };
    this.print = await keyFingerprint(this.me.device.key);
    this.news = [];
    this.isProtected = true;
    this.proofs.clear();
    await this.keep();
    await sent.clear(); // it says which worlds the player went to
    this.changed();
  }

  // --- news (ACC-20, IDN-23, IDN-45) ---

  async readNews() {
    this.lastNews = seconds();
    try {
      const { protected: safe, news } = await this.ask('/v1/news');
      if (typeof safe !== 'boolean' || !Array.isArray(news)) return;
      this.isProtected = safe;
      this.news = news.filter((n) => isObject(n) && typeof n.id === 'string' && typeof n.kind === 'string' && isNumber(n.time)).slice(-30);
    } catch (e) {
      if (e.error === 'device') this.gone = true;
      else this.lastNews = seconds() - HOUR + 60;
    }
    this.changed();
  }
  /** What the player hasn't seen. A running recovery comes first and stays until it is over. */
  get unseen() { const urgent = this.news.filter((n) => n.kind === 'recovery'); return [...urgent.reverse(), ...this.news.filter((n) => n.kind !== 'recovery' && !this.me.seen.includes(n.id))]; }
  async seen(ids) { this.me.seen = [...this.me.seen, ...ids].slice(-100); await this.keep(); this.changed(); }
  async pause(recovery) { const { until } = await this.ask('/v1/pause', { recovery }); this.lastNews = -Infinity; await this.readNews(); return until; }

  // --- worlds ---

  fits(d) { return this.has && (d.accepts?.accounts ?? []).includes(this.id); }

  /** A confirmation for this world, checked before it is used. Every world gets its own key (IDN-5, ACC-9, ACC-33). */
  async proof(world) {
    const key = (this.me.worlds[world] ??= await newKey());
    await this.keep();
    let r;
    try { r = await this.ask('/v1/confirm', { world, key: key.key }); }
    catch (e) { if (e.error === 'device') this.gone = true; this.changed(); return { reason: { device: 'removed', authority: 'authority' }[e.error] ?? 'service' }; }
    const jwt = readJwt(r.confirmation), c = jwt?.claims, place = await this.watch.learn(r.permission), { current } = this.status();
    const right = c && place && current && place.fp === current.fp && (await verify(current.record.operator, jwt.signature, jwt.text)) && c.iss === this.id && c.aud === world && c.key === (await keyFingerprint(key.key))
      && c.sub === r.player && isSecret(c.sub) && c.exp === r.until && c.permission === current.number && c.exp > seconds();
    if (!right) return { reason: 'service' };
    this.proofs.set(world, c.exp);
    return {
      until: c.exp, renewAt: Math.min(c.iat + Math.floor((c.exp - c.iat) * 0.75), c.exp - 5), operator: current.record.operator,
      /** The message that answers `prove`. It is signed for this world, this number and exactly this passport. */
      answer: async (kind, number, passport) => ({ type: 'passport', passport, confirmation: r.confirmation, permission: r.permission, key: key.key, signature: await sign(key.secret, await entryLines(kind, world, number, key.key, r.confirmation, passport)) }),
    };
  }
  /** Does this proof still count, as far as the app knows? */
  stands(proof) { const s = this.status(); return seconds() < proof.until && (s.ok || s.why === 'none') && !s.stopped.has(proof.operator); }
}
