// Reading messages from strangers. Used by the world server and by the app.

export const MAX_BYTES = 8192;
export const BIGGEST = 9007199254740991;

/** JSON, but a field that appears twice or broken text means refusal (MSG-23). Throws when something is wrong. */
export function strictJson(text) {
  const value = JSON.parse(text);
  // JSON.parse keeps the last of two fields with one name, so the names are looked at once more.
  const open = [];
  // Written this way because the shorter `(?:[^"\\]|\\.)*` runs out of room on a text of a few million letters, as in a copy of all accounts.
  const token = /"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\]:,]/g;
  let last = null;
  for (let m; (m = token.exec(text)); ) {
    const t = m[0];
    if (t === '{') open.push(new Set());
    else if (t === '[') open.push(null);
    else if (t === '}' || t === ']') open.pop();
    else if (t === ':') {
      const names = open.at(-1);
      if (names.has(last)) throw new Error('the same field twice');
      names.add(last);
    } else if (t !== ',') {
      last = JSON.parse(t);
      if (!last.isWellFormed()) throw new Error('broken text');
    }
  }
  return value;
}

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isWhole = (v, from, to = BIGGEST) => Number.isInteger(v) && v >= from && v <= to;

/** 32 bytes as 43 characters of base64url. The last character has two bits that must be zero (ACC-1). */
export const isSecret = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(v);

/** For showing only: without control and direction characters, and not too long (MSG-7, MSG-60). */
export function plain(text, most) {
  const clean = text.replace(/[\p{Cc}؜‎‏‪-‮⁦-⁩]/gu, '');
  return [...clean].slice(0, most).join('');
}
export const playerName = (text) => plain(text, 20).trim() || 'Guest';

/** 30 credits, and 10 more each second (MSG-31). `now` is in milliseconds. */
export class Credits {
  constructor(now) { this.left = 30; this.at = now; }
  take(now) {
    this.left = Math.min(30, this.left + ((now - this.at) / 1000) * 10);
    this.at = now;
    if (this.left < 1) return false;
    this.left -= 1;
    return true;
  }
}
