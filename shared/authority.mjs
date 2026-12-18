// Who may run an account service right now (ACC-2 to ACC-4, ACC-30, ACC-31, ACC-38, ACC-39).
// `admit` checks signatures. `judge` then looks at everything that is known and decides. It never asks anybody and never
// changes anything, so the same records always give the same answer, in whatever order they came in.
import { DAY, fingerprint, isAddress, isKey, isNumber, isObject, isSecret, lines, signers } from './text.mjs';

export const PERMISSION_DAYS = 14 * DAY, NOTICE = 14 * DAY, ROTATION_NOTICE = 30 * DAY;
const sorted = (keys) => [...keys].sort();
const same = (a, b) => a.length === b.length && sorted(a).every((k, i) => k === sorted(b)[i]);
const ascending = (keys) => keys.every((k, i) => !i || keys[i - 1] < k);

/** The permanent identity of a service, from its first three transfer keys (ACC-2). */
export const identityOf = (keys) => fingerprint(lines('onewanko.service.v1', ...sorted(keys)));

export const text = {
  permission: (s, r) => lines('onewanko.operator.v1', s, r.number, r.before, r.operator, r.address, r.start, r.end),
  rotation: (s, r) => lines('onewanko.rotation.v1', s, r.generation, r.before, r.published, r.effective, ...r.keys),
  stop: (s, r) => lines('onewanko.stop.v1', s, r.generation, r.operator, r.issued),
  resolution: (s, r, what = 'permission') => lines(what === 'rotation' ? 'onewanko.resolve-rotation.v1' : 'onewanko.resolve.v1', s, r.first, r.second, r.chosen),
};

async function threeKeys(keys) {
  return Array.isArray(keys) && keys.length === 3 && new Set(keys).size === 3 && (await Promise.all(keys.map(isKey))).every(Boolean);
}
const pick = (r, names) => Object.fromEntries(names.map((n) => [n, r[n]]));
const marks = (list) => (Array.isArray(list) ? list.map((s) => ({ key: s?.key, signature: s?.signature })) : list);

/** Reads one record. Gives an entry with the keys that really signed it, or null when it can't be a record of this service. */
export async function admit(service, type, r, { local = false } = {}) {
  if (!isObject(r)) return null;
  const entry = async (record, said, signed, more) => ({ type, fp: await fingerprint(said), record, signed, ...more });
  if (type === 'permission') {
    if (!isNumber(r.number, 1) || !isNumber(r.start) || !isNumber(r.end) || r.start >= r.end || r.end - r.start > PERMISSION_DAYS) return null;
    if (!(r.number === 1 ? r.before === 'first' : isSecret(r.before)) || !isAddress(r.address, local)) return null;
    if (!(await isKey(r.operator)) || !(await threeKeys(r.transferKeys))) return null;
    const said = text.permission(service, r), signed = await signers(r.signatures, said);
    if (!signed || signed.filter((k) => r.transferKeys.includes(k)).length < 2) return null;
    return entry({ ...pick(r, ['transferKeys', 'number', 'before', 'operator', 'address', 'start', 'end']), signatures: marks(r.signatures) }, said, signed);
  }
  if (type === 'rotation') {
    if (r.service !== service || !isNumber(r.generation, 1) || !isSecret(r.before) || !isNumber(r.published) || !isNumber(r.effective)) return null;
    if (!(await threeKeys(r.keys)) || !ascending(r.keys) || r.effective - r.published < ROTATION_NOTICE) return null;
    const said = text.rotation(service, r), out = await signers(r.outgoing, said), incoming = await signers(r.incoming, said);
    if (!out || out.length < 2 || !incoming || !r.keys.every((k) => incoming.includes(k))) return null;
    return entry({ ...pick(r, ['service', 'generation', 'before', 'published', 'effective', 'keys']), outgoing: marks(r.outgoing), incoming: marks(r.incoming) }, said, out);
  }
  if (type === 'stop') {
    if (r.service !== service || !isNumber(r.generation) || !isNumber(r.issued) || !(await isKey(r.operator))) return null;
    const said = text.stop(service, r), signed = await signers(r.signatures, said);
    if (!signed || signed.length < 2) return null;
    return entry({ ...pick(r, ['service', 'generation', 'operator', 'issued']), signatures: marks(r.signatures) }, said, signed);
  }
  if (type === 'resolution') {
    if (![r.first, r.second, r.chosen].every(isSecret) || r.first >= r.second || (r.chosen !== r.first && r.chosen !== r.second)) return null;
    for (const about of ['permission', 'rotation']) {
      const said = text.resolution(service, r, about), signed = await signers(r.signatures, said);
      if (signed?.length === 3) return entry({ ...pick(r, ['first', 'second', 'chosen']), signatures: marks(r.signatures) }, said, signed, { about });
    }
  }
  return null;
}

/**
 * `pin`: { service, keys, checkpoint? }. The first three keys, and for a start in the middle the fingerprint and number of one
 * permission that was checked in another way. `entries`: from `admit`, each with `seen` (when this verifier first checked it) and
 * `listed` ({ source: second }). `quorum` is how many sources prove a date. `settled` holds the choices made before.
 */
export function judge(pin, entries, now, { quorum = 2, settled = {} } = {}) {
  const of = (type) => entries.filter((e) => e.type === type);
  const proof = (e, test) => Object.values(e.listed ?? {}).filter(test).length >= quorum;
  /** Signatures of a retired set count only when the record was already known before the change (ACC-38). */
  const inTime = (e, cutover) => now < cutover || e.seen < cutover || proof(e, (t) => t < cutover);
  const signedBy = (e, keys) => e.signed.filter((k) => keys.includes(k)).length;
  const valid = new Set(), choices = { ...settled };
  let conflict = null;

  /** One of several candidates for the same place, or null while the three holders haven't chosen. */
  function choose(about, place, candidates, keys) {
    const ids = candidates.map((e) => e.fp), name = `${about}:${place}`;
    if (choices[name]) {
      const kept = candidates.find((e) => e.fp === choices[name]);
      for (const r of of('resolution')) if (r.about === about && r.record.chosen === choices[name] && signedBy(r, keys) === 3) [r.fp, r.record.first, r.record.second].forEach((f) => valid.add(f));
      if (kept) valid.add(kept.fp);
      return kept ?? null;
    }
    if (candidates.length < 2) { ids.forEach((f) => valid.add(f)); return candidates[0] ?? null; }
    const said = of('resolution').filter((r) => r.about === about && ids.includes(r.record.first) && ids.includes(r.record.second) && signedBy(r, keys) === 3);
    const chosen = new Set(said.map((r) => r.record.chosen));
    if (chosen.size === 1) {
      for (const r of said) [r.fp, r.record.first, r.record.second].forEach((f) => valid.add(f));
      choices[name] = [...chosen][0];
      return candidates.find((e) => e.fp === choices[name]);
    }
    ids.forEach((f) => valid.add(f));
    said.forEach((r) => valid.add(r.fp));
    conflict = { about, place, records: candidates.map((e) => e.record), fingerprints: ids, keys };
    return null;
  }

  // The sets of transfer keys, one after the other.
  const generations = [{ generation: 0, fp: pin.service, keys: sorted(pin.keys), from: 0, to: Infinity }], retired = new Set();
  while (!conflict) {
    const last = generations.at(-1);
    let next = of('rotation').filter((e) => {
      const r = e.record;
      return r.generation === last.generation + 1 && r.before === last.fp && r.published >= last.from && !same(r.keys, last.keys)
        && !r.keys.some((k) => retired.has(k)) && signedBy(e, last.keys) >= 2 && proof(e, (t) => t >= r.published && t <= r.effective - ROTATION_NOTICE);
    });
    next = next.filter((e) => !next.some((o) => o !== e && o.record.effective <= now && !inTime(e, o.record.effective)));
    const one = choose('rotation', last.generation + 1, next, last.keys);
    if (!one) break;
    last.to = one.record.effective;
    last.keys.filter((k) => !one.record.keys.includes(k)).forEach((k) => retired.add(k));
    generations.push({ generation: one.record.generation, fp: one.fp, keys: one.record.keys, from: one.record.effective, to: Infinity });
  }

  // The permissions, one after the other.
  const chain = [], operators = new Set();
  const generationAt = (t) => generations.find((g) => t >= g.from && t < g.to);
  const proper = (e) => {
    const r = e.record, g = generationAt(r.start);
    return g && same(r.transferKeys, g.keys) && signedBy(e, g.keys) >= 2 && r.end <= g.to && inTime(e, g.to) ? g : null;
  };
  for (const e of of('permission')) if (proper(e)) operators.add(e.record.operator);
  const base = pin.checkpoint;
  while (!conflict) {
    const before = chain.at(-1), number = before ? before.number + 1 : base?.number ?? 1;
    const follow = of('permission').filter((e) => e.record.number === number && proper(e)
      && (before ? e.record.before === before.fp : base ? e.fp === base.fp : e.record.before === 'first'));
    const g = follow.length ? proper(follow[0]) : null;
    let one = choose('permission', number, follow, g?.keys ?? []);
    if (!one) break;
    const other = (a) => a.record.operator !== one.record.operator || a.record.address !== one.record.address;
    // Two operators whose times overlap can't both be right, even when one follows the other (IDN-36).
    const clash = chain.findLast((c) => other(c) && c.until > one.record.start);
    if (clash) {
      const pair = sorted([clash.fp, one.fp]), said = of('resolution').filter((r) => r.about === 'permission' && r.record.first === pair[0] && r.record.second === pair[1] && signedBy(r, g.keys) === 3);
      if (new Set(said.map((r) => r.record.chosen)).size !== 1) { conflict = { about: 'permission', place: number, records: [clash.record, one.record], fingerprints: pair, keys: g.keys }; break; }
      said.forEach((r) => valid.add(r.fp));
      if (said[0].record.chosen === clash.fp) break;
      clash.until = one.record.start;
    }
    let usable = one.record.start;
    if (before && other(before) && !proof(one, (t) => t <= one.record.start - NOTICE)) usable = Math.max(usable, one.seen + NOTICE);
    chain.push({ number, fp: one.fp, record: one.record, until: one.record.end, usable, changed: !!before && other(before) });
  }

  // Operators that two holders stopped for good (ACC-39).
  const stopped = new Set();
  for (const e of of('stop')) {
    const r = e.record, g = generations[r.generation];
    if (!g || r.issued > now || r.issued < g.from || r.issued >= g.to || signedBy(e, g.keys) < 2 || !inTime(e, g.to) || !operators.has(r.operator)) continue;
    stopped.add(r.operator);
    valid.add(e.fp);
  }

  const begun = chain.findLast((c) => c.usable <= now), later = chain.findLast((c) => c.usable > now) ?? null;
  const why = conflict ? 'conflict' : !begun ? 'none' : stopped.has(begun.record.operator) ? 'stopped' : now >= begun.until ? 'ended' : null;
  return { generations, chain, stopped, operators, conflict, valid, settled: choices, current: why ? null : begun, next: later && !stopped.has(later.record.operator) ? later : null, why };
}
