// Checks passkeys (WebAuthn): the right website, the right question, and a person who unlocked it (IDN-27, ACC-23, ACC-35).
import { digest, fingerprint, fromText, isObject, strictJson, textOf, toText, verify } from '../shared/text.mjs';

/** Just enough CBOR for what a passkey sends. */
function cbor(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const size = (n) => {
    if (n < 24) return n;
    if (n === 24) return v.getUint8(at++);
    if (n === 25) { at += 2; return v.getUint16(at - 2); }
    if (n === 26) { at += 4; return v.getUint32(at - 4); }
    throw new Error('too big');
  };
  const read = (deep = 0) => {
    if (deep > 8) throw new Error('too deep');
    const b = v.getUint8(at++), kind = b >> 5, n = kind === 7 ? b & 31 : size(b & 31);
    if (kind === 0) return n;
    if (kind === 1) return -1 - n;
    if (kind === 2 || kind === 3) { const s = bytes.subarray(at, at + n); if (s.length !== n) throw new Error('short'); at += n; return kind === 2 ? s : textOf(s); }
    if (kind === 4) return Array.from({ length: Math.min(n, 100) }, () => read(deep + 1));
    if (kind === 5) { const m = new Map(); for (let i = 0; i < Math.min(n, 100); i++) { const k = read(deep + 1); m.set(k, read(deep + 1)); } return m; }
    if (kind === 7 && (n === 20 || n === 21)) return n === 21;
    if (kind === 7 && n === 22) return null;
    throw new Error('unknown kind');
  };
  const value = read();
  return { value, rest: bytes.subarray(at) };
}

/** The signature of a passkey comes as DER. Ours are the 64 bytes r and s. */
function plainSignature(der) {
  let at = 0;
  const part = () => {
    if (der[at++] !== 2) throw new Error('signature');
    const n = der[at++], b = der.subarray(at, at + n);
    at += n;
    const s = b.length > 32 ? b.subarray(b.length - 32) : b, out = new Uint8Array(32);
    if (b.length > 33 || (b.length === 33 && b[0] !== 0)) throw new Error('signature');
    out.set(s, 32 - s.length);
    return out;
  };
  if (der[at++] !== 48 || der[at++] !== der.length - 2) throw new Error('signature');
  const r = part(), s = part(), all = new Uint8Array(64);
  all.set(r); all.set(s, 32);
  return toText(all);
}

async function look(data, client, { type, challenge, origin, rp }) {
  const c = strictJson(textOf(client));
  if (!isObject(c) || c.type !== type || c.challenge !== challenge || c.origin !== origin || c.crossOrigin === true) return null;
  const right = await digest(new TextEncoder().encode(rp)), flags = data[32];
  if (data.length < 37 || !right.every((b, i) => b === data[i]) || (flags & 5) !== 5) return null; // present, and verified by finger, face or PIN
  return { flags, counter: new DataView(data.buffer, data.byteOffset).getUint32(33) };
}

/** A new passkey: `{ id, key, counter }`, or null. `r` has `id`, `clientData` and `attestation` as text. */
export async function readNewPasskey(r, expected) {
  try {
    const { value } = cbor(fromText(r.attestation)), data = value.get('authData');
    const seen = await look(data, fromText(r.clientData), { type: 'webauthn.create', ...expected });
    if (!seen || !(seen.flags & 64)) return null;
    const n = new DataView(data.buffer, data.byteOffset).getUint16(53), id = toText(data.subarray(55, 55 + n)), cose = cbor(data.subarray(55 + n)).value;
    if (id !== r.id || cose.get(1) !== 2 || cose.get(3) !== -7 || cose.get(-1) !== 1) return null;
    const key = new Uint8Array(65);
    key[0] = 4; key.set(cose.get(-2), 1); key.set(cose.get(-3), 33);
    return { rp: expected.rp, id, key: toText(key), counter: seen.counter };
  } catch { return null; }
}

/** Did this passkey say yes to exactly this question? Gives its new counter, or null. */
export async function checkPasskey(r, passkey, expected) {
  try {
    if (r.id !== passkey.id || passkey.rp !== expected.rp) return null;
    const data = fromText(r.data), client = fromText(r.clientData), seen = await look(data, client, { type: 'webauthn.get', ...expected });
    if (!seen || ((seen.counter || passkey.counter) && seen.counter <= passkey.counter)) return null;
    const all = new Uint8Array(data.length + 32);
    all.set(data); all.set(await digest(client), data.length);
    return (await verify(passkey.key, plainSignature(fromText(r.signature)), all)) ? seen.counter : null;
  } catch { return null; }
}
export { fingerprint };
