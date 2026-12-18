// How a world list is written, signed and checked (chapter 12). Used by the list itself and by the app.
import { DAY, fingerprint, isKey, isNumber, isObject, isSecret, lines, strictJson, verify } from './text.mjs';
import { isDevice, isOrigin, list, text } from './description.mjs';

export const INDEX = 262144, PAGE = 262144, COVER = 131072, POLICY = 16384, SIDE = 512;
export const indexLines = async (body, key) => lines('onewanko.worlds.v1', await fingerprint(body), key);

/** The signed index of exactly this list, signed with exactly this key. Gives `{ number, issued, expires, pages, print }` or null (LST-9, LST-10). */
export async function readIndex(raw, { origin, key, now }) {
  let o, i;
  try { o = strictJson(raw); i = strictJson(o.text); } catch { return null; }
  if (!isObject(o) || !isObject(i) || o.key !== key || !(await isKey(key)) || !(await verify(key, o.signature, await indexLines(o.text, key)))) return null;
  if (i.origin !== origin || !isNumber(i.number, 1) || !isNumber(i.issued) || !isNumber(i.expires) || !list(i.pages, 1000, isSecret)) return null;
  if (i.issued > now || now >= i.expires || i.expires - i.issued > DAY) return null;
  return { number: i.number, issued: i.issued, expires: i.expires, pages: i.pages, print: await fingerprint(o.text) };
}

const BADGES = ['none', 'visited', 'reported', 'reviewed'];
export function isEntry(e, issued, local = false) {
  return isObject(e) && isOrigin(e.address, local) && text(e.name, 1, 40) && (e.description === undefined || text(e.description, 0, 160)) && list(e.devices, 1000, isDevice) && e.devices.length > 0 && text(e.age, 1, 40)
    && list(e.permissions, 16, (v) => text(v, 1, 40)) && typeof e.paid === 'boolean' && BADGES.includes(e.badge) && (e.badge === 'none' || (isNumber(e.date) && e.date <= issued)) && (e.badge !== 'reviewed' || isSecret(e.version))
    && (e.cover === undefined || isSecret(e.cover));
}
/** The right entries of one page, or null when it isn't the page that the index names (LST-11, LST-12). */
export async function readPage(raw, print, issued, local = false) {
  if ((await fingerprint(raw)) !== print) return null;
  let o;
  try { o = strictJson(raw); } catch { return null; }
  if (!isObject(o) || !Array.isArray(o.worlds) || !o.worlds.length || o.worlds.length > 100) return null;
  return o.worlds.filter((e) => isEntry(e, issued, local));
}

/** The three links of a list's policy, or null when one is missing or leads somewhere else (LST-6). */
export function readPolicy(raw, origin) {
  let o;
  try { o = strictJson(raw); } catch { return null; }
  const right = (v) => { if (typeof v !== 'string' || v.length > 2048 || !/^[\x21-\x7e]+$/.test(v) || /[?#]/.test(v)) return false; try { const u = new URL(v); return u.href === v && u.origin === origin && !u.username && !u.password && u.pathname !== '/'; } catch { return false; } };
  return isObject(o) && [o.policy, o.report, o.appeal].every(right) && new Set([o.policy, o.report, o.appeal]).size === 3 ? { policy: o.policy, report: o.report, appeal: o.appeal } : null;
}

/** The size of a PNG or JPEG, or null when it is something else, moves, or is too big (LST-8). */
export function pictureSize(b) {
  if (b.length > COVER) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), ok = (type, w, h) => (w > 0 && h > 0 && w <= SIDE && h <= SIDE ? { type, w, h } : null);
  try {
    if (v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) {
      for (let at = 8; at < b.length; at += 12 + v.getUint32(at)) if (v.getUint32(at + 4) === 0x6163544c) return null; // an animation
      return ok('image/png', v.getUint32(16), v.getUint32(20));
    }
    if (v.getUint16(0) !== 0xffd8) return null;
    for (let at = 2; at < b.length; ) {
      const m = v.getUint16(at);
      if (m >> 8 !== 0xff) return null;
      if (m >= 0xffc0 && m <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(m)) return ok('image/jpeg', v.getUint16(at + 7), v.getUint16(at + 5));
      at += 2 + v.getUint16(at + 2);
    }
  } catch { /* too short */ }
  return null;
}
