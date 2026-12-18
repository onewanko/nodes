// One holder of a transfer key. It looks at the public history itself before it signs anything (IDN-37, IDN-41).
import { DAY, sign } from '../shared/text.mjs';
import { NOTICE, admit, judge, text } from '../shared/authority.mjs';

export class Seat {
  /** `me`: this holder's own key. `watch`: its own view of the sources. */
  constructor({ me, watch, now }) { Object.assign(this, { me, watch, now }); }

  /** What the next permission for the same operator would be, or null when there is enough time left. */
  next({ least = 7 * DAY } = {}) {
    const j = this.watch.judge(this.now()), last = j.chain.at(-1), t = this.now();
    if (!last || j.conflict || last.record.end - t >= least) return null;
    return { transferKeys: j.generations.findLast((g) => g.from <= t).keys, number: last.number + 1, before: last.fp, operator: last.record.operator, address: last.record.address, start: t, end: t + 14 * DAY };
  }
  /** Signs a permission, but only one that fits on what this holder has seen at the sources. */
  async sign(r) {
    const { service } = this.watch.pin, j = this.watch.judge(this.now()), last = j.chain.at(-1), t = this.now();
    const no = (why) => { throw new Error('a holder refuses: ' + why); };
    if (!this.watch.status(t).fresh && last) no('the sources were not checked');
    if (j.conflict) no('there is a conflict');
    if (j.stopped.has(r.operator)) no('this operator was stopped');
    if (r.number !== (last?.number ?? 0) + 1 || r.before !== (last?.fp ?? 'first')) no('it does not follow the last permission');
    if (r.end - r.start > 14 * DAY || r.end <= r.start || r.start < t - 300) no('the times are wrong');
    if (!j.generations.findLast((g) => g.from <= r.start).keys.includes(this.me.key)) no('this key is not one of the three');
    if (last && (last.record.operator !== r.operator || last.record.address !== r.address) && (r.start < last.until || r.start < t + NOTICE)) no('another operator needs 14 days of notice and no overlap');
    return { key: this.me.key, signature: await sign(this.me.secret, text.permission(service, r)) };
  }
}
/** Two holders agree on one record. */
export async function agree(seats, r) {
  const two = seats.slice(0, 2), signed = { ...r, signatures: await Promise.all(two.map((s) => s.sign(r))) };
  if (!(await admit(two[0].watch.pin.service, 'permission', signed, { local: two[0].watch.local }))) throw new Error('the signatures are not right');
  return signed;
}
export { judge };
