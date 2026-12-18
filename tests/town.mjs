// A whole small network for the tests: holders, three sources, a backup holder, two mail providers and an account service.
// The servers are real, the clock is not.
import { createHash, generateKeyPairSync, sign as nodeSign } from 'node:crypto';
import { createServer } from 'node:net';
import { createAccounts } from '../accounts/service.mjs';
import { createSource } from '../authority/source.mjs';
import { createHolder } from '../backup/holder.mjs';
import { createProvider } from '../mail/provider.mjs';
import { request } from '../shared/net.mjs';
import { DAY, fingerprint, lines, newKey, random, sign, toText } from '../shared/text.mjs';
import { newBox } from '../shared/seal.mjs';
import { Watch } from '../shared/watch.mjs';
import { Clock, Holders, T0, memory } from './kit.mjs';

const b64 = (b) => Buffer.from(b).toString('base64url');
export const read = (url) => request(url, { local: true });
export const post = async (url, value, headers) => {
  const r = await request(url, { method: 'POST', body: JSON.stringify(value), headers, local: true, max: 64 << 20 });
  return { status: r.status, ...JSON.parse(r.text || '{}') };
};

/** Twenty ports that no other test uses. The last one stays taken as long as this town is there, so that tests in other programs see it. */
async function block() {
  for (;;) {
    const base = 23000 + Math.floor(Math.random() * 200) * 20, lock = createServer();
    if (await new Promise((ok) => { lock.on('error', () => ok(false)); lock.listen(base + 19, '127.0.0.1', () => ok(true)); })) return { base, close: () => new Promise((done) => lock.close(done)) };
  }
}

export class Town {
  static async make(options = {}) {
    const t = new Town(), ports = await block();
    Object.assign(t, { clock: options.clock ?? new Clock(), base: ports.base, stops: [], down: new Set(), holders: options.holders ?? (await Holders.make()) });
    t.keep(ports);
    const { clock, holders } = t, pin = holders.pin;
    t.sources = [0, 1, 2].map((i) => `http://localhost:${t.base + 1 + i}`);
    t.books = [];
    for (let i = 0; i < 3; i++) t.books.push(t.keep(await createSource({ port: t.base + 1 + i, services: [pin], store: memory(), now: clock.now, local: true })));
    t.pin = { ...pin, sources: t.sources };
    t.operator = await newKey();
    t.address = `http://localhost:${t.base + 4}`;
    t.first = await holders.permission({ operator: t.operator.key, address: t.address, start: clock.t });
    await t.publish('permission', t.first);
    t.holderKey = await newKey();
    t.box = await newBox();
    t.holderStore = memory();
    const watched = async () => { const w = await t.watch(); await w.check(); return w; };
    t.watchers = { holder: await watched(), mail: await watched(), service: await watched() };
    t.keep(await createHolder({ port: t.base + 5, me: t.holderKey, box: t.box, watch: t.watchers.holder, store: t.holderStore, now: clock.now }));
    t.holder = { address: `http://localhost:${t.base + 5}`, key: t.holderKey.key, box: t.box.key };
    t.providers = {};
    t.mails = {};
    for (const [i, name] of ['Local mailbox', 'Second mailbox'].entries()) {
      const me = await newKey(), store = memory();
      t.keep(await createProvider({ port: t.base + 6 + i, me, watch: t.watchers.mail, store, now: clock.now, name }));
      t.providers[name] = { address: `http://localhost:${t.base + 6 + i}`, key: me.key };
      t.mails[name] = store;
    }
    t.store = memory();
    t.accounts = await t.serviceAt({ port: t.base + 4, address: t.address, operator: t.operator, watch: t.watchers.service, store: t.store, ...options.service });
    return t;
  }
  keep(node) { this.stops.push(node); return node; }
  watch(store = memory()) { return Watch.open({ pin: this.pin, read, store, now: this.clock.now, local: true }); }
  async publish(type, record, which = [0, 1, 2]) { for (const i of which) await this.books[i].publish(this.holders.service, type, record); }
  ask = async (url, value) => {
    if ([...this.down].some((d) => url.startsWith(d))) throw new Error('down');
    const { status, ...rest } = await post(url, value);
    if (status !== 200) throw Object.assign(new Error(rest.error), { status });
    return rest;
  };
  async serviceAt(o) {
    return this.keep(await createAccounts({ now: this.clock.now, holder: this.holder, providers: this.providers, ask: (url, value) => this.ask(url, value), local: true, limits: { create: 1000, open: 1000, recover: 1000 }, ...o }));
  }
  async check() { for (const w of Object.values(this.watchers)) await w.check(); }
  /** Time goes by for everybody, and the newest permission is renewed on time. */
  async go(seconds) {
    while (seconds > 0) {
      const step = Math.min(seconds, 5 * DAY);
      this.clock.go(step);
      seconds -= step;
      const chain = this.watchers.service.judge().chain, last = chain.at(-1);
      if (last.record.end - this.clock.t < 7 * DAY) {
        const r = await this.holders.permission({ number: last.number + 1, before: last.fp, operator: last.record.operator, address: last.record.address, start: this.clock.t });
        await this.publish('permission', r);
      }
      await this.check();
    }
    await this.accounts.tick();
  }
  /** The newest code in a mailbox. Waits until there is one that wasn't read yet. */
  async code(to, name = 'Local mailbox') {
    this.mailRead ??= {};
    for (let i = 0; i < 100; i++) {
      const code = /code is (\d{4} \d{4})/.exec(this.mails[name].get()?.find((m) => m.to === to && /code is/.test(m.subject))?.subject)?.[1];
      if (code && this.mailRead[name] !== code) return (this.mailRead[name] = code);
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('no new code in the mailbox');
  }
  /** Waits until a mail with these words has arrived. */
  async mail(words, name = 'Local mailbox') {
    for (let i = 0; i < 100; i++) { const m = this.mails[name].get()?.find((x) => words.test(x.subject)); if (m) return m; await new Promise((r) => setTimeout(r, 20)); }
    throw new Error('no mail with ' + words);
  }
  async stop() { for (const s of this.stops) await s.close(); }
}

/** A device of a player, speaking to the service as an app does. */
export class Phone {
  static async make(town, label = 'Computer', service = town.accounts) { const p = new Phone(); Object.assign(p, { town, label, service, device: await newKey() }); return p; }
  async envelope(path, body, { address = this.service.address, number, device = this.device } = {}) {
    number ??= (await post(this.service.address + '/v1/number', {})).number;
    const text = JSON.stringify(body);
    return { body: text, key: device.key, number, signature: await sign(device.secret, lines('onewanko.account.v1', address, path, number, device.key, await fingerprint(text))) };
  }
  async say(path, body = {}, options) { return post(this.service.address + path, await this.envelope(path, body, options)); }
  create() { return this.say('/v1/create', { device: this.label }); }
  /** A confirmation for a world, with this device's own key for it. */
  async confirm(world, key) { this.worlds ??= {}; const k = (this.worlds[world] = key ?? this.worlds[world] ?? (await newKey())); return { ...(await this.say('/v1/confirm', { world, key: k.key })), key: k }; }
  async open(what) { const r = await this.say('/v1/open', { for: what, ...(what === 'manage' ? {} : { device: this.label }) }); if (r.error) throw new Error(r.error); this.job = r; return new Page(this.service, r.page.split('/').at(-1), r.code); }
  result(request = this.job.request) { return this.say('/v1/result', { request }); }
}

/** The service's website, as somebody's browser uses it. */
export class Page {
  constructor(service, page, code) { Object.assign(this, { service, page, code }); }
  async do(name, value = {}) {
    const r = await post(`${this.service.address}/site/${name}`, { page: this.page, view: this.view, ...value }, { origin: this.service.address });
    if (r.error) throw new Error(r.text ?? r.error);
    return r;
  }
  async unlock(passkey) {
    const r = passkey ? await this.do('prepare', { action: 'see' }).then((q) => this.do('unlock', { id: q.id, answer: passkey.yes(q) })) : await this.do('unlock', { code: this.code });
    this.view = r.view;
    return this;
  }
  /** Prepares a change, and says yes to it. */
  async change(passkey, action, params, more = {}) {
    const q = await this.do('prepare', { action, params });
    return this.do('act', { id: q.id, answer: passkey?.yes(q), made: more.make?.(q) });
  }
}

/** A passkey that lives in this test. It signs like a real one. */
export class Passkey {
  constructor(service) {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    Object.assign(this, { origin: service.address, rp: new URL(service.address).hostname, id: random(), secret: privateKey, jwk: publicKey.export({ format: 'jwk' }), counter: 0, flags: 5 });
  }
  client(type, challenge) { return Buffer.from(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false })); }
  data(flags, extra = Buffer.alloc(0)) { const n = Buffer.alloc(5); n[0] = flags; n.writeUInt32BE(++this.counter, 1); return Buffer.concat([createHash('sha256').update(this.rp).digest(), n, extra]); }
  yes(q) {
    const client = this.client('webauthn.get', q.challenge), data = this.data(this.flags);
    return { id: this.id, clientData: b64(client), data: b64(data), signature: b64(nodeSign('sha256', Buffer.concat([data, createHash('sha256').update(client).digest()]), this.secret)) };
  }
  make(q) {
    const id = Buffer.from(this.id, 'base64url'), x = Buffer.from(this.jwk.x, 'base64url'), y = Buffer.from(this.jwk.y, 'base64url');
    const cose = Buffer.concat([Buffer.from([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32]), x, Buffer.from([0x22, 0x58, 32]), y]);
    const data = this.data(0x45, Buffer.concat([Buffer.alloc(16), Buffer.from([0, id.length]), id, cose]));
    const str = (s) => Buffer.concat([Buffer.from([0x60 + s.length]), Buffer.from(s)]);
    const all = Buffer.concat([Buffer.from([0xa3]), str('fmt'), str('none'), str('attStmt'), Buffer.from([0xa0]), str('authData'), Buffer.from([0x58, data.length]), data]);
    return { id: this.id, clientData: b64(this.client('webauthn.create', q.create)), attestation: b64(all) };
  }
}

/** A new account with a passkey, and with an email address when one is given. */
export async function protectedAccount(town, { email, check = true, label = 'Computer', service = town.accounts } = {}) {
  const phone = await Phone.make(town, label, service), passkey = new Passkey(service), { account } = await phone.create();
  const page = await (await phone.open('manage')).unlock();
  await page.change(null, 'protect', {}, { make: (q) => passkey.make(q) });
  if (email) {
    const p = await (await phone.open('manage')).unlock(passkey);
    await p.do('mail', { address: email });
    await p.change(passkey, 'email', { address: email, code: await town.code(email) });
    if (!check) await p.change(passkey, 'check', { on: false });
  }
  town.clock.go(1);
  return { phone, passkey, account };
}
export { T0, toText };
