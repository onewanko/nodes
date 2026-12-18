// Keys, signatures and fingerprints exactly as in ACC-1. Works in Node and in a browser.
import { isObject, isSecret, strictJson } from './strict.mjs';

export const BIGGEST = 9007199254740991;
export const DAY = 86400;
const utf8 = new TextEncoder();
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const subtle = globalThis.crypto.subtle;
const CURVE = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };

export const bytesOf = (text) => utf8.encode(text);
export const textOf = (bytes) => strict.decode(bytes);

export function toText(bytes) {
  // New browsers and Node do this themselves, many times faster. That matters for copies of all accounts.
  if (Uint8Array.prototype.toBase64) return new Uint8Array(bytes).toBase64({ alphabet: 'base64url', omitPadding: true });
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
/** The bytes, or null when this is not the one right way to write them. */
export function fromText(text, length) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null;
  const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(text, { alphabet: 'base64url' }) : Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  return toText(bytes) === text && (length === undefined || bytes.length === length) ? bytes : null;
}

export const random = (n = 32) => toText(globalThis.crypto.getRandomValues(new Uint8Array(n)));
export const digest = async (bytes) => new Uint8Array(await subtle.digest('SHA-256', bytes));
/** The fingerprint of a text (its UTF-8) or of bytes. */
export const fingerprint = async (v) => toText(await digest(typeof v === 'string' ? utf8.encode(v) : v));
/** The fingerprint of a public key is made from its 65 bytes, not from the text. */
export const keyFingerprint = async (key) => fingerprint(fromText(key, 65));

export const isKeyText = (v) => { const b = fromText(v, 65); return !!b && b[0] === 4; };
export const isSignatureText = (v) => fromText(v, 64) !== null;
export const isNumber = (v, from = 0) => Number.isInteger(v) && v >= from && v <= BIGGEST;

/** Signed lines: joined by one line feed, no line empty, none with a line feed inside. */
export function lines(...parts) {
  const all = parts.map(String);
  if (all.some((l) => !l || /[\r\n]/.test(l))) throw new Error('a line that cannot be signed');
  return all.join('\n');
}

// --- keys ---

/** A new pair: `{ key, secret }`. `secret` can leave the program only when `extractable` is true. */
export async function newKey(extractable = false) {
  const pair = await subtle.generateKey(CURVE, extractable, ['sign', 'verify']);
  return { key: toText(await subtle.exportKey('raw', pair.publicKey)), secret: pair.privateKey };
}
export const saveKey = async ({ key, secret }) => ({ key, secret: toText(await subtle.exportKey('pkcs8', secret)) });
export const loadKey = async ({ key, secret }) => ({ key, secret: await subtle.importKey('pkcs8', fromText(secret), CURVE, false, ['sign']) });

export const sign = async (secret, text) => toText(await subtle.sign(SIGN, secret, typeof text === 'string' ? utf8.encode(text) : text));

const opened = new Map();
async function openKey(key) {
  if (!opened.has(key)) {
    if (opened.size > 500) opened.delete(opened.keys().next().value);
    opened.set(key, subtle.importKey('raw', fromText(key, 65), CURVE, false, ['verify']).catch(() => null));
  }
  return opened.get(key);
}
export async function verify(key, signature, text) {
  const s = fromText(signature, 64);
  if (!s || !isKeyText(key)) return false;
  const k = await openKey(key);
  return !!k && subtle.verify(SIGN, k, s, typeof text === 'string' ? utf8.encode(text) : text);
}
/** Is this really a point on the curve? */
export const isKey = async (key) => isKeyText(key) && !!(await openKey(key));

/** The different keys in `[{ key, signature }]` whose signature on this text is right. */
export async function signers(list, text, most = 32) {
  if (!Array.isArray(list) || list.length > most) return null;
  const good = new Set();
  for (const s of list) {
    if (!isObject(s) || !isKeyText(s.key) || !isSignatureText(s.signature)) return null;
    if (await verify(s.key, s.signature, text)) good.add(s.key);
  }
  return [...good];
}

// --- addresses ---

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
/** A world, service, source or list address, written in its one right way (LST-1). `local` allows this computer (WLD-7). */
export function isAddress(v, local = false) {
  if (typeof v !== 'string' || v.length > 200) return false;
  let u;
  try { u = new URL(v); } catch { return false; }
  return u.origin === v && (u.protocol === 'https:' || (local && u.protocol === 'http:' && LOCAL.includes(u.hostname)));
}

// --- a small signed token, as in RFC 7515 ---

export async function signJwt(secret, header, claims) {
  const text = toText(utf8.encode(JSON.stringify(header))) + '.' + toText(utf8.encode(JSON.stringify(claims)));
  return text + '.' + (await sign(secret, text));
}
/** `{ header, claims, text, signature }`, or null. Nothing is trusted yet. */
export function readJwt(jwt) {
  if (typeof jwt !== 'string' || jwt.length > 4096) return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const [header, claims] = parts.slice(0, 2).map((p) => strictJson(textOf(fromText(p))));
    return isObject(header) && isObject(claims) ? { header, claims, text: parts[0] + '.' + parts[1], signature: parts[2] } : null;
  } catch { return null; }
}
export { isObject, isSecret, strictJson };
