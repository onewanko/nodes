// The entrance: one WebSocket connection of one app, as in chapter 09 of the protocol. For guests and for accounts.
import { Credits, MAX_BYTES, isObject, isSecret, isWhole, playerName, strictJson } from '../shared/strict.mjs';
import { isPassportMessage } from '../shared/entry.mjs';
import { random } from '../shared/text.mjs';

const SPEAKS = ['0.6'], PROOF = 12000;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// What this world understands, with the fields that each message needs.
const KNOWN = {
  enter: (m) => m.kind === 'account' || (m.kind === 'guest' && typeof m.passport === 'string'),
  passport: isPassportMessage,
  arrive: (m) => isSecret(m.crossing) && isWhole(m.attempt, 1),
  renew: () => true,
  ping: () => true,
  leave: () => true,
};
// Messages of the protocol that only go from world to app.
const ELSEWHERE = ['prove', 'reserved', 'arrived', 'refused', 'ended', 'pong', 'renewed'];

class Broken extends Error {}

export class Entrance {
  /** `world` has `places`, `speaks`, `admitAfter`, `guests`, `origin` and `services` (or null when it takes no accounts). */
  constructor(socket, source, world) {
    Object.assign(this, { socket, source, world, phase: 'new', visit: null, number: null }); // new, proving, checking, waiting, reserved, arrived, over
    this.credits = new Credits(performance.now());
    this.late = setTimeout(() => this.hangUp(), 10000);
    socket.on('message', (data, binary) => this.receive(data, binary));
    socket.on('close', () => this.gone());
    socket.on('error', () => {});
  }

  receive(data, binary) {
    if (this.phase === 'over') return;
    try {
      if (!this.credits.take(performance.now())) throw new Broken('too many');
      if (binary || data.length > MAX_BYTES) throw new Broken('too big, or not text');
      let m;
      try { m = strictJson(utf8.decode(data)); } catch { throw new Broken('not JSON'); }
      if (!isObject(m) || typeof m.type !== 'string') throw new Broken('no type');
      if (ELSEWHERE.includes(m.type)) throw new Broken('not now');
      if (!Object.hasOwn(KNOWN, m.type)) return; // unknown types don't matter (MSG-36)
      if (!KNOWN[m.type](m)) throw new Broken('a wrong value');
      this[m.type](m)?.catch((error) => this.wrong(error)); // checking a passport takes a moment
    } catch (error) { this.wrong(error); }
  }
  /** Whatever somebody sends, it ends only this connection and never the world. */
  wrong(error) {
    if (!(error instanceof Broken)) console.error(error);
    if (this.phase !== 'over') this.fail('invalid');
  }
  /** No more, also for the visit when this connection owns it. */
  fail(reason) {
    const { visit } = this;
    this.sayNo(reason);
    if (visit && visit.owner === this) this.world.places.close(visit);
  }

  /** The fields that this world uses. Everything in a passport is a claim by a stranger (BRG-13). */
  player(text) {
    let pass;
    try { pass = strictJson(text); } catch { throw new Broken('passport'); }
    if (!isObject(pass) || typeof pass.protocol !== 'string' || typeof pass.name !== 'string') throw new Broken('passport');
    if (!(this.world.speaks ?? SPEAKS).includes(pass.protocol)) return null;
    if (pass.device !== 'computer' && pass.device !== 'phone') throw new Broken('passport');
    return { name: playerName(pass.name), device: pass.device };
  }
  /** A fresh number, for one proof on this connection (MSG-43). */
  prove() { this.number = { value: random(), until: performance.now() + PROOF }; this.send({ type: 'prove', number: this.number.value }); }

  enter(m) {
    if (this.phase !== 'new') throw new Broken('not now');
    this.world.places.count.entries++;
    const { services, guests } = this.world;
    if (m.kind === 'account') {
      this.started('proving');
      if (!services) return this.sayNo('account');
      this.prove();
      this.proof = setTimeout(() => this.sayNo('account'), PROOF);
      return;
    }
    this.started('waiting');
    if (!guests) return this.sayNo('guest');
    const player = this.player(m.passport);
    if (!player) return this.sayNo('version');
    this.place(player, null);
  }
  place(player, account, text) {
    const admit = () => {
      if (this.phase !== 'waiting') return; // the player left in the meantime
      const visit = this.world.places.reserve(player, this.source, this, account);
      if (typeof visit === 'string') return this.sayNo(visit);
      this.visit = visit;
      visit.passport = text;
      this.phase = 'reserved';
      this.send({ type: 'reserved', crossing: visit.crossing, ticket: visit.ticket, seconds: this.world.places.seconds });
    };
    if (this.world.admitAfter) this.thinking = setTimeout(admit, this.world.admitAfter);
    else admit();
  }

  /** The answer to `prove`: at the entrance, or to stay longer. */
  async passport(m) {
    const renewing = this.phase === 'arrived', { number } = this, { services, origin, places } = this.world;
    if (!number || (!renewing && this.phase !== 'proving')) throw new Broken('not now');
    this.number = null;
    const fresh = performance.now() < number.until;
    if (renewing) {
      if (!this.here()) return;
      this.visit.heard = places.now(); // a valid message at the right moment is a sign of life (MSG-64)
      const { visit } = this, r = fresh && m.passport === visit.passport ? await services.check(m, { kind: 'renew', world: origin, number: number.value, visit: visit.account }).catch(() => null) : null;
      if (this.phase !== 'arrived' || visit.owner !== this || !places.find(visit.crossing)) return; // replaced or over in the meantime
      if (!r?.ok) return this.fail('account');
      Object.assign(visit.account, { jti: r.jti, until: r.until, operator: r.operator });
      return this.send({ type: 'renewed' });
    }
    clearTimeout(this.proof);
    this.phase = 'checking';
    const player = this.player(m.passport);
    if (!player) return this.sayNo('version');
    const r = fresh ? await services.check(m, { world: origin, number: number.value }).catch(() => null) : null;
    if (this.phase !== 'checking') return; // cancelled while this was checked
    if (!r?.ok) return this.sayNo('account'); // and not why (MSG-44)
    this.phase = 'waiting';
    this.place(player, { iss: r.iss, sub: r.sub, key: r.key, jti: r.jti, until: r.until, operator: r.operator }, m.passport);
  }

  arrive(m) {
    const { places } = this.world;
    if (!['new', 'reserved', 'arrived'].includes(this.phase)) throw new Broken('not now');
    if (this.visit && this.visit.crossing !== m.crossing) throw new Broken('another visit');
    if (this.phase === 'new') this.started('arriving');
    const visit = places.find(m.crossing);
    if (this.phase === 'over') return;
    if (!visit) return this.sayNo('gone');
    if (m.attempt > visit.attempt) {
      visit.attempt = m.attempt;
      visit.heard = places.now();
      const before = visit.owner;
      visit.owner = this;
      this.visit = visit;
      if (before !== this) before?.sayNo('moved');
      places.arrive(visit);
    } else if (visit.owner !== this) return this.sayNo('moved');
    // The same attempt once more on the owning connection: the same answer, and nothing else changes (MSG-64).
    this.phase = 'arrived';
    this.send({ type: 'arrived', crossing: visit.crossing });
  }

  renew() {
    if (this.phase !== 'arrived' || !this.visit.account) throw new Broken('not now');
    if (!this.here()) return;
    this.visit.heard = this.world.places.now();
    this.prove(); // an earlier number is worth nothing now (MSG-55)
  }
  ping() {
    if (this.phase !== 'reserved' && this.phase !== 'arrived') throw new Broken('not now');
    if (!this.here()) return;
    if (this.visit.arrived) this.visit.heard = this.world.places.now();
    this.send({ type: 'pong' });
  }
  here() {
    const visit = this.world.places.find(this.visit.crossing);
    if (!visit && this.phase !== 'over') this.sayNo('gone');
    return !!visit;
  }

  leave() {
    if (this.phase === 'new') throw new Broken('not now');
    const { visit } = this;
    this.hangUp();
    if (visit && visit.owner === this) this.world.places.close(visit);
  }

  /** The place was freed. Before arriving that happens without a message (MSG-9). */
  visitClosed(visit, reason) {
    if (visit.arrived) this.sayNo(reason);
  }

  started(phase) { clearTimeout(this.late); this.phase = phase; }

  sayNo(reason) {
    if (this.phase === 'over') return;
    this.send({ type: this.phase === 'arrived' || reason === 'moved' ? 'ended' : 'refused', reason });
    this.hangUp();
  }

  send(m) { if (this.socket.readyState === 1) this.socket.send(JSON.stringify(m)); }

  hangUp() { this.gone(); this.socket.close(); }

  /** A lost connection alone changes nothing about the visit (MSG-64). */
  gone() { this.phase = 'over'; this.number = null; clearTimeout(this.late); clearTimeout(this.thinking); clearTimeout(this.proof); }
}
