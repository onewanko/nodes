// What a world checks when somebody comes in or stays longer with an account (ACC-13, IDN-39, MSG-54), in that order.
import { fingerprint, isAddress, isNumber, isObject, isSecret, keyFingerprint, isKeyText, lines, readJwt, strictJson, verify } from './text.mjs';

const no = (check) => ({ ok: false, check });

/** The six lines that a device signs (file 03). */
export async function entryLines(kind, world, number, key, confirmation, passport) {
  return lines(`onewanko.${kind}.v1`, world, number, key, await fingerprint(confirmation), await fingerprint(passport));
}
/** The fields of a passport, or null. Nothing in it is ever proven (BRG-13). */
export function readPassport(text) {
  let p;
  try { p = strictJson(text); } catch { return null; }
  return isObject(p) && typeof p.protocol === 'string' && typeof p.name === 'string' ? p : null;
}
/** Is every field there and of the right kind? If not, the message is broken (MSG-22). */
export const isPassportMessage = (m) => typeof m.passport === 'string' && typeof m.confirmation === 'string' && isObject(m.permission) && typeof m.key === 'string' && typeof m.signature === 'string';

/**
 * `accepts`: Map of service identity to its Watch. `removed(jti)` says whether it was taken back. `visit` is `{ iss, sub, key }` of
 * the visit that is renewed. Gives `{ ok, check, iss, sub, key, jti, until }`.
 */
export async function checkEntry(m, { kind = 'enter', world, number, accepts, now, removed = () => false, used = () => false, visit = null }) {
  const jwt = readJwt(m.confirmation), c = jwt?.claims;
  if (!readPassport(m.passport)) return no('BRG-30');
  // 1. A service that the owner chose.
  const watch = isObject(c) && accepts.get(c.iss);
  if (!watch) return no(1);
  // 2. The permission, in the history of exactly that service.
  const place = await watch.learn(m.permission), { ok, current } = watch.status(now);
  if (!ok || !place || place.fp !== current.fp || c.permission !== current.number) return no(2);
  const right = current.record;
  // 3. The operator's signature, of exactly one kind.
  if (jwt.header.typ !== 'onewanko-confirm+jwt' || jwt.header.alg !== 'ES256' || Object.keys(jwt.header).length !== 2) return no(3);
  if (!(await verify(right.operator, jwt.signature, jwt.text))) return no(3);
  // 4. For this world.
  if (c.aud !== world) return no(4);
  // 5. The times, and the form of the player's ID and of the confirmation's own number.
  if (![c.iat, c.exp].every((t) => isNumber(t)) || !(right.start <= c.iat && c.iat < c.exp && c.exp <= right.end)) return no(5);
  if (c.iat > now + 60 || now >= c.exp || c.exp - c.iat > 3600 || !isSecret(c.sub) || !isSecret(c.jti) || used(c.jti, c)) return no(5);
  // 6. The key in the message is the one in the confirmation.
  if (!isKeyText(m.key) || c.key !== (await keyFingerprint(m.key))) return no(6);
  // 7. The device signed the number of this connection.
  if (!number || !(await verify(m.key, m.signature, await entryLines(kind, world, number, m.key, m.confirmation, m.passport)))) return no(7);
  // 8. Not taken back in the meantime.
  if (removed(c.jti)) return no(8);
  if (visit && (visit.iss !== c.iss || visit.sub !== c.sub || visit.key !== m.key)) return no('MSG-54');
  return { ok: true, check: null, iss: c.iss, sub: c.sub, key: m.key, jti: c.jti, until: Math.min(c.exp, current.until) };
}
export { isAddress };
