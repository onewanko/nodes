// A record of the council in plain words, for the voting tool and for both pages. Works in Node and in a browser.

export const ACTIONS = {
  handover: 'The founder hands over to the first council',
  release: 'A new edition of the rules',
  governance: 'A change of who decides, or how',
  freeze: 'An alarm: no new approvals for now',
  recovery: 'A new council after an alarm',
};
export const ROLES = { founder: 'Founder', world: 'Runs a world', app: 'Makes an app', player: 'Speaks for the players', guardian: 'Recovery holder' };
/** Who has to sign, as chapter 08 says it. */
export const NEED = {
  handover: 'The founder, all five new seats and all three recovery holders',
  release: 'Three of the five seats',
  governance: 'Four of the five seats, and everyone who is new',
  freeze: 'Two of the three recovery holders',
  recovery: 'Two of the three recovery holders, and the whole new council',
};
export const NOTICE = { handover: 30, release: 7, governance: 30, freeze: 0, recovery: 30 };

export const date = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The lines a person reads before they sign: `[label, text]`. `p` is the proposal itself. */
export function describe(p) {
  const files = Object.keys(p.files);
  return [
    ['What', ACTIONS[p.action] ?? p.action],
    ['Number', `${p.number}, after ${p.previous === 'first' ? 'nothing (it is the first)' : 'the record ' + p.previous}`],
    ['Edition of the rules', p.version],
    ['Why', p.reason],
    ['What it changes or breaks', p.impact],
    ['How to object', p.objections],
    ['Written on', date(p.issued)],
    ['Can count from', `${date(p.effective)}, after at least ${NOTICE[p.action]} days of notice`],
    ['Files', `${files.length}: ${files.slice(0, 12).join(', ')}${files.length > 12 ? ', …' : ''}`],
    ...(p.freeze ? [['After the alarm', p.freeze]] : []),
    ['Who has to sign', NEED[p.action] ?? ''],
  ];
}

/** Everyone who appears in this record or the one before it, once each: `{ key, seat, role, where }`. */
export function people(p, before) {
  const all = new Map();
  const add = (list, where) => { for (const s of list ?? []) if (!all.has(s.key)) all.set(s.key, { ...s, where }); };
  add(before?.council, 'council now'); add(before?.recovery, 'recovery now'); add(p.council, 'council after'); add(p.recovery, 'recovery after');
  return [...all.values()];
}
