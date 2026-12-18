// Closing a text so that only one other node can open it, and letting two nodes know each other.
// The protocol leaves this part to the operator and its partners (ACC-27, ACC-37). These are the choices of this pilot.
import { bytesOf, fingerprint, fromText, isNumber, isObject, isSecret, lines, sign, textOf, toText, verify } from './text.mjs';

const { subtle } = globalThis.crypto, CURVE = { name: 'ECDH', namedCurve: 'P-256' };
export async function newBox() {
  const p = await subtle.generateKey(CURVE, true, ['deriveBits']);
  return { key: toText(await subtle.exportKey('raw', p.publicKey)), secret: toText(await subtle.exportKey('pkcs8', p.privateKey)) };
}
async function lock(secret, key, use) {
  const shared = await subtle.deriveBits({ name: 'ECDH', public: await subtle.importKey('raw', fromText(key, 65), CURVE, false, []) }, secret, 256);
  const base = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: bytesOf('onewanko.pilot.seal.v1') }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}
export async function seal(text, to, about) {
  const once = await subtle.generateKey(CURVE, true, ['deriveBits']), iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const data = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytesOf(about) }, await lock(once.privateKey, to, 'encrypt'), bytesOf(text));
  return { from: toText(await subtle.exportKey('raw', once.publicKey)), iv: toText(iv), data: toText(data) };
}
export async function unseal(sealed, box, about) {
  const secret = await subtle.importKey('pkcs8', fromText(box.secret), CURVE, false, ['deriveBits']);
  return textOf(await subtle.decrypt({ name: 'AES-GCM', iv: fromText(sealed.iv, 12), additionalData: bytesOf(about) }, await lock(secret, sealed.from, 'decrypt'), fromText(sealed.data)));
}

// --- one node speaking to another ---

const said = (purpose, service, at, body) => fingerprint(body).then((f) => lines('onewanko.pilot.peer.v1', purpose, service, at, f));
/** What an operator sends to its backup holder or to a code provider. */
export async function speak(purpose, service, operator, at, value) {
  const body = JSON.stringify(value);
  return { service, at, body, key: operator.key, signature: await sign(operator.secret, await said(purpose, service, at, body)) };
}
/** The value, when it comes from whoever may run the service right now. `seen` is a Map that stops copies. */
export async function hear(m, { purpose, watch, now, seen }) {
  if (!isObject(m) || m.service !== watch.pin.service || !isNumber(m.at) || typeof m.body !== 'string' || Math.abs(now - m.at) > 60) return null;
  const { current } = watch.status(now);
  if (!current || current.record.operator !== m.key || !(await verify(m.key, m.signature, await said(purpose, m.service, m.at, m.body)))) return null;
  for (const [s, t] of seen) if (t < now - 120) seen.delete(s);
  if (seen.has(m.signature)) return null;
  seen.set(m.signature, now);
  try { return JSON.parse(m.body); } catch { return null; }
}

/** A signed answer, tied to exactly these values. */
export async function vouch(purpose, partner, values) { return { ...values, key: partner.key, signature: await sign(partner.secret, lines(`onewanko.pilot.${purpose}.v1`, ...Object.values(values))) }; }
export async function isVouched(purpose, key, names, m) {
  return isObject(m) && m.key === key && names.every((n) => typeof m[n] === 'string' ? m[n] : typeof m[n] === 'number' || typeof m[n] === 'boolean')
    && verify(key, m.signature, lines(`onewanko.pilot.${purpose}.v1`, ...names.map((n) => m[n])));
}
export { isSecret };
