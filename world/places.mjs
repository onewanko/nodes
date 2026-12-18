// Who is in the world. Several servers of one world share one of these, so there is one record for each visit (MSG-26).
// Everything here happens in one step of the program, so nothing can come between checking and changing.
import { randomBytes } from 'node:crypto';

const secret = () => randomBytes(32).toString('base64url');

export class Places {
  /** `stands(account)` says whether a confirmation still counts. `banned(account, source)` is the owner's own list (SEC-22). */
  constructor({ max = 50, seconds = 60, sourceLimit = 0, stands = () => true, banned = () => false, now = Date.now } = {}) {
    Object.assign(this, { max, seconds, sourceLimit, stands, banned, now });
    this.visits = new Map();
    this.tickets = new Map();
    this.count = { arrivals: 0, saves: 0, entries: 0 };
  }

  /** A place, or the reason why not. `account` is `{ iss, sub, key, jti, until }` for somebody with an account. */
  reserve(player, source, owner, account = null) {
    this.tidy();
    if (this.banned(account, source)) return 'banned';
    if (this.visits.size >= this.max) return 'full';
    // One live visit and one that is on its way, for each player (MSG-39).
    if (account && this.of(account).some((v) => !v.arrived)) return 'full';
    if (!account && this.sourceLimit && [...this.visits.values()].filter((v) => !v.account && v.source === source).length >= this.sourceLimit) return 'full';
    const visit = { crossing: secret(), ticket: secret(), player, account, source, owner, attempt: 0, arrived: false, until: this.now() + this.seconds * 1000, heard: 0 };
    this.visits.set(visit.crossing, visit);
    this.tickets.set(visit.ticket, visit);
    return visit;
  }
  of(account) { return [...this.visits.values()].filter((v) => v.account && v.account.iss === account.iss && v.account.sub === account.sub); }

  /** Counts an arrival once. The same player's older visit ends only now (ACC-15). */
  arrive(visit) {
    if (visit.arrived) return;
    visit.arrived = true;
    this.count.arrivals++;
    if (visit.account) for (const old of this.of(visit.account)) if (old !== visit) this.close(old, 'elsewhere');
  }

  /** The visit with this crossing number, if it is still open at this moment (MSG-9, MSG-17). */
  find(crossing) {
    const visit = this.visits.get(crossing);
    if (visit) this.look(visit, this.now());
    return this.visits.get(crossing);
  }
  byTicket(ticket) {
    const visit = this.tickets.get(ticket);
    return visit && this.find(visit.crossing);
  }

  look(visit, now) {
    if (visit.arrived ? now - visit.heard >= 30000 : now >= visit.until) this.close(visit);
    else if (visit.account && !this.stands(visit.account)) this.close(visit, 'expired'); // MSG-52
  }
  close(visit, reason = 'gone') {
    if (!this.visits.delete(visit.crossing)) return;
    this.tickets.delete(visit.ticket);
    const owner = visit.owner;
    visit.owner = null;
    owner?.visitClosed(visit, reason);
  }
  tidy() {
    const now = this.now();
    for (const visit of [...this.visits.values()]) this.look(visit, now);
  }
}
