// Holds the encrypted copy of an account service (IDN-28, ACC-25 to ACC-28). It can open the copy, and can't confirm anybody.
import { fingerprint, isNumber, isObject, isSecret, strictJson } from '../shared/text.mjs';
import { hear, seal, unseal, vouch } from '../shared/seal.mjs';
import { Problem, serve } from '../shared/serve.mjs';

const bad = (status, error) => new Problem(status, { error });
const about = (service, sequence, digest) => `${service} ${sequence} ${digest}`;
export const ACK = ['service', 'sequence', 'digest'];

/** Is this text a right export that follows the one before? Gives the object, or null. */
export async function readExport(text, { service, sequence, previous }) {
  let o;
  try { o = strictJson(text); } catch { return null; }
  if (!isObject(o) || o.format !== 'onewanko.backup.v1' || o.service !== service || o.sequence !== sequence || o.previous !== previous) return null;
  if (!isNumber(o.created) || !isObject(o.permission) || !Array.isArray(o.accounts)) return null;
  const ids = new Set(), keys = new Set();
  for (const a of o.accounts) {
    if (!isObject(a) || !isSecret(a.id) || ids.has(a.id) || !isNumber(a.version, 1)) return null;
    if (![a.devices, a.passkeys, a.jobs, a.events].every(Array.isArray) || !isObject(a.recovery) || !isObject(a.worlds)) return null;
    for (const d of a.devices) { if (!isObject(d) || keys.has(d.key)) return null; keys.add(d.key); }
    ids.add(a.id);
  }
  return o;
}

/** `me`: the key with which it says "I have it". `box`: the key that opens the copies. They are kept in different places. */
export async function createHolder({ port, me, box, watch, store, now }) {
  const { service } = watch.pin, seen = new Map();
  const kept = () => store.get() ?? { sequence: 0, digest: 'first', exports: [] };
  const listen = async (m, purpose) => { const v = await hear(m, { purpose, watch, now: now(), seen }); if (!isObject(v)) throw bad(403, 'who'); return v; };

  return serve(port, async ({ method, path, body }) => {
    if (method !== 'POST') throw bad(404, 'path');
    if (path === '/v1/keep') {
      const v = await listen(await body(64 << 20), 'keep'), k = kept();
      if (!isNumber(v.sequence, 1) || !isSecret(v.digest) || !isObject(v.sealed)) throw bad(400, 'copy');
      const text = await unseal(v.sealed, box, about(service, v.sequence, v.digest)).catch(() => null);
      if (text === null || (await fingerprint(text)) !== v.digest) throw bad(400, 'copy');
      const again = v.sequence === k.sequence && v.digest === k.digest;
      if (!again) {
        if (v.sequence !== k.sequence + 1 || !(await readExport(text, { service, sequence: v.sequence, previous: k.digest }))) throw bad(409, 'order');
        store.set({ sequence: v.sequence, digest: v.digest, exports: [...k.exports, { sequence: v.sequence, digest: v.digest, sealed: v.sealed, at: now() }].slice(-5) });
      }
      return { json: await vouch('kept', me, { service, sequence: v.sequence, digest: v.digest }) };
    }
    if (path === '/v1/release') {
      // Only for whoever the holders of the transfer keys chose, and closed for that one's key (ACC-28).
      const v = await listen(await body(65536), 'release'), k = kept(), last = k.exports.at(-1);
      if (!last) throw bad(404, 'copy');
      const text = await unseal(last.sealed, box, about(service, last.sequence, last.digest));
      return { json: { ...(await vouch('kept', me, { service, sequence: last.sequence, digest: last.digest })), sealed: await seal(text, v.to, about(service, last.sequence, last.digest)) } };
    }
    throw bad(404, 'path');
  });
}
export { about };
