// The player's account, the lists and the blocked worlds: a panel of the app itself, beside the game and never inside it.
import { keyFingerprint } from './text.mjs';
import { Account } from './account.js';
import { button, clean, day, el, link, p } from './parts.js';
import { Keys, scan } from './keys.js';

const $ = (id) => document.getElementById(id);
const TROUBLE = { slow: 'That was too often. Wait a little and try again.', device: 'This device doesn’t belong to an account any more.', authority: 'The app can’t check right now who runs the account service. Try again later.', later: 'The account service doesn’t answer right now. Try again later.' };
const system = /Windows/.test(navigator.userAgent) ? 'Windows' : /Android/.test(navigator.userAgent) ? 'Android' : /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'this computer';
const local = (address) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(address).hostname);
const browser = /Edg\//.test(navigator.userAgent) ? 'Edge' : /Firefox\//.test(navigator.userAgent) ? 'Firefox' : /Chrome\//.test(navigator.userAgent) ? 'Chrome' : 'Browser';
const label = `${browser} on ${system}`;

export class Panel {
  /** `say(text)` shows a sentence. `blocks` is the player's list of blocked worlds. */
  constructor({ account, lists, blocks, say, changed }) {
    Object.assign(this, { account, lists, blocks, say, changed, open: null });
    this.keeper = account && new Keys(this);
    document.querySelector('[data-do=close]').onclick = () => this.close();
  }
  show(what, more) { this.open = { what, more }; this.drawn = null; if (this.keeper) this.keeper.proof = null; $('panel').hidden = false; this.draw(); $('panel').scrollTop = 0; $('panel').focus(); }
  close() { this.open = this.drawn = null; $('panel').hidden = true; }
  /** Opens a job on the account website, and shows how to go on there. `part` is what the website shows first. */
  go(what, part) { return this.try(async () => { await this.account.start(what, label, part); this.show('me'); }); }
  draw() {
    const { account } = this, b = document.querySelector('[data-do=account]');
    document.body.dataset.account = account ? (account.gone ? 'gone' : account.has ? (account.isProtected ? 'protected' : 'unprotected') : 'none') : '';
    if (b) { b.hidden = !account; b.textContent = !account?.has ? 'Account' : account.isProtected ? 'Account' : 'Account: not protected'; }
    if (account?.said) { this.say(account.said); account.said = null; }
    this.drawNews();
    if (!this.open) return;
    const [title, ...all] = this[this.open.what](this.open.more), inside = all.flat().filter(Boolean), now = title + inside.map((n) => n.outerHTML).join(''), box = $('inside');
    if (box.childElementCount && (now === this.drawn || inside.every((n) => n.parentNode === box))) return; // nothing new: never take a button away while somebody presses it
    const focused = document.activeElement?.dataset?.do, typed = box.querySelector('input[type=text]')?.value, opened = [...box.querySelectorAll('details[open]')].map((d) => d.dataset.do);
    this.drawn = now;
    $('head').textContent = title;
    box.replaceChildren(...inside);
    for (const d of box.querySelectorAll('details')) if (d.dataset.do && opened.includes(d.dataset.do)) d.open = true;
    const field = box.querySelector('input[type=text]');
    if (field && typed !== undefined) field.value = typed;
    if (focused) box.querySelector(`[data-do=${focused}]`)?.focus();
  }
  /** Does something that can fail, and says it in plain words. */
  async try(work) {
    if (this.busy) return;
    this.busy = true;
    try { await work(); } catch (e) { if (e.error === 'device') { this.account.gone = true; } this.say(TROUBLE[e.error] ?? TROUBLE.later); }
    this.busy = false;
    this.draw();
  }

  // --- the account ---

  me() {
    const a = this.account, { job } = a.me;
    if (a.gone) return ['Account', p('This device was taken out of your account. If you did that yourself, all is well.'), p('You can add it again, or get your account back.'), button('Start again on this device', 'forget', () => this.try(async () => { a.gone = false; await a.forget(); }))];
    if (job) return job.what === 'add' ? this.joining(job) : this.waiting(job);
    if (!a.has) return ['Account',
      p('You can play as a guest, and then worlds forget you. With an account, worlds that know this service keep your progress. It takes one press: no email address and no password.'),
      el('div', { className: 'stack' }, button('Make an account', 'create', () => this.try(() => a.create(label)), 'main'), button('I have one: add this device', 'add', () => this.go('add')), button('I lost all my devices', 'recover', () => this.go('recover')), button('Your keys', 'keys', () => this.show('keys'), 'quiet')),
      ...this.service(a)];
    return ['Account',
      p(a.isProtected ? 'Your account is protected. Worlds that know this service remember you.' : 'Your account works, but nothing protects it yet. If you lose this device or clear this browser, it is gone for good. A passkey takes a minute.', a.isProtected ? '' : 'warn'),
      el('div', { className: 'stack' }, button(a.isProtected ? 'Devices and safety' : 'Protect my account', 'manage', () => this.go('manage'), 'main'), button('Add another device', 'another', () => this.show('another')), button('Your keys', 'keys', () => this.show('keys'))),
      a.isProtected ? p('Lost a device? Remove it under “Devices and safety”. Your email address is there too.', 'small') : null,
      el('details', { do: 'leave' }, el('summary', { textContent: 'Leave the account on this device' }), p(a.isProtected ? 'This browser forgets your account, its keys and the list of what it sent. Your account stays on your other devices, and you can add this one again.' : 'Nothing protects this account yet, so nobody can ever get it back, also not you.'), button('Forget the account here', 'forget', () => this.try(() => a.forget()))),
      ...this.service(a)];
  }
  back() { return button('‹ Account', 'back', () => this.show('me'), 'quiet tiny'); }
  keys() { return ['Your keys', this.back(), ...this.keeper.view(label)]; }
  check() { return ['Check it yourself', ...this.keeper.check()]; }

  /** On the website: passkeys, email addresses and getting an account back. */
  waiting(job) {
    const pending = job.state === 'pending', manage = job.what === 'manage', code = el('p', { className: 'code', textContent: job.code, do: 'code' });
    return ['Account',
      p(pending ? `Your account comes back after ${day(job.until)}. Then open the page once more for the second code. Until then you play as a guest.` : 'Go on at the account website. It opens next to this app, in your own browser.'),
      job.part === 'add' ? p('There, use your passkey, and then type the code that your new device shows.') : null,
      ...(manage && this.account.isProtected ? [] : [p(manage ? 'The website asks for this code:' : 'The website shows this same code:'), code]),
      el('div', { className: 'stack' }, link('Open the account website', Account.pageOf(job), 'website', 'button main'), button(pending ? 'Close' : manage ? 'I’m done' : 'Stop', 'stop-job', () => (pending ? this.close() : this.try(() => this.account.stopWaiting())), 'quiet')),
      manage && this.account.isProtected ? el('details', { do: 'asks' }, el('summary', { textContent: 'The website asks for a code from this app' }), code) : null, // an account with an email address and no passkey
      p('Type codes, your email address and your passkey only on that website. No world and no person ever needs them.', 'small')];
  }
  /** The new device: a picture to scan with a device that is in the account already (file 10, "Adding a device"). */
  joining(job) {
    const page = Account.pageOf(job);
    return ['Add this device',
      el('ol', { className: 'steps' },
        el('li', {}, p('Take a device that is already in your account. Point its camera at this picture.'), scan(page), local(page) ? p('This is a test on one computer, so a phone can’t open it yet. Use the button below.', 'warn') : null),
        el('li', {}, p('That device has to show this same code:'), el('p', { className: 'code', textContent: job.code, do: 'code' })),
        el('li', {}, p('Say yes there with your finger, face or PIN. This device then goes on by itself.'))),
      p(`It works until ${day(job.until)}.`, 'small'),
      el('details', { do: 'other' }, el('summary', { textContent: 'The other device has no camera' }), p('On that device, choose “Account”, then “Add another device”, then “Type the code”.')),
      el('div', { className: 'stack' }, link('My passkey is on this device', page, 'website'), button('Stop', 'stop-job', () => this.try(() => this.account.stopWaiting()), 'quiet'))];
  }
  /** A device that is in the account: how to bring another one in. The picture only opens the app. It gives no rights and chooses no other service (ACC-17, ACC-29). */
  another() {
    const a = this.account, address = `${location.origin}/#add=${a.id}`;
    if (!a.isProtected) return ['Add another device', this.back(), p('First protect your account. With a passkey you say yes to a new device, so that nobody else can add theirs.'), el('div', { className: 'stack' }, button('Protect my account', 'manage', () => this.go('manage'), 'main'))];
    return ['Add another device', this.back(),
      el('ol', { className: 'steps' },
        el('li', {}, p('Point the camera of the new device at this picture. This app opens there.'), scan(address), p(local(address) ? 'This is a test on one computer, so a phone can’t open it yet. Another browser on this computer can: ' : 'No camera? Open this address there: ', local(address) ? 'warn' : 'small'), el('code', { textContent: location.origin })),
        el('li', {}, p('Choose “Add this device” there. It shows a picture and a code.')),
        el('li', {}, p('Say yes with a device that has your passkey: scan the picture on the new device, or type its code here.'), button('Type the code', 'type-code', () => this.go('manage', 'add'), 'main'))),
      p('The new device makes its own key. Nothing is copied from this one.', 'small')];
  }
  /** Somebody scanned the picture above with a new device. */
  join(service) {
    const a = this.account;
    if (service !== a.id) return ['Add this device', p('This picture is for another account service than the one this app uses. Nothing was changed.', 'warn'), p('Look at the app on your other device: both have to be the same app.')];
    if (a.has) return ['Add this device', p('This device is in an account already. There is nothing to do.'), button('Account', 'back', () => this.show('me'))];
    return ['Add this device', p('Do you want this device to use the account that you have on your other device?'), p('It makes its own key and shows a picture and a code. Then you say yes with your passkey.'),
      el('div', { className: 'stack' }, button('Add this device', 'add', () => this.go('add'), 'main'), button('Not now', 'not-now', () => this.close(), 'quiet')),
      p('Only do this when the picture was on your own device.', 'small')];
  }
  service(a) {
    const { ok, why, current } = a.status();
    const where = current ? new URL(current.record.address).host : 'unknown';
    return [el('details', { do: 'service' }, el('summary', { textContent: 'Who runs this, and what they see' }),
      p(a.pin.note ?? ''),
      p('The service sees which worlds you enter with your account, and whoever can open its backup can see that too. Each world gets its own number for you, so worlds can’t compare them. Your name, your internet address and the moment of your visit can still give you away.'),
      p(`Service: ${a.pin.name ?? 'account service'} at ${where}. Fingerprint ${a.id.slice(0, 12)}…`),
      current ? link('Report a security problem', current.record.address + '/security', 'security') : null,
      p(ok ? 'The sources that say who runs it were asked, and they agree.' : why === 'conflict' ? 'Two claims about who runs this service contradict each other. Your account is paused until its three holders settle it.' : 'Who runs this service can’t be checked right now. Your account is paused, and you can play as a guest.', ok ? '' : 'warn'))];
  }

  // --- news: shown until the player has seen it (ACC-20) ---

  drawNews() {
    const a = this.account, [n, ...more] = a?.has && !a.gone ? a.unseen : [], box = $('news');
    box.hidden = !n;
    if (!n) return;
    const recovery = n.kind === 'recovery', all = recovery ? [n] : [n, ...more], id = all.map((x) => x.id + x.until).join(); // what isn't urgent is told at once, not one by one
    if (box.dataset.id === id) return;
    box.dataset.id = id;
    const say = (x) => ({
      recovery: `Somebody is getting your account back on another device. It can be finished from ${day(x.until ?? x.time)}. If that isn’t you, stop it.`,
      'device-added': 'A device was added to your account.', 'device-removed': 'A device was removed from your account.', 'email-changed': 'The email address or its check was changed for your account.', 'passkey-changed': 'The passkeys of your account were changed.',
      restored: 'Your account service went back to an earlier copy, because something broke. Look whether your devices are still right. What you changed shortly before can be gone.',
      moving: 'Your account service gets a new operator. You keep your account and your worlds. Save a printed key now, so that you can always get in.',
    }[x.kind] ?? 'Something changed in your account.');
    box.replaceChildren(...[...new Set(all.map(say))].map((text) => p(text)), el('div', { className: 'row' },
      recovery ? button('This wasn’t me', 'stop-recovery', () => this.go('manage'), 'main') : button('That was me', 'seen', () => a.seen(all.map((x) => x.id)), 'main'),
      recovery ? button('Wait 3 more days', 'pause', () => this.try(async () => { const until = await a.pause(n.recovery); this.say(`Paused. It can go on from ${day(until)}.`); })) : button('This wasn’t me', 'not-me', () => this.go('manage'))));
  }

  // --- lists, and worlds that the player doesn't want to see again ---

  mine() {
    const l = this.lists;
    const items = l.subscriptions.map((s, i) => {
      const state = l.of(s.origin), print = el('span', { className: 'small' });
      keyFingerprint(s.key).then((f) => { print.textContent = `Key ${f.slice(0, 16)}…`; });
      return el('article', {}, el('strong', { textContent: s.name ?? new URL(s.origin).host }), el('span', { className: 'small', textContent: s.origin }), print,
        !state ? p('This list doesn’t answer, or it is out of date.', 'small') : state.conflict ? p('This list contradicts itself, so its badges are off.', 'warn') : !state.complete ? p('A part of this list couldn’t be read.', 'small') : null,
        el('div', { className: 'row' }, i ? button('Show first', 'first', () => l.first(s.origin)) : null, state?.policy ? link('How it works', state.policy.policy, 'policy') : null, state?.policy ? link('Object', state.policy.appeal, 'appeal') : null, button('Remove', 'remove-list', () => l.remove(s.origin), 'quiet')));
    });
    const field = el('input', { type: 'text', placeholder: 'list.example', do: 'list-address', autocomplete: 'off', spellcheck: false }), found = this.met;
    return ['My lists', p('Anybody can run a list. It shows worlds and says what it knows about them. Looking at a list tells the worlds nothing.'), ...items,
      el('form', { onsubmit: (e) => { e.preventDefault(); this.try(async () => { const raw = field.value.trim(); let o = raw; try { o = new URL(/:\/\//.test(raw) ? raw : 'https://' + raw).origin; } catch { /* said below */ } this.met = await l.meet(o); if (!this.met) this.say('There is no list at that address, or you have it already.'); }); } }, el('label', { textContent: 'Add a list ' }, field), el('button', { textContent: 'Look', do: 'meet' })),
      found ? el('article', {}, el('strong', { textContent: found.origin }), p(`Its key has the fingerprint ${found.print}. This is the first time that this app sees it. Compare it with what the maker of the list says somewhere else.`, 'small'), button('Add this list', 'add-list', () => this.try(async () => { await l.add(found); this.met = null; }), 'main')) : null,
      el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: l.all.covers, onchange: (e) => l.showCovers(e.target.checked) }), ' Show pictures (the list sees that you load them)'),
      el('h3', { textContent: 'Blocked worlds' }), ...(this.blocks.all.length ? this.blocks.all.map((o) => el('article', {}, el('span', { textContent: o }), el('div', { className: 'row' }, button('Unblock', 'unblock', () => { this.blocks.remove(o); this.draw(); this.changed(); })))) : [p('None.', 'small')])];
  }

  /** About one world: what the lists say, and blocking and reporting it (SEC-21). */
  world({ origin, name, leave }) {
    const claims = this.lists.claims(origin), reports = claims.map((c) => ({ c, policy: this.lists.of(c.list.origin)?.policy })).filter((r) => r.policy);
    return [clean(name), p(origin, 'small'), ...badges(claims).map((b) => p(b.text, b.warn ? 'warn' : '')),
      p('This world sees your internet address and the name you typed. It runs in a locked box and can contact other servers, like any website.'),
      el('h3', { textContent: 'Something wrong here?' }),
      el('div', { className: 'stack' }, button('Never show or open this world again', 'block', () => { this.blocks.add(origin); this.close(); leave(); this.changed(); }, 'main'), ...reports.map(({ c, policy }) => link(`Report it to ${c.list.name ?? new URL(c.list.origin).host}`, policy.report, 'report'))),
      reports.length ? p('A report goes to the list, not to the world. Nothing is sent before you press send there.', 'small') : p('It is on no list that you use, so there is nobody to report it to. You can block it.', 'small')];
  }
}

/** What the player's lists say about a world, in words that don't promise too much (SEC-18 to SEC-20, LST-13). */
export function badges(claims) {
  const out = [];
  for (const { list, badge, date, paid } of claims) {
    const who = list.name ?? new URL(list.origin).host, on = date ? new Date(date * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    if (badge === 'visited') out.push({ text: `Visited by ${who} on ${on}. It can have changed since.` });
    if (badge === 'reported') out.push({ text: `Reported: ${who} warns about this world (${on}).`, warn: true });
    if (paid) out.push({ text: `Paid for its place in ${who}.` });
  }
  if (!out.some((b) => /^Visited/.test(b.text))) out.unshift({ text: 'Not reviewed' });
  return out;
}

/** Worlds that this player never wants to see again (SEC-21). Only this app knows them. */
export class Blocks {
  constructor(store) { this.store = store; }
  get all() { return this.store.get() ?? []; }
  has(origin) { return this.all.includes(origin); }
  add(origin) { if (!this.has(origin)) this.store.set([...this.all, origin]); }
  remove(origin) { this.store.set(this.all.filter((o) => o !== origin)); }
}
