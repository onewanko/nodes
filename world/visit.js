// The page's side of a visit: what the game and the app say to each other (chapter 09, "The game page").
// The game gives four functions and calls loaded(), openBridge() and finished(). Everything else is done here.
const steer = window.steer ?? {};
let app = null; // the address of the app, known from its first hello
let ticket = null;
let asked = 0;
const answers = new Map();
let saving = null;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const say = (type, more = {}) => { if (app) window.parent.postMessage({ onewanko: 1, type, ...more }, app); };
const rightApp = (origin) => { try { const u = new URL(origin); return u.origin === origin && (u.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)); } catch { return false; } };

/** Asks this world's own server something, with the ticket. The server knows which visit it belongs to. */
async function ask(path, more = {}) {
  if (!ticket) return null;
  const r = await fetch(path, { method: 'POST', body: JSON.stringify({ ticket, ...more }) }).catch(() => null);
  return r?.ok ? r.json() : null;
}

/**
 * `enter(player)` may load things and returns a promise. `player` has `name`, `device`, and for an account `account` and `save`.
 * `leave()` returns the last sentence. `save()` gives what has to be kept for a player with an account.
 */
export function visit({ enter, leave, save }) {
  saving = save;
  window.addEventListener('message', async (e) => {
    if (e.source !== window.parent || window.parent === window) return;
    const m = e.data;
    if (!isObject(m) || m.onewanko !== 1 || typeof m.type !== 'string') return;
    if (!app) {
      if (m.type !== 'hello' || typeof m.player !== 'string' || !['computer', 'phone'].includes(m.device) || !rightApp(e.origin)) return;
      app = e.origin;
      ticket = typeof m.ticket === 'string' ? m.ticket : null;
      playAddress = ticket && { url: location.origin.replace('http', 'ws') + '/play', ticket };
      misbehave();
      const start = performance.now(), known = await ask('/me');
      await enter({ name: known?.name ?? m.player, device: m.device, account: !!known?.account, save: known?.save ?? null });
      if (steer.loadedAfter === null) return;
      setTimeout(() => say('loaded'), Math.max(0, (steer.loadedAfter ?? 0) - (performance.now() - start)));
      return;
    }
    if (e.origin !== app) return;
    if (m.type === 'leaving') {
      const message = (await leave()) ?? '';
      await keep();
      if (steer.leftAfter === null) return;
      setTimeout(() => say('left', { message: steer.say ?? message }), steer.leftAfter ?? 0);
    }
    if (m.type === 'answer' && answers.has(m.id) && typeof m.allowed === 'boolean') { answers.get(m.id)(m.allowed); answers.delete(m.id); }
  });
  if (steer.elsewhere) { location.href = steer.elsewhere; return; }
  // The page can't know yet which app this is, so only this first word goes to everyone (MSG-46).
  if (steer.ready !== false && window.parent !== window) window.parent.postMessage({ onewanko: 1, type: 'ready' }, '*');
}
/** Keeps the progress at this world's own server. Useful in between too: a connection can break (MSG-14). */
export const keep = () => ask('/save', saving ? { save: saving() } : {});
export const openBridge = (to) => say('open-bridge', { to });
export const finished = (message) => say('finished', { message });
export const askFor = (permission) => new Promise((ok) => { answers.set(++asked, ok); say('ask', { id: asked, permission }); });
export const bridgeTo = steer.bridge ?? '';
/** The worlds behind the bridges here: `[{ to, name, color }]`. The owner of this world chose them. */
export const bridges = steer.bridges?.length ? steer.bridges : steer.bridge ? [{ to: steer.bridge, name: 'The bridge', color: '#b48cff' }] : [];
/** Where players of this world see each other fly. Known after `enter`. */
export let playAddress = null;

/** Only in a test: use all the time that the processor gives. */
function misbehave() {
  if (steer.freezeAfter === undefined || steer.freezeAfter === null) return;
  setTimeout(() => { const end = Date.now() + (steer.freezeFor ?? 4000); while (Date.now() < end); }, steer.freezeAfter);
}
