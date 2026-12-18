// One record of the council on a page: the proposal in plain words, and the seal of everyone who appears in it.
// Everything that comes from the record is set as text, never as markup (MSG-60).
import { el, seal, short } from './app/web/parts.js';
import { keyFingerprint } from './shared/text.mjs';
import { describe, people, ROLES } from './council/words.mjs';

/** `r` comes from readRecord, `before` is the proposal of the record before it (or null), `state` a short word about it. */
export async function showRecord(r, before, state = '') {
  const all = people(r.p, before), seen = new Set(all.map((s) => s.key)), strangers = [...r.votes].filter((k) => !seen.has(k));
  const seat = async (key, name, role) => {
    const print = await keyFingerprint(key), signed = r.votes.has(key);
    return el('li', { className: signed ? 'signed' : '' }, seal(print, 40),
      el('div', {}, el('strong', { textContent: name }), el('span', { className: 'soft', textContent: role }), el('span', { className: 'letters', textContent: short(print) })),
      el('span', { className: signed ? 'yes' : 'soft', textContent: signed ? 'Signed' : 'Not yet' }));
  };
  return el('article', { className: 'record' },
    el('div', { className: 'line' }, el('h3', { textContent: `${r.p.number}. ${describe(r.p)[0][1]}` }), state && el('span', { className: 'state', textContent: state })),
    el('dl', {}, ...describe(r.p).slice(1).flatMap(([label, text]) => [el('dt', { textContent: label }), el('dd', { textContent: text })]), el('dt', { textContent: 'Fingerprint of the text' }), el('dd', { className: 'print', textContent: r.id })),
    el('h4', { textContent: `Signatures (${r.votes.size})` }),
    el('ul', { className: 'seats' }, ...(await Promise.all(all.map((s) => seat(s.key, s.seat, `${ROLES[s.role] ?? s.role}, ${s.where}`)))),
      ...(await Promise.all(strangers.map((k) => seat(k, 'A key outside the rosters', 'Before the handover this is the founder’s key'))))),
    el('details', {}, el('summary', { textContent: 'Every field of the proposal' }), el('pre', { textContent: r.p && JSON.stringify(r.p, null, 1) })));
}
