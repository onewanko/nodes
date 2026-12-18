// Checks the public record of decisions about the protocol (chapter 08, GOV-21 to GOV-31). It only checks and advises:
// nothing here installs anything, and a recovery or a release counts only when the person who runs a node accepts it (GOV-20).
import { bytesOf, DAY, fingerprint, isKey, isNumber, isObject, isSecret, lines, strictJson, verify } from '../shared/text.mjs';

const FIELDS = ['action', 'number', 'previous', 'issued', 'effective', 'version', 'files', 'reason', 'impact', 'objections', 'council', 'recovery'];
const NOTICE = { handover: 30, release: 7, governance: 30, freeze: 0, recovery: 30 };
const ROLES = ['app', 'founder', 'player', 'world', 'world'], AFTER = ['app', 'player', 'player', 'world', 'world'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (o) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1));
const text = (v) => typeof v === 'string' && v.length > 0;
export const isStart = async (council, recovery) => council.length === 5 && recovery.length === 3 && same(council.map((s) => s.role).sort(), ROLES) && recovery.every((s) => s.role === 'guardian');

function isFiles(files) {
  if (!isObject(files)) return false;
  const names = Object.keys(files);
  const right = (n) => n.split('/').every((p) => /^[A-Za-z0-9._-]+$/.test(p) && p !== '.' && p !== '..');
  return names.length > 0 && names.every(right) && new Set(names.map((n) => n.toLowerCase())).size === names.length && Object.values(files).every(isSecret);
}
async function isRoster(council, recovery) {
  if (!Array.isArray(council) || !Array.isArray(recovery) || council.length !== 5 || recovery.length !== 3) return false;
  const all = [...council, ...recovery];
  if (!all.every((s) => isObject(s) && same(Object.keys(s).sort(), ['key', 'role', 'seat']) && /^[A-Za-z0-9-]{1,32}$/.test(s.seat))) return false;
  if (new Set(all.map((s) => s.seat)).size !== 8 || new Set(all.map((s) => s.key)).size !== 8) return false;
  const roles = council.map((s) => s.role).sort();
  return (same(roles, ROLES) || same(roles, AFTER)) && recovery.every((s) => s.role === 'guardian') && (await Promise.all(all.map((s) => isKey(s.key)))).every(Boolean);
}

/** One record as it was published: `{ id, p, votes: Set of the keys that really signed }`, or null (GOV-24, GOV-29 to GOV-31). */
export async function readRecord(raw) {
  try {
    const r = typeof raw === 'string' ? strictJson(raw) : raw;
    if (typeof raw === 'string' && bytesOf(raw).length > 1 << 20) return null;
    if (!isObject(r) || typeof r.text !== 'string' || !Array.isArray(r.votes) || r.votes.length > 32 || (await fingerprint(r.text)) !== r.id) return null;
    const p = strictJson(r.text);
    if (!isObject(p) || !Object.hasOwn(NOTICE, p.action) || !same(Object.keys(p).sort(), [...FIELDS, ...(p.action === 'recovery' ? ['freeze'] : [])].sort())) return null;
    if (!isNumber(p.number, 1) || ![p.issued, p.effective].every((t) => isNumber(t)) || !(p.previous === 'first' || isSecret(p.previous)) || ![p.version, p.reason, p.impact, p.objections].every(text)) return null;
    if (!isFiles(p.files) || !(await isRoster(p.council, p.recovery)) || (p.action === 'recovery' && !isSecret(p.freeze))) return null;
    const votes = new Set();
    for (const v of r.votes) if (isObject(v) && typeof v.key === 'string' && (await verify(v.key, v.signature, lines('onewanko.governance.v1', r.id, v.key)))) votes.add(v.key);
    return { id: r.id, p, votes };
  } catch { return null; }
}

/**
 * May this record follow the trusted one? `trusted` is the accepted record, or null before the handover.
 * `seen`: when this operator first saw the whole text, if there is no other proof that it was public.
 * Gives `{ ok, why }`.
 */
export async function follows(r, trusted, { founder, now, seen, freeze = null, accepted = false, retired = new Set() }) {
  const no = (why) => ({ ok: false, why }), { p } = r, count = (keys) => new Set(keys.filter((k) => r.votes.has(k))).size, keys = (l) => l.map((s) => s.key);
  const from = Math.max(p.issued, seen ?? p.issued);
  if (now < p.issued || now < p.effective || p.effective < p.issued + NOTICE[p.action] * DAY || now < from + NOTICE[p.action] * DAY) return no('the notice isn’t over');
  if (p.action === 'handover') {
    if (trusted || p.number !== 1 || p.previous !== 'first') return no('a handover comes first, and once');
    const all = [founder, ...keys(p.council), ...keys(p.recovery)];
    if (!(await isStart(p.council, p.recovery)) || new Set(all).size !== 9) return no('five seats, three recovery holders and the founder need nine different keys');
    return count(all) === 9 ? { ok: true } : no('the founder and all eight holders have to sign');
  }
  if (!trusted) return no('the handover is missing');
  const t = trusted.p;
  if (p.number !== t.number + 1 || p.previous !== trusted.id) return no('it doesn’t follow the last accepted record');
  const council = keys(t.council), guards = keys(t.recovery), rosters = same(p.council, t.council) && same(p.recovery, t.recovery), files = same(sorted(p.files), sorted(t.files)) && p.version === t.version;
  if (p.action === 'freeze') return rosters && files && count(guards) >= 2 ? { ok: true } : no('two recovery holders, and nothing else changed');
  if (freeze && p.action !== 'recovery') return no('approvals are frozen');
  if (p.action === 'release') return !rosters ? no('a release can’t change who decides') : count(council) >= 3 ? { ok: true } : no('three seats have to sign');
  const old = new Set([...council, ...guards]), incoming = [...keys(p.council), ...keys(p.recovery)].filter((k) => !old.has(k));
  if (incoming.some((k) => retired.has(k) || k === founder)) return no('an old key never comes back');
  if (count(incoming) !== incoming.length) return no('every new holder has to accept');
  if (p.action === 'governance') {
    if (count(council) < 4) return no('four seats have to sign');
    if (!same(p.recovery, t.recovery) && count(guards) < 2) return no('a change of the recovery holders needs two of them');
    return { ok: true };
  }
  if (!freeze || p.freeze !== freeze.id) return no('a recovery belongs to a freeze');
  if (!files || !same(p.recovery, t.recovery)) return no('a recovery changes only the council');
  if (count(guards) < 2 || count(keys(p.council)) !== 5) return no('two recovery holders and the whole new council have to sign');
  return accepted ? { ok: true } : no('the person who runs this node has to accept it');
}

/** The whole history, as far as it can be trusted: `{ trusted, freeze, conflict, rejected }`. `accept` has the recoveries that the operator checked. */
export async function history(records, { founder, now, seen = {}, accept = new Set(), abandoned = new Set() }) {
  const all = [...new Map((await Promise.all(records.map(readRecord))).filter(Boolean).map((r) => [r.id, r])).values()], rejected = new Set(abandoned), retired = new Set();
  let trusted = null;
  for (;;) {
    const freezes = [], next = [];
    for (const r of all) {
      if (rejected.has(r.id) || r.id === trusted?.id) continue;
      if (r.p.action === 'freeze' && trusted && (await follows(r, trusted, { founder, now, seen: seen[r.id] })).ok) freezes.push(r);
    }
    const freeze = freezes[0] ?? null;
    for (const r of all) if (!rejected.has(r.id) && r.p.action !== 'freeze' && (await follows(r, trusted, { founder, now, seen: seen[r.id], freeze: r.p.action === 'recovery' ? freezes.find((f) => f.id === r.p.freeze) ?? freeze : freeze, accepted: accept.has(r.id), retired })).ok) next.push(r);
    if (!next.length) return { trusted, freeze, conflict: null, rejected };
    if (next.length > 1) return { trusted, freeze, conflict: next.map((r) => r.id), rejected }; // stay at the last common record
    const [one] = next;
    if (one.p.action === 'recovery') for (const r of all) if (r.p.previous === trusted.id && r.id !== one.id && r.p.action !== 'freeze') rejected.add(r.id);
    if (trusted) for (const s of [...trusted.p.council, ...trusted.p.recovery]) if (![...one.p.council, ...one.p.recovery].some((x) => x.key === s.key)) retired.add(s.key);
    for (const r of all) if (r.id !== one.id && r.p.previous === trusted?.id) rejected.add(r.id);
    trusted = one;
  }
}
/** Are these exactly the files of the record? `files`: name to its bytes (GOV-31). */
export async function rightFiles(record, files) {
  const names = Object.keys(record.p.files);
  return names.length === Object.keys(files).length && (await Promise.all(names.map(async (n) => Object.hasOwn(files, n) && (await fingerprint(files[n])) === record.p.files[n]))).every(Boolean);
}
