// What the app keeps in this browser. Keys stay inside the browser: their secret part can't be read, not even by the app (IDN-1).
const open = new Promise((ok, no) => {
  const r = indexedDB.open('onewanko', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('all');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function run(mode, work) {
  const t = (await open).transaction('all', mode), r = work(t.objectStore('all'));
  return new Promise((ok, no) => { t.oncomplete = () => ok(r.result); t.onabort = t.onerror = () => no(t.error); });
}
export const get = (name) => run('readonly', (s) => s.get(name));
export const set = (name, value) => run('readwrite', (s) => (value === undefined ? s.delete(name) : s.put(value, name)));

/** Changes a value in one step, also when the app is open twice. Gives what it is now. */
export async function change(name, work) {
  let value;
  await run('readwrite', (s) => { const r = s.get(name); r.onsuccess = () => s.put((value = work(r.result)), name); return r; });
  return value;
}

/** For code that wants its value at once: read when it opens, and written in order after that. */
export async function shelf(name) {
  let value = await get(name), line = Promise.resolve();
  return { get: () => value, set(v) { value = v; line = line.then(() => set(name, v)).catch(() => {}); }, done: () => line };
}
