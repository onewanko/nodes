// The connection with one world, from asking to enter until leaving (chapter 09).
import { MAX_BYTES, isObject, isSecret, isWhole, strictJson } from './strict.mjs';
import { look, now, until } from './clock.js';
import { connect } from './sent.js';

const KNOWN = {
  reserved: (m) => isSecret(m.crossing) && isSecret(m.ticket) && isWhole(m.seconds, 30, 300),
  arrived: (m) => isSecret(m.crossing),
  refused: (m) => typeof m.reason === 'string',
  ended: (m) => typeof m.reason === 'string',
  pong: () => true,
  prove: (m) => isSecret(m.number),
  renewed: () => true,
};
// Known messages that only go from app to world, and answers that belong only to a question that was just asked.
const ELSEWHERE = ['enter', 'arrive', 'ping', 'leave', 'passport', 'renew'];
const ASKED = ['reserved', 'prove', 'renewed'];
const bytes = (s) => new TextEncoder().encode(s).length;

export class Visit {
  /** `tell.back()` after a short break, `tell.over(reason)` when the world or a long break ended the visit. */
  constructor(address, tell) {
    this.address = address;
    this.tell = tell;
    this.socket = null; // only the newest connection counts (MSG-25)
    this.crossing = this.ticket = null;
    this.attempt = 0;
    this.arrived = false; // in the world, also during a short break
    this.comingBack = false;
    this.unanswered = false;
    this.over = false;
    this.waiter = null;
    this.heard = this.nextPing = 0;
  }

  get isOpen() { return this.socket?.readyState === 1; }
  get isHere() { return this.arrived && !this.comingBack && !this.over; }

  // --- one connection ---

  /** Opens a new connection in place of the old one. False when it isn't open within 5 seconds (MSG-63). */
  async open(end) {
    this.drop();
    const { socket, say } = connect(this.address);
    this.socket = socket;
    this.say = say;
    let result;
    const done = new Promise((r) => { result = r; });
    const limit = until(Math.min(now() + 5000, end));
    limit.then(() => result(false));
    socket.onopen = () => result(this.socket === socket);
    socket.onmessage = (e) => { look(); if (this.socket === socket) this.receive(e.data); };
    socket.onclose = () => { look(); result(false); if (this.socket === socket) { this.socket = null; this.lost(); } };
    const open = await done;
    limit.stop();
    if (!open && this.socket === socket) this.drop();
    return open;
  }
  drop() { const s = this.socket; this.socket = null; s?.close(); }
  send(m) { if (this.isOpen) this.say(m); }

  receive(data) {
    let m;
    try {
      if (typeof data !== 'string' || bytes(data) > MAX_BYTES) throw 0;
      m = strictJson(data);
      if (!isObject(m) || typeof m.type !== 'string' || ELSEWHERE.includes(m.type)) throw 0;
      if (!Object.hasOwn(KNOWN, m.type)) return;
      if (!KNOWN[m.type](m)) throw 0;
      if (ASKED.includes(m.type) && !this.waiter?.types.includes(m.type)) throw 0;
      if (m.type === 'arrived' && m.crossing !== this.crossing) throw 0;
    } catch { m = { type: 'refused', reason: 'invalid' }; this.send({ type: 'leave' }); }
    this.heard = now();
    if (this.waiter?.types.includes(m.type)) return this.answer(m);
    if (m.type === 'refused' || m.type === 'ended') this.end(m.reason);
  }
  answer(m) { const w = this.waiter; this.waiter = null; w.stop(); w.done(m); }

  /** The next message of one of these types, `{ type: 'lost' }` when the connection breaks, or null at `end`. */
  next(types, end) {
    return new Promise((done) => {
      const limit = until(end), w = (this.waiter = { types, done, stop: limit.stop });
      limit.then(() => { if (this.waiter === w) { this.waiter = null; done(null); } });
    });
  }
  lost() {
    if (this.waiter) return this.answer({ type: 'lost' });
    if (this.isHere) this.comeBack(now());
  }

  // --- the visit ---

  /**
   * Asks for a place. Gives the number of seconds, or the reason why not. `passport` is text. `proof` has the confirmation of an
   * account and signs the world's number (MSG-43, MSG-44). Without it the player comes as a guest.
   */
  async enter(passport, proof = null) {
    const end = now() + 10000;
    if (!(await this.open(end))) return 'closed';
    if (this.over) return 'over';
    if (proof) {
      const { socket } = this;
      this.send({ type: 'enter', kind: 'account' });
      const p = await this.next(['prove', 'refused', 'ended'], end);
      if (p?.type !== 'prove') return p && p.type !== 'lost' ? p.reason : 'closed';
      const answer = await proof.answer('enter', p.number, passport);
      if (this.over) return 'over';
      if (this.socket !== socket) return 'closed';
      this.send(answer);
    } else this.send({ type: 'enter', kind: 'guest', passport });
    const m = await this.next(['reserved', 'refused', 'ended'], end);
    if (m?.type !== 'reserved') return m && m.type !== 'lost' ? m.reason : 'closed';
    this.crossing = m.crossing;
    this.ticket = m.ticket;
    return m.seconds;
  }

  /** Says "I'm here" until the world answers (MSG-11 to MSG-13). Also used for coming back after a break. */
  async arrive(end) {
    let open = this.isOpen;
    while (!this.over && now() < end) {
      if (!open && !(await this.open(end))) {
        if (this.over) break;
        this.unanswered = true;
        await until(Math.min(now() + 1000, end));
        continue;
      }
      if (this.over) break;
      open = false;
      this.attempt++;
      this.send({ type: 'arrive', crossing: this.crossing, attempt: this.attempt });
      const m = await this.next(['arrived', 'refused', 'ended'], Math.min(now() + 3000, end));
      if (this.over) break;
      if (m?.type === 'arrived') {
        this.unanswered = this.comingBack = false;
        this.arrived = true;
        this.nextPing = now() + 5000;
        return 'arrived';
      }
      if (m && m.type !== 'lost') return m.reason;
      this.unanswered = true;
      if (m) await until(Math.min(now() + 1000, end));
    }
    return 'unknown';
  }

  async comeBack(since) {
    this.comingBack = true;
    const end = since + 30000;
    await until(Math.min(now() + 1000, end));
    const result = await this.arrive(end);
    if (this.over) return;
    if (result === 'arrived') this.tell.back();
    else this.end(result);
  }

  /** Stays longer with a new confirmation (MSG-51 to MSG-55). True when the world took it. */
  async renew(passport, proof) {
    if (!this.isHere || this.waiter || !this.isOpen) return false;
    const { socket } = this;
    let m = null;
    for (const want of ['prove', 'renewed']) {
      this.send(want === 'prove' ? { type: 'renew' } : await proof.answer('renew', m.number, passport));
      if (!this.isHere || this.socket !== socket) return false; // the connection broke: after coming back it starts again
      m = await this.next([want, 'refused', 'ended'], now() + 3000);
      if (this.over) return false;
      if (m?.type === want) continue;
      if (m && m.type !== 'lost') { this.end(m.reason); return false; }
      this.drop();
      this.comeBack(now());
      return false;
    }
    return true;
  }

  tick(t) {
    if (!this.isHere) return;
    if (t - this.heard >= 12000) { this.drop(); this.comeBack(this.heard + 12000); }
    else if (t >= this.nextPing) { this.send({ type: 'ping' }); this.nextPing = t + 5000; }
  }

  end(reason) { if (this.over) return; this.stop(); this.tell.over(reason); }
  /** Says goodbye when there is a connection, and never listens again. */
  leave() { if (this.over) return; this.send({ type: 'leave' }); this.stop(); }
  stop() { this.over = true; this.drop(); if (this.waiter) this.answer(null); }
}
