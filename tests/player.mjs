// A player without a browser, for tests against a network that really runs. It makes an account, crosses a bridge and plays,
// with the same messages as the app. `net` says where the parts are: { accounts: { address, port }, worlds: [{ address, port }] }.
// The address is the public one, the port is the door on this computer. `source` is the visitor's address that a proxy would add.
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { WebSocket } from 'ws';
import { entryLines } from '../shared/entry.mjs';
import { fingerprint, lines, newKey, sign } from '../shared/text.mjs';

const agent = new http.Agent({ keepAlive: true, maxSockets: 400 });
const PASSPORT = (name) => JSON.stringify({ protocol: '0.6', name, device: 'computer' });
const host = (to) => new URL(to.address).host;

export function post(to, path, value, source) {
  const body = JSON.stringify(value);
  return new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port: to.port, path, method: 'POST', agent, headers: { host: host(to), 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...(source ? { 'x-forwarded-for': source } : {}) } }, (res) => {
      let text = '';
      res.setEncoding('utf8'); res.on('data', (d) => (text += d)); res.on('error', no);
      res.on('end', () => { let o = {}; try { o = JSON.parse(text); } catch { /* the status says enough */ } ok({ ...o, status: res.statusCode }); });
    });
    r.setTimeout(30000, () => r.destroy(new Error('no answer in 30 seconds')));
    r.on('error', no); r.end(body);
  });
}

export class Player {
  static async make(net, { name = 'Robin', source, device } = {}) { return Object.assign(new Player(), { net, name, source, device: device ?? (await newKey()), keys: new Map(), frames: 0, gaps: [] }); }
  /** Asks the account service something, as this device. */
  async say(path, body = {}) {
    const to = this.net.accounts, n = await post(to, '/v1/number', {}, this.source);
    if (n.status !== 200) return n;
    const text = JSON.stringify(body);
    return post(to, path, { body: text, key: this.device.key, number: n.number, signature: await sign(this.device.secret, lines('onewanko.account.v1', to.address, path, n.number, this.device.key, await fingerprint(text))) }, this.source);
  }
  create() { return this.say('/v1/create', { device: 'Computer' }); }
  async confirm(world) {
    const key = this.keys.get(world.address) ?? (await newKey());
    this.keys.set(world.address, key);
    return Object.assign(await this.say('/v1/confirm', { world: world.address, key: key.key }), { key });
  }
  /** Through the entrance. `paper` is a confirmation, and without one the player is a guest. Gives 'arrived' or the reason why not. */
  async enter(world, paper = null) {
    const passport = PASSPORT(this.name), got = [], waiting = [];
    const socket = (this.line = new WebSocket(`ws://127.0.0.1:${world.port}/enter`, { headers: { host: host(world), ...(this.source ? { 'x-forwarded-for': this.source } : {}) }, perMessageDeflate: false }));
    const give = (m) => (waiting.length ? waiting.shift()(m) : got.push(m)), next = () => new Promise((ok) => { if (got.length) return ok(got.shift()); waiting.push(ok); });
    socket.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'pong') { this.pong?.(); this.pong = null; } else give(m); });
    socket.on('error', () => give({ type: 'broken' })); socket.on('close', () => { this.closed = true; give({ type: 'closed' }); });
    const late = setTimeout(() => socket.terminate(), 30000), say = (m) => socket.readyState === 1 && socket.send(JSON.stringify(m));
    this.closed = false;
    try {
      const open = await new Promise((ok) => { socket.once('open', () => ok(true)); socket.once('close', () => ok(false)); });
      if (!open) return 'closed';
      say(paper ? { type: 'enter', kind: 'account' } : { type: 'enter', kind: 'guest', passport });
      let m = await next();
      if (m.type === 'prove') {
        say({ type: 'passport', passport, confirmation: paper.confirmation, permission: paper.permission, key: paper.key.key, signature: await sign(paper.key.secret, await entryLines('enter', world.address, m.number, paper.key.key, paper.confirmation, passport)) });
        m = await next();
      }
      if (m.type !== 'reserved') return m.reason ?? m.type;
      this.ticket = m.ticket; this.world = world;
      say({ type: 'arrive', crossing: m.crossing, attempt: 1 });
      m = await next();
      if (m.type !== 'arrived') return m.reason ?? m.type;
      this.alive = setInterval(() => this.ping().catch(() => {}), 10000);
      return 'arrived';
    } finally { clearTimeout(late); }
  }
  /** How many milliseconds a sign of life takes, there and back. */
  ping() { const t = performance.now(); return new Promise((ok, no) => { if (this.line?.readyState !== 1) return no(new Error('not here')); this.pong = () => ok(performance.now() - t); this.line.send('{"type":"ping"}'); }); }
  /** Moves around, ten times each second, and hears where the others are. */
  play(every = 100) {
    const s = (this.game = new WebSocket(`ws://127.0.0.1:${this.world.port}/play`, { headers: { host: host(this.world), ...(this.source ? { 'x-forwarded-for': this.source } : {}) }, perMessageDeflate: false }));
    let last = 0, a = Math.random() * 6.28;
    s.on('error', () => {});
    s.on('open', () => { s.send(JSON.stringify({ ticket: this.ticket })); this.moving = setInterval(() => { a += 0.02; if (s.readyState === 1) s.send(JSON.stringify([+(Math.cos(a) * 300).toFixed(1), 12.5, +(Math.sin(a) * 300).toFixed(1), +a.toFixed(2), 0, 0])); }, every); });
    s.on('message', (d) => { const t = performance.now(); if (last) this.gaps.push(t - last); last = t; this.frames++; this.heard = (this.heard ?? 0) + d.length; });
  }
  leave() {
    clearInterval(this.alive); clearInterval(this.moving);
    this.game?.close();
    if (this.line?.readyState === 1) { this.line.send('{"type":"leave"}'); const l = this.line; setTimeout(() => l.terminate(), 500).unref(); }
  }
}
export const done = () => agent.destroy();
