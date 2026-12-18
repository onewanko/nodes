// The website of the account service: the only place for passkeys, email addresses, codes and printed keys (ACC-16).
import { el, p, seal, short } from '/parts.js';

const $ = (id) => document.getElementById(id), main = $('main');
const page = /^\/job\/([A-Za-z0-9_-]{43})$/.exec(location.pathname)?.[1];
let view = null, drawn = '', unsaved = null, mailing = null, editing = false; // `mailing`: the address that a code was just sent to
// What came after the `#`: the code in a scanned picture, or what to show first. A browser never sends this part to a server.
const after = location.hash.slice(1), scanned = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(after) ? after : null, prints = new Map();
let adding = after === 'add';
if (after) history.replaceState(null, '', location.pathname);

// --- small helpers ---

const toText = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const toBytes = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const random = () => toText(crypto.getRandomValues(new Uint8Array(32)));
const when = (t) => new Date(t * 1000).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const clock = (t) => new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const facts = (...pairs) => el('dl', {}, ...pairs.flatMap(([dt, dd]) => [el('dt', { textContent: dt }), el('dd', { textContent: dd })]));
const h1 = (textContent) => el('h1', { textContent }), h2 = (textContent) => el('h2', { textContent });
const button = (textContent, what, work, className = '', name = null) => el('button', { type: 'button', textContent, do: what, className, onclick: () => attempt(work), ...(name ? { 'aria-label': name } : {}) });
const field = (text, what, props = {}) => { const input = el('input', { do: what, autocomplete: 'off', spellcheck: false, ...props }); return [el('label', {}, text, input), input]; };
let quiet;
const say = (text) => { $('say').textContent = text; $('say').hidden = !text; clearTimeout(quiet); quiet = setTimeout(() => { $('say').hidden = true; }, 9000); };

async function ask(name, value = {}) {
  const r = await fetch('/site/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page, view: view ?? undefined, ...value }) }).catch(() => null);
  const o = await r?.json().catch(() => null);
  if (!o) throw new Error('The account service doesn’t answer right now. Try again in a moment.');
  if (!r.ok) throw new Error(o.text ?? (o.error === 'slow' ? 'That was too often. Wait a little.' : 'That didn’t work. Try again in a moment.'));
  return o;
}
let busy = false, turns = 0;
async function attempt(work) {
  if (busy) return;
  busy = true; turns++; say('');
  const all = [...main.querySelectorAll('button:enabled')]; // one that waits for a tick goes on waiting
  for (const b of all) b.disabled = true;
  try { await work(); } catch (e) { say(['NotAllowedError', 'AbortError'].includes(e.name) ? 'The passkey was not used. Nothing changed.' : e.name === 'InvalidStateError' ? 'This device already has a passkey for this account.' : e.message); }
  busy = false;
  for (const b of all) b.disabled = false;
  await refresh();
}

/** Something to tick before a button works. */
function tick(text, what, go) { const box = el('input', { type: 'checkbox', do: what, onchange: () => { go.disabled = !box.checked; } }); go.disabled = true; return el('label', { className: 'tick' }, box, el('span', { textContent: text })); }

// --- passkeys: the device asks for a finger, a face or a PIN every time (IDN-27) ---

const listed = (ids) => ids.map((id) => ({ type: 'public-key', id: toBytes(id) }));
async function yes(q) {
  const c = await navigator.credentials.get({ publicKey: { challenge: toBytes(q.challenge), rpId: q.rp, allowCredentials: listed(q.allow), userVerification: 'required', timeout: 240000 } }), r = c.response;
  return { id: toText(c.rawId), clientData: toText(r.clientDataJSON), data: toText(r.authenticatorData), signature: toText(r.signature) };
}
async function make(q) {
  const c = await navigator.credentials.create({ publicKey: {
    challenge: toBytes(q.create), rp: { id: q.rp, name: 'Onewanko account' }, user: { id: toBytes(q.user), name: 'Onewanko account', displayName: 'Onewanko account' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }], excludeCredentials: listed(q.allow), authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' }, attestation: 'none', timeout: 240000,
  } });
  return { id: toText(c.rawId), clientData: toText(c.response.clientDataJSON), attestation: toText(c.response.attestationObject) };
}
const SAID = { remove: 'The device is removed for good. Worlds stop it within an hour at the latest.', email: 'Saved. This address brings your account back from now on.', 'email-remove': 'Your email address is gone from your account.', 'passkey-add': 'You have one more passkey now.', printed: 'Your printed key works from now on.', stop: 'Stopped. Nobody got your account.' };
/** Shows exactly what changes, then asks for the passkey. Only that change is approved. */
function confirm(action, params, more = {}) {
  return async () => {
    const q = await ask('prepare', { action, params });
    if (action === 'email') mailing = null; // its code is used up now
    drawn = '';
    await new Promise((ok, no) => {
      main.replaceChildren(h1(q.text + '?'), p('Your passkey approves exactly this, and nothing else.'), el('div', { className: 'row' }, el('button', { type: 'button', className: 'main', textContent: 'Approve with my passkey', do: 'approve', onclick: ok }), el('button', { type: 'button', textContent: 'Not now', do: 'no', onclick: () => no(new Error('Nothing changed.')) })));
      main.focus();
    });
    const answer = await yes(q), r = await ask('act', { id: q.id, answer, made: more.create ? await make(q) : undefined });
    say(r.state === 'saving' ? (r.blocked ? 'The device is blocked now. The rest is saved as soon as the backup answers.' : 'It is kept, and counts as soon as the backup has it.') : SAID[action] ?? 'Done.');
    if (action === 'printed') unsaved = null;
    if (action === 'email') editing = false;
  };
}

// --- printed keys are made here, on the player's own device (ACC-36, IDN-26) ---

async function newPrinted() {
  const secret = random(), handle = random(), print = toText(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`onewanko.printed.v1\n${secret}`)));
  return { text: `${handle}.${secret}`, handle, verifier: print };
}
function paper(k, next) {
  const go = next(), box = tick('I wrote it down or printed it, and it isn’t only on this device', 'saved', go);
  return [h1('Your printed key'), p('With this key you get your account back at once, also when everything else is gone. It works one time. Anybody who has it can take your account, so keep it like money.'),
    el('p', { className: 'key', textContent: k.text, do: 'key' }), p(`Onewanko account key. For the service at ${location.origin}`, 'soft'),
    el('div', { className: 'row noprint' }, el('button', { type: 'button', textContent: 'Print', onclick: () => print() }), el('button', { type: 'button', textContent: 'Copy', onclick: () => navigator.clipboard.writeText(k.text).then(() => say('Copied. Paste it somewhere safe, and not in a chat.')) })), el('div', { className: 'noprint' }, box), el('div', { className: 'row' }, go, button('Not now', 'no', () => { unsaved = null; }))];
}

// --- the pages ---

const PAGES = {
  over: (s) => [h1(s.state === 'done' ? 'Done' : 'This page is finished'), p(s.state !== 'done' && s.for === 'add' ? 'No device was added. If somebody sent you the picture or the link, they were trying to get into your account. You did the right thing.' : s.state === 'done' ? (s.for === 'add' ? `“${s.label}” is in your account now. It can play at once. After 3 days it can also change the account. You can close this page.` : s.for === 'recover' ? `“${s.label}” has your account now. All earlier devices were removed.` : 'Everything is saved. You can go back to the game.') : 'Nothing changed here. Start again in the game if you still need it.')],
  saving: () => [h1('Almost done'), p('Your change waits for the backup. It counts as soon as the backup has it. You can close this page: the game shows when it is ready.')],

  /** What ACC-18 wants to be seen before a yes. A picture can come from a stranger, so the player has to look at the new device and say so. */
  add(s) {
    if (scanned && scanned !== s.code) return [h1('Something is wrong with that picture'), p('The picture that you scanned and this request don’t belong together. Nothing was added.', 'warn'), p('Start again on your new device, and scan the picture there.')];
    const go = button('Add it to my account', 'add', async () => { const q = await ask('prepare', { action: 'add' }), r = await ask('act', { id: q.id, answer: await yes(q) }); if (r.state === 'saving') say('It waits for the backup.'); }, 'main');
    // A request lasts 10 minutes (ACC-19), so its end says when it began.
    return [h1('Add a new device to your account?'), facts(['Device', `“${s.label}”, as it calls itself`], ['It asked', `Today at ${clock(s.until - 600)}. It works until ${clock(s.until)}`], ['It gets', 'Your whole account: it can play as you in every world']),
      p('The new device shows this code:'), p(s.code, 'code'), p('Only go on if you see this code on your own new device right now.', 'warn'),
      p('Did somebody send you this picture or link, or are they telling you on the phone what to press? Then stop. They want your account.'),
      tick('I am looking at my own new device, and it shows this same code', 'same', go),
      el('div', { className: 'row' }, go, button('This isn’t mine', 'refuse', () => ask('refuse')))];
  },
  /** For a device without a camera: the code of the new device finds the page above. */
  adding(s) {
    const [label, code] = field('The code on the new device', 'new-code', { placeholder: 'ABCD-2345', autocapitalize: 'characters' }), settings = button('All settings', 'settings', () => { adding = false; });
    if (!s.view.mayChange) return [h1('Add a device'), p(`This device is new itself. From ${when(s.view.approves)} you can add others here. Until then, scan the picture on the new device with one that you had before.`, 'warn'), el('div', { className: 'row' }, settings)];
    return [h1('Add a device'), p('On the new device, open the app and choose “Account”, then “I have one: add this device”. It shows a picture with a code under it.'), label,
      el('div', { className: 'row' }, button('Go on', 'find', async () => { location.assign('/job/' + (await ask('find', { code: code.value })).page); }, 'main'), settings)];
  },

  locked: () => [h1('Open your account'), p('Use the passkey of this account. Nothing is shown before that.'), el('div', { className: 'row' }, button('Use my passkey', 'unlock', async () => { const q = await ask('prepare', { action: 'see' }); ({ view } = await ask('unlock', { id: q.id, answer: await yes(q) })); }, 'main'))],
  code: () => { const [label, input] = field('The code that the game shows', 'job-code', { placeholder: 'ABCD-2345' }); return [h1('Is this your account?'), p('This account has no passkey yet. Type the code from the game, so that a link alone is never enough.'), label, el('div', { className: 'row' }, button('Go on', 'unlock', async () => { ({ view } = await ask('unlock', { code: input.value })); }, 'main'))]; },

  settings(s) {
    const v = s.view, me = v.devices.find((d) => d.key === v.me), out = [h1('Your account')];
    if (!v.mayChange) out.push(p(`This device is new. You can look, and from ${when(v.approves)} you can change things here.`, 'warn'));
    if (v.recovery) out.push(p(`“${v.recovery.label}” is getting this account. It can finish from ${when(v.recovery.until)}.`, 'warn'), el('div', { className: 'row' }, button('Stop it', 'stop', confirm('stop'), 'main')));
    if (v.first) return [...out, p('Your account isn’t protected. If you lose this device, it is gone. Anybody with this device unlocked could also take it.', 'warn'), p('A passkey is kept by your device and opens with your finger, your face or your PIN. Nobody else ever gets it.'),
      el('div', { className: 'row' }, button('Make a passkey', 'protect', async () => { const q = await ask('prepare', { action: 'protect' }); await ask('act', { id: q.id, made: await make(q) }); say('Your account is protected now. Add ' + (hasMail(s) ? 'an email address or a printed key' : 'a printed key') + ' too, in case you lose the passkey.'); }, 'main'))];
    if (!v.passkeys.length) return [...out, p(`This account has an email address (${v.email.address}) and no passkey. Adding one takes two codes, 3 days apart. Your devices keep working.`), el('div', { className: 'row' }, button('Send the first code', 'recover', () => ask('recover'), 'main'))];

    const way = (name, has, more) => el('li', { className: has ? 'has' : '' }, el('b', { textContent: name }), el('span', { textContent: has ? 'Set up' : 'Not yet' }), el('small', { textContent: more }));
    out.push(p((v.email || !hasMail(s)) && v.printed ? 'You have every way back in.' : 'These bring you back when something is lost. Two of them are better than one.'), el('ul', { className: 'ways' },
      way('Passkey', true, 'Says yes to changes, with your finger, face or PIN'), (v.email || hasMail(s)) && way('Email address', v.email, v.check ? 'With a passkey next to it, and no wait' : 'Two codes, 3 days apart'), way('Printed key', v.printed, 'Works also when everything else is gone')));

    out.push(h2('Devices'), p('Lost one? Remove it here, and it can’t play as you any more.', 'soft'));
    for (const d of v.devices) out.push(el('div', { className: 'item' }, seal(prints.get(d.key), 48), el('div', {}, p(d.label + (d === me ? ' (this one)' : '')), p(short(prints.get(d.key)), 'print'), p(d.state === 'blocked' ? 'Blocked' : `Added ${when(d.added)}`, 'soft')), button('Remove', 'remove', confirm('remove', { device: d.key }), '', `Remove ${d.label}, ${short(prints.get(d.key))}`)));
    out.push(el('div', { className: 'row' }, button('Add a device', 'add-device', () => { adding = true; })));

    out.push(h2('Passkeys'));
    for (const k of v.passkeys) out.push(el('div', { className: 'item' }, p(`Made ${when(k.enrolled)}`), v.passkeys.length > 1 && button('Remove', 'passkey-remove', confirm('passkey-remove', { passkey: k.id }))));
    out.push(el('div', { className: 'row' }, button('Add a passkey', 'passkey-add', confirm('passkey-add', {}, { create: true }))));

    if (v.email || hasMail(s)) out.push(h2('Email address'));
    if (!hasMail(s)) {
      if (v.email) out.push(p(`${v.email.address}. This service can’t send email right now, so the address doesn’t bring you back until it can.`), el('div', { className: 'row' }, button('Remove the address', 'email-remove', confirm('email-remove'))));
    } else if (mailing) {
      const [label, code] = field(`The code from ${mailing}`, 'email-code', { inputMode: 'numeric', placeholder: '1234 5678' });
      out.push(p(`A code is on its way to ${mailing}. It works for 10 minutes.`), mailbox(s), label, el('div', { className: 'row' }, button('Use this address', 'email-set', () => confirm('email', { address: mailing, code: code.value })(), 'main'), button('Another address', 'email-other', () => { mailing = null; editing = true; })));
    } else if (v.email && !editing) {
      out.push(p(`${v.email.address}, checked by ${v.email.provider}. ${v.check ? 'To get your account back you also need a passkey then, and there is no wait.' : 'Two codes, 3 days apart, bring your account back.'}`), el('div', { className: 'row' }, button('Change the address', 'email-change', () => { editing = true; }), button('Remove the address', 'email-remove', confirm('email-remove'))));
    } else {
      const [label, to] = field(v.email ? `The new address, instead of ${v.email.address}` : 'Your email address', 'email', { type: 'email' });
      out.push(p('It is only used to get your account back, and to warn you. You get a code there, to show that it is yours.'), label, el('div', { className: 'row' }, button('Send a code', 'mail', async () => { await ask('mail', { address: to.value }); mailing = to.value.trim(); }, 'main'), v.email && button('Keep the old one', 'email-keep', () => { editing = false; })));
    }
    if (v.email && hasMail(s)) {
      out.push(el('div', { className: 'item' }, el('div', {}, p('Ask for a passkey next to the email code'), p(v.check ? 'On. Whoever reads your mail can’t take your account.' : 'Off. Whoever reads your mail for 3 days can take your account.', 'soft')), button(v.check ? 'Turn off' : 'Turn on', 'check', confirm('check', { on: !v.check }))));
      const others = v.providers.filter((x) => x !== v.email.provider);
      if (others.length) { const [l, i] = field(`The code that ${others[0]} sends to ${v.email.address}`, 'move-code', { inputMode: 'numeric' }); out.push(el('details', {}, el('summary', { textContent: `Let ${others[0]} check your email instead of ${v.email.provider}` }), p('It costs nothing, and you need no reason.'), el('div', { className: 'row' }, button('Send a code', 'move-mail', async () => { await ask('mail', { provider: others[0] }); say('A code is on its way.'); })), l, el('div', { className: 'row' }, button(`Move to ${others[0]}`, 'move', () => confirm('provider', { provider: others[0], code: i.value })())))); }
    }
    out.push(h2('Printed key'), p(v.printed ? 'You have one. A new one replaces it.' : 'A key on paper. It works once, at once, and needs nothing else.'), el('div', { className: 'row' }, button(v.printed ? 'Make a new one' : 'Make one', 'printed', async () => { unsaved = await newPrinted(); })));
    return out;
  },
  print: () => paper(unsaved, () => button('Use this key', 'printed-use', confirm('printed', { handle: unsaved.handle, verifier: unsaved.verifier }), 'main')),

  recover(s) {
    const [l1, to] = field('The email address of your account', 'email', { type: 'email' }), [l2, key] = field('Your printed key', 'printed-key');
    return [h1('Get your account back'), p(`It comes to “${s.label}”, which shows the code ${s.code}. Do this only for a device in your own hands.`), p('Is your passkey on this device, for example because your phone maker keeps it? Then go back to the app and choose “I have one: add this device”. That is quicker.', 'soft'), ...(hasMail(s) ? [h2('With your email address'), l1, el('div', { className: 'row' }, button('Send a code', 'recover', () => ask('recover', { address: to.value }), 'main')),
      p('If your account also asks for your passkey, there is no wait. If not, you get a second code after 3 days, and play as a guest until then. Your other devices hear about it and can stop it.', 'soft')] : []),
      h2('With your printed key'), l2, el('div', { className: 'row' }, button('Use my printed key', 'printed-recover', async () => { const [handle, secret, ...more] = key.value.replace(/\s/g, '').split('.'); if (!secret || more.length) throw new Error('That isn’t a printed key.'); unsaved = { ...(await newPrinted()), old: { handle, secret } }; })), p('It works once. You get a new one in the same step.', 'soft')];
  },
  replace: () => paper(unsaved, () => button('I have the new key. Get my account back', 'printed-finish', async () => {
    const { old, handle, verifier } = unsaved, made = await passkeyIfPossible();
    try { await ask('printed', { ...old, next: { handle, verifier }, saved: true, ...made }); } finally { unsaved = null; }
  }, 'main')),

  first(s) { const [l, code] = field('The code from your mailbox', 'code', { inputMode: 'numeric', placeholder: '1234 5678' }); return [h1('Type the first code'), p('If this address belongs to an account here, a code is on its way. It works for 10 minutes.'), l, el('div', { className: 'row' }, button('Go on', 'code-first', () => ask('code', { code: code.value }), 'main')), mailbox(s)]; },
  check: () => [h1('And your passkey'), p('This account always asks for a passkey next to the code. Then there is no wait.'), el('div', { className: 'row' }, button('Use my passkey', 'extra', async () => { const q = await ask('prepare', { action: 'finish' }); await ask('extra', { id: q.id, answer: await yes(q) }); }, 'main'))],
  wait: (s) => [h1('Now you wait'), p(`From ${when(s.until)} you can get the second code here. It has to be used within a day after that.`), p('Your other devices and your mailbox hear about this. If somebody stops or pauses it there, it ends or takes longer. Keep this page, or open it again from the game.')],
  second(s) {
    const [l, code] = field('The second code', 'code', { inputMode: 'numeric', placeholder: '1234 5678' });
    return [h1('The last step'), p(s.setup ? 'Get the second code, and make your first passkey with it.' : 'Get the second code. With it, all earlier devices are removed and this one gets your account.'), el('div', { className: 'row' }, button('Send the second code', 'again', async () => { await ask('again'); say('A code is on its way to your mailbox.'); })), l,
      el('div', { className: 'row' }, button('Finish', 'code-second', async () => ask('code', { code: code.value, ...(await passkeyIfPossible(s.setup)) }), 'main')), mailbox(s)];
  },
};
/** A service without an email provider doesn't offer what it can't do. */
const hasMail = (s) => s.about?.email !== false;
const mailbox = (s) => s.about?.mailbox && el('p', { className: 'soft' }, 'In this test no real email is sent. ', el('a', { href: s.about.mailbox, target: '_blank', rel: 'noreferrer', textContent: 'Open the test mailbox' }));

/** A new passkey belongs to getting an account back, when this device can make one (IDN-44). */
async function passkeyIfPossible(needed = false) {
  if (!window.PublicKeyCredential) { if (needed) throw new Error('This browser can’t make a passkey. Try another browser.'); return {}; }
  const q = await ask('prepare', { action: 'finish' });
  try { return { id: q.id, made: await make(q) }; } catch (e) { if (needed) throw e; say('You go on without a passkey. Add one soon.'); return {}; }
}

function which(s) {
  if (s.state === 'saving') return 'saving';
  if (s.state === 'done' || s.state === 'refused') return 'over';
  if (s.state === 'pending') return s.now < s.until ? 'wait' : 'second';
  if (s.for === 'add') return 'add';
  if (s.mailed) return s.stage === 'check' ? 'check' : 'first';
  if (s.for === 'recover') return unsaved ? 'replace' : 'recover';
  if (!s.view) return s.locked === 'code' ? 'code' : 'locked';
  return unsaved ? 'print' : adding && s.view.passkeys.length ? 'adding' : 'settings';
}
/** Draws again only when something changed, so that nobody loses what they were typing. */
async function refresh() {
  if (busy || !page) return;
  const turn = turns;
  let s;
  try { s = await ask('look'); } catch (e) { if (!drawn) main.replaceChildren(h1('This page doesn’t work any more'), p(e.message)); return; }
  if (turn !== turns) return; // an answer from before the last press says nothing about now
  if (!s.view) view = null;
  for (const { key } of s.view?.devices ?? []) if (!prints.has(key)) prints.set(key, toText(await crypto.subtle.digest('SHA-256', toBytes(key))));
  const name = which(s), { now, ...rest } = s, key = JSON.stringify([name, rest, unsaved?.text, mailing, editing]);
  if (key === drawn && main.dataset.page === name) return;
  drawn = key;
  main.dataset.page = name;
  main.replaceChildren(...PAGES[name](s).flat().filter(Boolean));
  main.focus({ preventScroll: true });
  $('foot').replaceChildren(...[s.about?.note && p(s.about.note), el('p', {}, el('a', { href: '/security', textContent: 'Report a security problem' }))].filter(Boolean));
}
if (page) { await refresh(); setInterval(refresh, 4000); }
else main.replaceChildren(h1('Onewanko account service'), p('You open your account from the app: choose “Account” there. This address alone does nothing.'));
