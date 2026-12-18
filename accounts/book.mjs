// The book of an account service. A change counts only once the backup holder has it (IDN-18, IDN-28, ACC-26, ACC-27).
import { fingerprint, random } from '../shared/text.mjs';
import { isVouched, seal, speak } from '../shared/seal.mjs';
import { ACK, about, readExport } from '../backup/holder.mjs';
import { DAY } from '../shared/text.mjs';

/** `queued`: the change is written down and goes through as soon as the backup answers. */
export class Later extends Error { constructor(queued = false) { super('the backup does not answer'); this.queued = queued; } }
const empty = () => ({ sequence: 0, digest: 'first', accounts: {}, jobs: {}, removed: [], count: 0, confirmations: [], pending: null });

export class Book {
  /** `keep(message)` brings a copy to the holder and gives its answer. `permission()` is the newest one, `history()` what is kept beside it. */
  constructor({ store, now, service, operator, holder, keep, permission, history }) {
    Object.assign(this, { store, now, service, operator, holder, keep, permission, history });
    this.state = store.get() ?? empty();
    this.state.jobs = Object.fromEntries(Object.entries(this.state.jobs)); // jobs stay over a restart
    this.line = Promise.resolve();
    this.index();
  }
  index() {
    this.devices = new Map();
    for (const a of Object.values(this.state.accounts)) for (const d of a.devices) this.devices.set(d.key, a.id);
  }
  save() { this.store.set(this.state); }

  /**
   * One thing at a time. First a copy that still waits goes out, so that `work` looks at the newest accounts. Otherwise a player who
   * tries again after the backup was away gets a second account with the same device, and the holder refuses every copy from then on.
   */
  turn(work) {
    const r = this.line.then(async () => { this.away = await this.settle().then(() => false, () => true); return work(); });
    this.line = r.catch(() => {});
    return r;
  }

  /**
   * Small changes of players who have nothing to do with each other share one copy, so that a busy evening doesn't need hundreds.
   * Nobody hears "done" before the holder has it, the same as with `commit` (ACC-27). `look` runs when it is its turn, and gives
   * `{ result, change }`, or only `{ result }` when nothing has to change. One that throws stops only itself. Two with the same `who`
   * never share a copy: the second one looks again after the first.
   */
  together(who, look) {
    return new Promise((ok, no) => {
      const one = { who, look, ok, no };
      if (this.sharing) return this.sharing.push(one);
      const all = (this.sharing = [one]);
      this.turn(async () => {
        this.sharing = null; // whoever comes from now on goes into the next copy
        const going = new Map();
        for (const x of all) {
          if (going.has(x.who)) { this.together(x.who, x.look).then(x.ok, x.no); continue; }
          try { const r = await x.look(); if (r.change) going.set(x.who, { ...x, ...r }); else x.ok(r.result); } catch (e) { x.no(e); }
        }
        if (!going.size) return;
        try { await this.commit((s) => { for (const g of going.values()) g.change(s); }); } catch (e) { for (const g of going.values()) g.no(e); return; }
        for (const g of going.values()) g.ok(g.result);
      });
    });
  }

  /** A small thing that the backup doesn't need before it counts: jobs that wait, warnings, and blocks that can't wait (IDN-7). */
  note(change) { change(this.state); if (this.state.pending) change(this.state.pending.next); this.save(); this.index(); }

  text(next, sequence) {
    const jobs = Object.values(next.jobs), removed = next.removed.filter((r) => r.until > this.now());
    return JSON.stringify({
      format: 'onewanko.backup.v1', service: this.service, sequence, previous: this.state.digest, created: this.now(), permission: this.permission(),
      accounts: Object.values(next.accounts).map((a) => ({ ...a, jobs: jobs.filter((j) => j.account === a.id).map(({ page, ...j }) => j) })),
      revoked: removed.map(({ jti, until }) => ({ jti, until })), authority: this.history(),
    });
  }

  /** Makes a change, gives the holder its copy, and only then counts it. Throws `Later` when that can't be done now. Use in `turn`. */
  async commit(change, job = null) {
    if (this.away && this.state.pending) throw new Later(); // that was just tried
    await this.settle();
    const { pending, ...rest } = this.state, next = structuredClone(rest), result = change(next);
    const sequence = this.state.sequence + 1, text = this.text(next, sequence);
    this.state.pending = { sequence, text, digest: await fingerprint(text), next, job, since: this.now(), dropped: false };
    this.save();
    try { await this.settle(); } catch { throw new Later(true); }
    return result;
  }

  /** Tries again with a copy that wasn't confirmed yet. The holder answers the same copy twice in the same way. */
  async settle() {
    const p = this.state.pending;
    if (!p) return;
    let ack = null, why = 'it gave another answer';
    // First on our own disk. Otherwise the holder could have a change that this service forgot when it fell over.
    try { await this.store.saved?.(); } catch { throw new Later(); }
    try {
      const sealed = await seal(p.text, this.holder.box, about(this.service, p.sequence, p.digest));
      ack = await this.keep(await speak('keep', this.service, this.operator, this.now(), { sequence: p.sequence, digest: p.digest, sealed }));
    } catch (e) { why = e.message; }
    if (!(await isVouched('kept', this.holder.key, ACK, ack)) || ack.service !== this.service || ack.sequence !== p.sequence || ack.digest !== p.digest) {
      if (!this.silent) console.error(`accounts: copy ${p.sequence} didn't reach the backup (${why}). It is tried again.`); // once, until it works again
      this.silent = true;
      throw new Later();
    }
    this.silent = false;
    const base = p.dropped ? this.state : p.next;
    this.state = { ...base, sequence: p.sequence, digest: p.digest, pending: null };
    this.save();
    this.index();
  }

  /** After a day without the backup a job is refused. The copy may still arrive: the next one puts it right again (ACC-19). */
  giveUp(seconds = DAY) {
    const p = this.state.pending;
    if (!p || p.dropped || this.now() - p.since < seconds) return;
    p.dropped = true;
    const job = p.job && this.state.jobs[p.job];
    if (job) { job.state = 'refused'; job.ended = this.now(); }
    this.save();
  }

  /** Takes the copy of the operator before. Only when nothing is missing from it (ACC-28). */
  async restore(text, { sequence, digest }) {
    if (this.state.sequence > 0 || (await fingerprint(text)) !== digest) throw new Error('this copy cannot be used here');
    const { previous } = JSON.parse(text), o = await readExport(text, { service: this.service, sequence, previous });
    if (!o) throw new Error('this copy is damaged');
    const s = empty(), now = this.now();
    for (const { jobs, ...a } of o.accounts) {
      const stopped = a.recovery.pending;
      s.accounts[a.id] = { ...a, recovery: { ...a.recovery, pending: null } };
      if (stopped) s.accounts[a.id].events.push({ id: random(9), kind: 'recovery-stopped', time: now, by: 'a new operator' });
    }
    s.removed = (o.revoked ?? []).filter((r) => r.until > now).map((r, i) => ({ n: i + 1, ...r }));
    s.count = s.removed.length;
    this.state = { ...s, sequence, digest };
    this.save();
    this.index();
    return o;
  }
}
