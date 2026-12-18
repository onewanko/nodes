// What the app knows about a world before anybody goes there: its address and its description.
import { strictJson } from './strict.mjs';
import * as about from './description.mjs';
import { TEST } from './config.js';
import { now, until } from './clock.js';
import { read } from './sent.js';

const MINE = ['0.6'];
export const readAddress = (typed) => about.readAddress(typed, TEST);
export const isOrigin = (v) => about.isOrigin(v, TEST);

/**
 * A browser may run two addresses of one site in one program. A frozen game would then freeze the app (SEC-33).
 * Without the public suffix list this is stricter than needed: sharing the last two parts of the name is too close.
 */
export function tooClose(origin, mine = location.origin) {
  const a = new URL(origin).hostname, b = new URL(mine).hostname;
  if (a === b) return true;
  const bare = (h) => /^[\d.]+$/.test(h) || h.startsWith('[') || !h.includes('.');
  if (bare(a) || bare(b)) return false;
  return a.split('.').slice(-2).join('.') === b.split('.').slice(-2).join('.');
}

const agent = navigator.userAgent;
const phone = /Android|iPhone|iPad|Mobile/i.test(agent);
const system = /Android/i.test(agent) ? 'android' : /iPhone|iPad/i.test(agent) ? 'ios' : /Windows/i.test(agent) ? 'windows' : /Mac OS/i.test(agent) ? 'mac' : /Linux/i.test(agent) ? 'linux' : '';
export const device = phone ? 'phone' : 'computer';
export const fitsDevice = (names) => names.includes(device) || names.includes(system);

/** The highest version that both know, compared as numbers (MSG-20). */
export function commonVersion(theirs, mine = MINE) {
  return theirs.filter((v) => mine.includes(v)).sort((a, b) => { const x = about.version(a), y = about.version(b); return y[0] - x[0] || y[1] - x[1]; })[0] ?? null;
}

/** Reads `bridge.json`. Anything but a complete and right answer gives null: the world is closed (MSG-2). */
export async function readDescription(origin, signal) {
  const late = new AbortController(), limit = until(now() + 5000);
  limit.then(() => late.abort());
  try {
    const { status, text } = await read(origin + '/bridge.json', { max: 65536, signal: AbortSignal.any([signal, late.signal]) });
    if (status !== 200) return null;
    const d = strictJson(text);
    return about.isDescription(d, origin, TEST) ? d : null;
  } catch { return null; } finally { limit.stop(); }
}
/** Has something changed that the player should decide about again? (BRG-28) */
export const sameWorld = (a, b) => !!a && !!b && ['name', 'age', 'devices', 'permissions', 'enter'].every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
