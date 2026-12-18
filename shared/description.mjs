// What a world says about itself in `bridge.json`, and whether that can be used (chapter 02, MSG-1 and MSG-2).
import { isObject, isSecret, isWhole } from './strict.mjs';

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
const points = (s) => [...s].length;
export const text = (v, from, to) => typeof v === 'string' && points(v) >= from && points(v) <= to;
const distinct = (a) => new Set(a).size === a.length;
export const list = (v, most, fits) => Array.isArray(v) && v.length <= most && distinct(v) && v.every(fits);
export const isDevice = (v) => typeof v === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(v);

/** An address that somebody typed. Gives `{ origin, link }`. `link` is set when it is more than a world's address. */
export function readAddress(typed, local = false) {
  const raw = typed.trim();
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw); } catch { return null; }
  const near = local && u.protocol === 'http:' && LOCAL.includes(u.hostname);
  if ((u.protocol !== 'https:' && !near) || u.username || u.password || u.origin.length > 200) return null;
  return { origin: u.origin, link: u.pathname !== '/' || u.search || u.hash ? u.href : null };
}
/** An address exactly as it has to be written (LST-1). */
export const isOrigin = (v, local = false) => typeof v === 'string' && readAddress(v, local)?.origin === v;

/** A crossing version as two numbers, or null (MSG-20). */
export const version = (v) => { const m = typeof v === 'string' && /^(0|[1-9]\d{0,9})\.(0|[1-9]\d{0,9})$/.exec(v); const n = m && [Number(m[1]), Number(m[2])]; return n && n.every((x) => x <= 2147483647) ? n : null; };

/** Is this a description that can be used? */
export function isDescription(d, origin, local = false) {
  const right = (v) => isOrigin(v, local);
  if (!isObject(d) || !text(d.name, 1, 40) || !text(d.age, 1, 40)) return false;
  if (!list(d.devices, 1000, isDevice) || !d.devices.length) return false;
  if (!list(d.permissions, 16, (v) => text(v, 1, 40))) return false;
  if ('description' in d && !text(d.description, 0, 160)) return false;
  if ('creator' in d && !text(d.creator, 0, 40)) return false;
  if ('cover' in d && typeof d.cover !== 'string') return false;
  if ('color' in d && !/^#[0-9a-f]{6}$/i.test(d.color)) return false;
  if ('libraries' in d && !list(d.libraries, 16, right)) return false;
  if ('lists' in d && !list(d.lists, 32, right)) return false;
  if (!('enter' in d)) return true;
  if (!list(d.protocol, 1000, (v) => !!version(v)) || !d.protocol.length) return false;
  if (!isObject(d.accepts) || typeof d.accepts.guests !== 'boolean') return false;
  if ('accounts' in d.accepts && !list(d.accepts.accounts, 1000, isSecret)) return false;
  if ('players' in d) {
    const p = d.players;
    if (!isObject(p) || !isWhole(p.max, 1) || ('now' in p && !isWhole(p.now, 0, p.max))) return false;
  }
  return isEntrance(d.enter, origin);
}
function isEntrance(enter, origin) {
  if (typeof enter !== 'string' || /[?#]/.test(enter)) return false;
  let u;
  try { u = new URL(enter); } catch { return false; }
  const home = new URL(origin);
  return u.protocol === (home.protocol === 'https:' ? 'wss:' : 'ws:') && u.host === home.host && !u.username && !u.password;
}
