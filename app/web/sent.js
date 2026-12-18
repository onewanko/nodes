// The only door to the outside. Everything the app sends goes through here and is written down first, so that the player can read
// what left this device (keys.js). The list stays on this device. `tests/sent.test.mjs` fails when another file opens a door of its own.
import { change, get } from './store.js';

export const MOST = 200, DAYS = 30;
const LONG = 4000;

// --- what is written down ---

// One-time secrets: whoever reads the list, also over the player's shoulder, can do nothing with it. They never get into the list at all.
const SECRET = ['number', 'ticket', 'crossing', 'confirmation', 'request', 'recovery'];
const TOKEN = /^[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}$/;
const hide = (v) => `(hidden, ${v.length} characters)`;
/** The exact text that goes out, with only the secrets hidden. Also looks inside a text that is JSON again, such as `body`. */
export function shown(text) {
  const walk = (v, k) => {
    if (typeof v === 'string') { if (SECRET.includes(k) || TOKEN.test(v)) return hide(v); if (/^[[{]/.test(v)) try { return JSON.stringify(walk(JSON.parse(v))); } catch { /* ordinary words */ } return v; }
    if (Array.isArray(v)) return v.map((x) => walk(x, k));
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([n, x]) => [n, walk(x, n)])) : v;
  };
  try { return JSON.stringify(walk(JSON.parse(text))); } catch { return text; }
}
/** The same thing again, such as "I am still here", is one line with a number. What differs each time doesn't count. */
const same = (a, b) => a.how === b.how && a.address === b.address && steady(a.text) === steady(b.text) && b.last - a.last < 3600;
/** The name of a line in the list. It stays the same while the same thing is sent again. */
export const idOf = (e) => [e.first, e.how, e.address, steady(e.text)].join(' ');
const steady = (text) => text.replace(/"(signature|attempt)":("[^"]*"|\d+)/g, '');
export function add(list, e) {
  const was = list.find((x) => same(x, e)), rest = list.filter((x) => x !== was && x.last > e.last - DAYS * 86400);
  return [was ? { ...e, first: was.first, times: was.times + 1 } : e, ...rest].slice(0, MOST);
}

let list = (await get('sent').catch(() => null)) ?? [], waiting = [], busy = false;
export const sent = {
  changed: null, // called when there is something new to show
  get all() { return waiting.reduce(add, list); },
  async clear() { waiting = []; await change('sent', () => []).catch(() => {}); list = []; sent.changed?.(); },
};
async function write(how, address, text = '') {
  const now = Math.floor(Date.now() / 1000), words = shown(text);
  waiting.push({ how, address, text: words.length > LONG ? words.slice(0, LONG) + '… (longer)' : words, first: now, last: now, times: 1 });
  sent.changed?.();
  if (busy) return;
  busy = true;
  while (waiting.length) { const now = [...waiting]; list = await change('sent', (old) => now.reduce(add, old ?? [])).catch(() => now.reduce(add, list)); waiting = waiting.filter((e) => !now.includes(e)); }
  busy = false;
}

// --- the doors ---

/** A request with nothing about the player that wasn't put into it: no cookies, no referrer, no redirects (ACC-32, LST-8). */
export function send(url, { method = 'GET', body, signal } = {}) {
  write(method, url, body);
  return fetch(url, { method, body, signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', ...(body ? { headers: { 'content-type': 'application/json' } } : {}) });
}
/** Sends, and reads at most `max` bytes within `seconds`. */
export async function read(url, { max = 524288, seconds = 10, method, body, signal } = {}) {
  const late = AbortSignal.timeout(seconds * 1000), r = await send(url, { method, body, signal: signal ? AbortSignal.any([signal, late]) : late }), parts = [];
  let size = 0;
  for (const reader = r.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { reader.cancel(); throw new Error('too big'); }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  parts.reduce((at, p) => (bytes.set(p, at), at + p.length), 0);
  let text = null;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { /* not text */ }
  return { status: r.status, bytes, text };
}
/** A connection with a world. `say` is the only way to send something over it. */
export function connect(address) {
  write('connection', address);
  const socket = new WebSocket(address);
  return { socket, say(message) { const text = JSON.stringify(message); write('message', address, text); socket.send(text); } };
}
/** Opens the page of a world inside its box. From then on that page sends what it wants, by itself. */
export function openPage(frame, address) { write('page', address); frame.src = address; }
/** The empty page of the app around a world. It is the same for every world, so the app's own website doesn't hear which one it is. */
export function openBox(frame) { write('box', location.origin + '/frame'); frame.src = '/frame'; }
/** Tells something to the page of a world. `pass` is the app's page around it, because a game only listens to its parent. */
export function tellPage(pass, message, origin) { if (!pass?.sendDown) return; write('to page', origin, JSON.stringify(message)); pass.sendDown(message, origin); }

// --- in plain words ---

const PATHS = [
  [/^\/v1\/number$/, 'Asked for a one-time number, so that nobody can copy the next request', 'service'],
  [/^\/v1\/create$/, 'Made your account, with the name of this device', 'service'],
  [/^\/v1\/confirm$/, 'Asked to confirm you for one world, with a key that is only for that world', 'service'],
  [/^\/v1\/open$/, 'Asked for a page on the account website', 'service'],
  [/^\/v1\/result$/, 'Asked if you are ready on the account website', 'service'],
  [/^\/v1\/news$/, 'Asked for warnings about your account', 'service'],
  [/^\/v1\/pause$/, 'Paused somebody who is getting your account', 'service'],
  [/^\/v1\/(authority|permissions)$/, 'Checked who may run the account service. Nothing about you', 'source'],
  [/^\/worlds\/v1\/covers\//, 'Loaded a picture of a world from a list', 'list'],
  [/^\/worlds\/v1\//, 'Read a list of worlds. Nothing about you', 'list'],
  [/^\/bridge\.json$/, 'Read what a world says about itself', 'world'],
];
const MESSAGES = {
  enter: 'Asked for a place in the world', passport: 'Gave your name, and the proof that you are you', arrive: 'Said that you are there', ping: 'Said that you are still there',
  leave: 'Said goodbye', renew: 'Asked to stay longer', hello: 'Gave the world’s page your name and a ticket for one visit', leaving: 'Told the world’s page that you are leaving', answer: 'Told the world’s page that it can’t use something',
};
const WHO = { service: 'Your account service', source: 'A source about the account service', list: 'A list of worlds', world: 'A world', app: 'The app’s own website' };
/** Who got it, and what for. Something without words of its own is never left out. */
export function explain(e) {
  const url = new URL(e.address);
  let what, who = 'world';
  if (e.how === 'box') [what, who] = ['Asked for the empty locked box that a world goes into. It doesn’t say which world', 'app'];
  else if (e.how === 'page') what = 'Opened the page of a world. From then on that page talks to its own servers by itself';
  else if (e.how === 'connection') what = 'Opened a connection with a world';
  else if (e.how === 'message' || e.how === 'to page') what = new Map(Object.entries(MESSAGES)).get(/"type":"([a-z-]+)"/.exec(e.text)?.[1]);
  else [, what, who] = PATHS.find(([path]) => path.test(url.pathname)) ?? [null, null, null];
  return { who: WHO[who] ?? 'Somebody else', host: url.host, what: what ?? 'Something this list has no words for. Open it to see it' };
}
