// Going from one world to another, and what happens when a world or a connection disappears (chapters 03, 06 and 09).
import { commonVersion, device, fitsDevice, isOrigin, readDescription, sameWorld, tooClose } from './world.js';
import { every, now, until } from './clock.js';
import { playerName, plain } from './strict.mjs';
import { Visit } from './visit.js';
import { Frame } from './frame.js';

const SAID = {
  full: 'This world is full right now.',
  version: 'This app and world share no supported crossing version.',
  feature: 'This app can’t show this world yet.',
  guest: 'This world needs an account. Guests can’t enter.',
  account: 'Your account could not be confirmed. Try again.',
  avatar: 'This world can’t show your character. Choose another one to enter.',
  banned: 'This world doesn’t let you in.',
  closed: 'This world is closed right now.',
  gone: 'That took too long. Try crossing again.',
  expired: 'Your account confirmation ended. Sign in again.',
  invalid: 'Something went wrong between this app and this world.',
  elsewhere: 'You are in this world on another device now.',
  // From the app itself:
  unknown: 'This world doesn’t answer any more.',
  slow: 'This world took too long to open.',
  device: 'This world doesn’t work on this device.',
  close: 'This address is too close to the app’s own address. It can’t be locked in safely.',
  here: 'You are already in this world.',
  blocked: 'You blocked this world.',
  signin: 'This world needs an account that it knows. You can make one under “Account”.',
  service: 'Your account service doesn’t answer right now, so it can’t confirm you.',
  authority: 'The app can’t check right now who runs your account service, so your account is paused.',
  removed: 'This device no longer belongs to your account.',
};
const words = (reason) => (Object.hasOwn(SAID, reason) ? SAID[reason] : 'This world doesn’t let you in right now.');

// After these the player may come in as a guest instead, but only when they say so (BRG-29, APP-20).
const ACCOUNT = ['account', 'expired', 'service', 'authority', 'removed'];
const NOBODY = { blocked: () => false, fits: () => false, has: false };

/** `view` shows things: `draw(journey)`, `say(text, origin)` and `ask(question)`, which gives a promise of yes or no. */
export class Journey {
  constructor(view, name, me = NOBODY) {
    this.view = view;
    this.name = name;
    this.me = me; // the player's account and blocked worlds: `blocked(origin)`, `fits(description)`, `proof(origin)`, `stands(proof)`
    this.home = null; // the first world entered (BRG-21)
    this.here = null; // the world the player is in: { origin, d, visit, frame }
    this.next = null; // the world the player is going to
    this.step = null; // 'checking' or 'asking', before a crossing starts
    this.lost = null; // the connection-lost screen: { origin, reasons }
    this.choice = 0; // goes up with every choice of the player, so that older work stops
    this.places = new Set(); // everything that still needs its heartbeat
    this.approved = new Map();
    this.links = new Map(); // plain links by their origin, for "try again"
    every((t) => this.tick(t));
  }

  get state() {
    if (this.step) return this.step;
    if (this.lost) return 'lost';
    if (this.next) return this.next.sure ? 'asking' : 'loading';
    return this.here ? 'in' : 'start';
  }
  draw() { this.view.draw(this); }

  // --- choosing ---

  /** The player chose a world by its address, a bridge, home or "try again". `as` is 'guest' when they chose that just now. */
  async go(origin, as = null) {
    const mine = this.choose();
    if (this.here?.origin === origin) { this.view.say(words('here'), origin); return this.draw(); }
    if (this.me.blocked(origin)) return this.stayed(origin, 'blocked');
    this.step = 'checking';
    this.draw();
    const stop = new AbortController();
    this.stopReading = () => stop.abort();
    const d = await readDescription(origin, stop.signal);
    if (this.choice !== mine) return;
    const why = !d ? 'closed' : tooClose(origin) ? 'close' : !fitsDevice(d.devices) ? 'device' : d.enter && !commonVersion(d.protocol) ? 'version' : d.enter && !d.accepts.guests && !this.me.fits(d) ? (d.accepts.accounts?.length && this.me.service ? 'signin' : 'guest') : null;
    if (why) return this.stayed(origin, why);
    const known = this.approved.get(origin), account = !!d.enter && this.me.fits(d);
    as ??= account ? known?.as ?? 'account' : 'guest';
    if (!sameWorld(known?.d, d) || known.as !== as) {
      this.step = 'asking';
      this.draw();
      const yes = await this.view.ask({ kind: 'world', origin, d, as, choice: account && d.accepts.guests });
      if (this.choice !== mine) return;
      if (!yes) return this.stayed(origin, null);
      if (yes !== true) as = yes;
      this.approved.set(origin, { d, as });
    }
    this.step = null;
    this.start({ origin, address: origin + '/', d, as, level: d.enter ? 3 : 1 });
  }

  /** A web game without a description. The player has to choose this separately (MSG-58). */
  async goPlain(address) {
    const mine = this.choose(), { origin } = new URL(address);
    this.links.set(origin, address);
    if (tooClose(origin)) return this.stayed(origin, 'close');
    this.step = 'asking';
    this.draw();
    const yes = await this.view.ask({ kind: 'plain', origin, address });
    if (this.choice !== mine) return;
    if (!yes) return this.stayed(origin, null);
    this.step = null;
    this.start({ origin, address, d: { name: new URL(address).host, permissions: [] }, level: 0 });
  }

  /** A new choice ends everything that was still going on, except a working visit. */
  choose() {
    this.choice++;
    this.stopReading?.();
    this.view.close();
    this.step = null;
    this.drop(this.next);
    this.next = null;
    if (this.lost && this.here) { this.farewell(this.here); this.here = null; }
    return this.choice;
  }
  /** Nothing was opened. The player is still where they were. */
  stayed(origin, reason) {
    this.step = null;
    if (reason && this.lost) this.lost = { origin, reasons: [[origin, words(reason)]] };
    else if (reason) this.view.say(words(reason), origin);
    this.draw();
  }
  cancel() {
    const was = this.lost;
    this.choose();
    if (!this.here && was) this.lost = was;
    this.draw();
  }
  exit() {
    this.choose();
    this.lost = null;
    if (this.here) this.farewell(this.here);
    this.here = null;
    this.draw();
  }

  /** Once more to a world, or home. */
  again(origin) { const link = this.links.get(origin); return link ? this.goPlain(link) : this.go(origin); }

  // --- crossing ---

  async start(place) {
    const next = (this.next = { ...place, visit: null, frame: null, loaded: false, arriveEnd: null, joint: null, hadOld: !!this.here });
    this.lost = null;
    this.draw();
    if (next.level === 3) {
      // Only now, after the player decided, does the account service hear about this world (ACC-11).
      if (next.as === 'account') {
        next.proof = await this.me.proof(next.origin);
        if (this.next !== next) return;
        if (next.proof.reason) return this.fail(next.proof.reason);
      }
      next.passport = JSON.stringify({ protocol: commonVersion(next.d.protocol), name: playerName(this.name()), device });
      next.visit = new Visit(next.d.enter, { back: () => this.back(next), over: (reason) => this.over(next, reason) });
      const seconds = await next.visit.enter(next.passport, next.proof);
      if (this.next !== next) return;
      if (typeof seconds !== 'number') return this.fail(seconds);
      next.reservedEnd = now() + seconds * 1000;
      this.places.add(next);
    }
    next.frame = new Frame(next.origin, { address: next.address, talks: next.level > 0, tell: this.listen(next) });
    this.draw();
  }

  /** What the game page in this place tells us. Only the place itself decides what still matters. */
  listen(place) {
    const pending = () => this.next === place;
    return {
      ready: () => {
        const { frame, visit } = place;
        // A greeting that comes too late doesn't count, also when the clock hasn't said so yet (MSG-61).
        if (pending() && !place.arriveEnd && now() >= this.deadline(place)) return;
        frame.send('hello', { player: playerName(this.name()), device, ...(visit ? { ticket: visit.ticket } : {}) });
        if (pending() && !visit && frame.settled) this.commit(place);
      },
      loaded: () => { if (pending() && place.visit && !place.arriveEnd) this.arrive(place); },
      shown: () => {
        if (!pending() || place.visit) return;
        if (place.frame.greeted) this.commit(place);
        else this.makeSure(place);
      },
      left: (message) => place.leftDone?.(message),
      offer: (to) => { if (this.here === place && this.state === 'in' && isOrigin(to)) this.offered(to); },
      finished: (message) => { if (this.here === place && this.state === 'in') this.view.say(plain(message, 160) || 'The game is over.', place.origin, true); },
      ask: () => place.frame.decide(false), // this app has no microphone or camera for worlds (MSG-65)
      broke: () => {
        if (pending()) return this.fail('invalid');
        if (this.here === place) { this.drop(place); this.here = null; this.missing(place.origin, 'invalid'); } else this.drop(place);
      },
    };
  }

  /** A bridge in a world, or a `link` from outside the app. The world behind it hears nothing before the player says yes (BRG-6). */
  async offered(to, { link = false, from = this.here?.origin } = {}) {
    if (this.me.blocked(to)) return this.stayed(to, 'blocked');
    const mine = ++this.choice;
    this.step = 'asking';
    this.here?.frame.releasePointer();
    this.draw();
    const yes = await this.view.ask({ kind: 'bridge', link, origin: to, from });
    if (this.choice !== mine) return;
    this.step = null;
    if (yes) this.go(to); else this.draw();
  }

  /** The browser doesn't say whether a page without a greeting really opened. So the player says it (MSG-59). */
  async makeSure(next) {
    if (next.sure) return;
    next.sure = true;
    this.draw();
    const yes = await this.view.ask({ kind: 'sure', origin: next.origin, d: next.d });
    if (this.next !== next) return;
    if (yes) this.commit(next); else this.cancel();
  }

  async arrive(next) {
    next.loaded = true;
    next.arriveEnd = Math.min(now() + 30000, next.joint ?? Infinity);
    const result = await next.visit.arrive(next.arriveEnd);
    if (this.next !== next) return;
    if (result === 'arrived') this.commit(next); else this.fail(result);
  }

  /** The player is in the new world now. The old one gets its moment to save (MSG-14). */
  commit(next) {
    const old = this.here;
    this.view.close();
    this.next = this.lost = null;
    this.here = next;
    this.home ??= { origin: next.origin, name: next.d.name };
    if (old) this.farewell(old);
    this.draw();
    next.frame.focus();
  }

  fail(reason) {
    const next = this.next;
    this.drop(next);
    this.next = null;
    this.view.close();
    if (this.lost) this.add(next.origin, reason);
    else if (this.isFine(this.here)) this.view.say(words(reason), next.origin);
    else this.missing(next.origin, reason);
    this.draw();
    this.instead(next, reason);
  }
  /** The account didn't work. Coming in as a guest is a separate question, and never happens by itself (MSG-45, MSG-52). */
  async instead(place, reason) {
    if (place.as !== 'account' || !ACCOUNT.includes(reason) || !place.d.accepts.guests || this.next) return;
    const mine = ++this.choice;
    this.step = 'asking';
    this.draw();
    const yes = await this.view.ask({ kind: 'guest', origin: place.origin, d: place.d, why: words(reason) });
    if (this.choice !== mine) return;
    this.step = null;
    if (!yes) return this.draw();
    this.approved.set(place.origin, { d: place.d, as: 'guest' });
    this.go(place.origin, 'guest');
  }

  // --- leaving ---

  /** Lets the page save and say one last sentence, for at most 1.2 seconds, and then says goodbye to the server. */
  async farewell(place) {
    const { frame, visit } = place;
    frame.show(false);
    if (frame.greeted) {
      const end = until(now() + 1200);
      place.leftDone = (message) => {
        place.leftDone = null;
        const text = plain(message, 160);
        if (text) this.view.say(text, place.origin, true);
        end.stop();
      };
      frame.send('leaving');
      await end;
      place.leftDone = null;
    }
    this.drop(place);
  }
  drop(place) {
    if (!place) return;
    this.places.delete(place);
    place.visit?.leave();
    place.frame?.close();
  }

  // --- when something disappears ---

  /** Can the player be in this world right now? */
  isFine(place) { return !!place && (!place.visit || place.visit.isHere); }

  back(place) {
    if (place !== this.here) return;
    this.lost = null; // the player is back in the old world, and a crossing goes on as usual (MSG-57)
    this.draw();
  }
  over(place, reason) {
    if (place === this.next) return this.fail(reason);
    if (place !== this.here) return this.drop(place);
    this.drop(place);
    this.here = null;
    if (this.next && !this.lost) return this.look([place.origin, words(reason)]);
    this.missing(place.origin, reason);
    this.instead(place, reason);
  }
  /** There is no world to be in: the connection-lost screen (APP-24). */
  missing(origin, reason) {
    if (this.lost) this.add(origin, reason);
    else {
      if (this.step) { this.choice++; this.stopReading?.(); this.view.close(); this.step = null; }
      this.lost = { origin, reasons: [[origin, words(reason)]] };
    }
    this.draw();
  }
  add(origin, reason) { this.lost.reasons.push([origin, words(reason)]); this.draw(); }

  /** Is the old world gone while the player can't be in the new one yet? Then the screen comes at once (MSG-56). */
  look(why) {
    const { next, here } = this;
    if (!next || this.isFine(here) || !next.hadOld) return;
    const { visit } = next;
    if (visit?.crossing && (!visit.isOpen || visit.unanswered)) next.joint ??= next.arriveEnd ?? now() + 30000;
    if (!this.lost && (!next.loaded || !visit.isOpen || visit.unanswered)) {
      this.lost = { origin: next.origin, reasons: why ? [why] : [] };
      next.lostAt ??= now();
      this.draw();
    } else if (why && this.lost) { this.lost.reasons.push(why); this.draw(); }
  }

  /** Until when may this crossing still go on? The earliest of all that counts now (MSG-13, MSG-56, MSG-61). */
  deadline(next) {
    const ends = [next.arriveEnd, next.joint];
    const opened = next.frame?.openedAt;
    if (!next.visit) ends.push(next.lostAt ? next.lostAt + 30000 : next.sure || !opened ? null : opened + 30000);
    else if (!next.arriveEnd && next.reservedEnd) {
      if (!this.isFine(this.here)) ends.push(next.reservedEnd);
      else if (opened && !next.frame.greeted) ends.push(opened + 30000);
    }
    return Math.min(...ends.map((e) => e ?? Infinity));
  }

  /** Asks for a new confirmation in time, and stops playing with the account when it doesn't count any more (ACC-11, APP-20). */
  account(place, t) {
    const { proof, visit } = place;
    if (!proof || proof.reason || !visit.arrived || visit.over) return;
    if (!this.me.stands(proof)) { visit.leave(); return this.over(place, 'expired'); }
    if (Date.now() / 1000 < proof.renewAt || place.renewing || t < (place.renewAfter ?? 0) || !visit.isHere) return;
    place.renewing = true;
    (async () => {
      const fresh = await this.me.proof(place.origin);
      if (!fresh.reason && !visit.over && (await visit.renew(place.passport, fresh))) place.proof = fresh;
      else place.renewAfter = now() + 10000;
    })().catch(() => { place.renewAfter = now() + 10000; }).finally(() => { place.renewing = false; });
  }

  tick(t) {
    for (const place of [...this.places]) { place.visit.tick(t); this.account(place, t); }
    const { next } = this;
    if (!next) return;
    this.look();
    if (t < this.deadline(next)) return;
    const together = next.joint && t >= next.joint;
    this.fail(next.arriveEnd ? 'unknown' : 'slow');
    // When both worlds were away, the time for both is over (MSG-56).
    if (together && this.here && !this.isFine(this.here)) this.here.visit.end('unknown');
  }
}
