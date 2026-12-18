// Tells the owner when something needs attention. It looks at what the overview already knows, and never sends who, where or a letter.

const AGAIN = 86400;

export class Alerts {
  /** `send(text)` brings one sentence to the owner. `store` remembers what was said, so that a restart doesn't say it twice. */
  constructor({ store, now, send = null }) {
    Object.assign(this, { store, now, send, sending: null });
    this.state = { open: {}, queue: [], ...(store.get() ?? {}) };
  }
  /** `facts`: `[{ id, bad, text, fine, after }]`. `after`: so many seconds it has to last before it counts. What isn't in the list is left alone. */
  look(facts) {
    const t = this.now(), { open, queue } = this.state, before = JSON.stringify(this.state);
    for (const f of facts) {
      const o = open[f.id];
      if (f.bad) {
        const x = (open[f.id] ??= { since: t, told: null, text: f.text });
        x.text = f.text;
        if (t < x.since) x.since = t; // the clock was put back
        if (t - x.since >= (f.after ?? 0) && (x.told === null || t - x.told >= AGAIN)) { queue.push({ time: t, text: (x.told === null ? '' : 'Still: ') + f.text }); x.told = t; }
      } else if (o) {
        if (o.told !== null) queue.push({ time: t, text: f.fine ?? `Solved: ${o.text}` });
        delete open[f.id];
      }
    }
    this.state.queue = queue.filter((m) => t - m.time < 2 * AGAIN).slice(-50);
    if (JSON.stringify(this.state) !== before) this.store.set(this.state);
    return this.deliver();
  }
  /** Something that happens once, such as a new letter. */
  say(text) { this.state.queue.push({ time: this.now(), text }); this.store.set(this.state); return this.deliver(); }
  /** What is wrong right now and lasts long enough, for your own page. */
  get wrong() { return Object.values(this.state.open).filter((o) => o.told !== null).map(({ text, since }) => ({ text, since })); }
  /** Everything that waits goes out together. When that fails it is tried again at the next look. */
  deliver() {
    if (!this.send) { this.state.queue = []; return Promise.resolve(); }
    return (this.sending ??= (async () => {
      const all = [...this.state.queue];
      if (!all.length || this.now() < (this.later ?? 0)) return;
      try {
        await this.send(all.map((m) => m.text).join('\n'));
        this.state.queue = this.state.queue.filter((m) => !all.includes(m));
        this.later = 0;
        this.store.set(this.state);
      } catch (e) { this.later = this.now() + 60; console.error(`an alert could not be sent: ${e.message}`); }
    })().finally(() => { this.sending = null; }));
  }
}
