// One clock for the whole app. It also goes on while the computer sleeps.
let page = performance.now(), wall = Date.now(), slept = 0;
const waiting = new Set();
const each = new Set();

export function now() {
  const p = performance.now(), w = Date.now();
  if (w - wall - (p - page) > 2000) slept += w - wall - (p - page);
  page = p; wall = w;
  return p + slept;
}
/** A promise for a moment on the clock, or sooner when `stop` is called. */
export function until(at) {
  let entry;
  const promise = new Promise((done) => { entry = { at, done }; waiting.add(entry); });
  promise.stop = () => { waiting.delete(entry); entry.done(); };
  return promise;
}
export const every = (work) => each.add(work);

/** Looks at the time before anything else happens, also after the page stood still (MSG-17). */
export function look() {
  const t = now();
  for (const work of each) work(t);
  for (const w of [...waiting]) if (t >= w.at) { waiting.delete(w); w.done(); }
}
new Worker('ticks.js').onmessage = look;
