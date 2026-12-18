// "Your keys": what this device keeps for the player, in plain words, and ways to check that instead of believing it.
import { lines, newKey, sign, verify } from './text.mjs';
import { button, day, el, p, seal, short, svg } from './parts.js';
import { explain, idOf, sent } from './sent.js';
import { drawing } from './qr.js';

const clock = (t) => new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const when = (t) => (new Date(t * 1000).toDateString() === new Date().toDateString() ? clock(t) : day(t));
const facts = (...pairs) => el('dl', {}, ...pairs.filter(Boolean).flatMap(([a, ...b]) => [el('dt', { textContent: a }), el('dd', {}, ...b)]));
const verdict = (className, word, text) => el('p', { className: 'verdict ' + className }, el('b', { textContent: word }), ' ' + text);

/** A picture that a camera opens. Always dark on white with an empty edge, because that is what cameras can read. */
export function scan(address) {
  const { size, d } = drawing(address), points = Math.max(3, Math.floor(236 / size)) * size;
  return el('div', { className: 'scan', do: 'scan' }, svg('svg', { viewBox: `0 0 ${size} ${size}`, width: points, height: points, role: 'img', 'aria-label': `A picture to scan. It opens ${new URL(address).host}`, 'shape-rendering': 'crispEdges' }, svg('rect', { width: size, height: size, fill: '#fff' }), svg('path', { d, fill: '#000' })));
}

export class Keys {
  constructor(panel) {
    this.panel = panel;
    sent.changed = () => { if (this.proof && !this.late) this.late = setTimeout(() => { this.late = null; this.fill(); }, 500); };
  }
  get account() { return this.panel.account; }

  /** First what everybody understands. Under "Details" what a technical person asks for. Never a private key: the app itself can't read it (IDN-1). */
  view(name) {
    const a = this.account, { panel } = this, proofs = [...a.proofs].filter(([, until]) => until > Date.now() / 1000), { current } = a.status(), r = current?.record;
    const value = (text, what) => [el('code', { textContent: text }), button('Copy', 'copy', () => navigator.clipboard.writeText(text).then(() => panel.say('Copied.'), () => panel.say('The browser didn’t let the app copy.')), 'quiet tiny', { 'aria-label': 'Copy ' + what })];
    return [
      el('div', { className: 'mine' }, seal(a.print, 84), el('div', {}, el('strong', { textContent: 'This device' }), el('span', { className: 'print', textContent: short(a.print), do: 'print' }), el('span', { className: 'small', textContent: a.me.label ?? name }))),
      p('Think of your account as a house. Each of your devices has its own key to the door, and this is the seal of the key here. The key signs for you, so you never need a password.'),
      a.has ? null : p('This key doesn’t belong to an account yet.', 'warn'),
      facts(
        ['Where it is', 'In this browser, on this device. If you clear this browser, the key is gone.'],
        ['Copying it', 'No app, world or website can, also not this one. The browser keeps it locked. Only a virus, or somebody who controls this whole device, could still get at it.'],
        a.has && ['Way back in', a.isProtected ? 'You have one: a passkey, an email address or a printed key. Only the account website shows which.' : el('span', { className: 'warn', textContent: 'None yet. If you lose this device, your account is gone.' })],
        a.has && ['Other devices', 'Each has a key of its own. The account website shows them all, with their seals.'],
        a.has && ['Confirmed', proofs.length ? proofs.map(([world, until]) => `For ${new URL(world).host} until ${when(until)}`).join('. ') + '. It is renewed while you play.' : 'Not now. Each time you enter a world you get a new confirmation, for an hour at most.']),
      el('div', { className: 'stack' }, button('Check it yourself', 'check', () => panel.show('check'), 'main'), a.has ? button('Add another device', 'another', () => panel.show('another')) : null, a.has ? button(a.isProtected ? 'All devices, and ways back in' : 'Protect my account', 'manage', () => panel.go('manage')) : null),
      p('Why isn’t the private key itself here? Because whoever sees it can be you. Nobody ever needs to see it, not even you. If somebody asks you for it, they want your account.', 'small'),
      el('details', { do: 'details' }, el('summary', { textContent: 'Details for technical people' }), facts(
        ['Kind of key', 'ECDSA on the curve P-256 with SHA-256. Signatures are the 64 bytes r and s, in base64url.'],
        ['Kept as', `A CryptoKey with extractable: false, in IndexedDB of ${location.origin}`],
        ['Public key of this device', ...value(a.me.device.key, 'the public key of this device')],
        ['Its SHA-256', ...value(a.print, 'the fingerprint of this key')],
        a.has && ['Account ID', 'It never changes, so it is never shown (rule IDN-10). You don’t need it for anything.'],
        ['Account service', r ? `${a.pin.name ?? ''} at ${r.address}` : 'Can’t be checked right now'],
        ['Its identity', ...value(a.id, 'the identity of the account service')],
        r && ['Who runs it', `Permission ${r.number}, from ${day(r.start)} until ${day(r.end)}. Two of three holders sign each one.`],
        r && ['Key of the operator', ...value(r.operator, 'the key of the operator')],
        ['Checked at', a.pin.sources.map((s) => new URL(s).host).join(', ')],
        ...Object.entries(a.me.worlds).map(([world, k]) => [`Your key for ${new URL(world).host}`, ...value(k.key, `your public key for ${new URL(world).host}`)])),
        p('Each world gets its own key, so that worlds can’t compare them.', 'small')),
    ];
  }

  // --- check it yourself ---

  /** These parts stay on the page while they work: the panel doesn't draw them again. */
  check() {
    if (this.proof) return [this.proof];
    const tried = el('div', { role: 'status', do: 'tried' }), signed = el('div', { do: 'signed' }), words = el('input', { type: 'text', maxLength: 80, value: 'I was here', do: 'words', autocomplete: 'off' });
    this.rows = new Map();
    this.list = el('ol', { className: 'sent', tabIndex: 0, 'aria-label': 'What left this device' });
    this.count = p('', 'small');
    this.proof = el('div', { className: 'proof' }, button('‹ Your keys', 'back', () => this.panel.show('keys'), 'quiet tiny'),
      el('h3', { textContent: 'Can my private key be copied out?' }),
      p('The app asks the browser for it, in both ways that a browser has.'),
      button('Try to copy it', 'try', async () => tried.replaceChildren(...(await this.steal()))), tried,
      el('h3', { textContent: 'Does my signature fit only my words?' }),
      el('form', { onsubmit: (e) => { e.preventDefault(); this.write(words.value).then((parts) => signed.replaceChildren(...parts)); } },
        el('label', {}, 'Type anything', words), el('button', { textContent: 'Sign it', do: 'sign' })), signed,
      el('h3', { textContent: 'What left this device?' }),
      p('Everything this app sends is written here first, before it goes. This list stays on this device. One-time secrets are hidden, so that you can show it to somebody.'),
      this.count, this.list,
      el('div', { className: 'row' }, button('Clear the list', 'clear', () => sent.clear(), 'quiet')),
      p('Not in it: the app’s own files, what a world sends from its own page, and what you do on the account website.', 'small'),
      el('h3', { textContent: 'What can’t this prove?' }),
      p('An app that lies could lie here too. So don’t only believe this page. Press F12 in a browser on a computer: “Network” shows everything that really leaves, and “Sources” shows the whole code of this app. Somebody technical can compare them for you.'));
    this.fill();
    return [this.proof];
  }

  /** Asks for every private key in both formats, and for one that may be copied, to show that the question itself works. */
  async steal() {
    const ask = async (key) => Promise.all(['pkcs8', 'jwk'].map((form) => crypto.subtle.exportKey(form, key).then(() => null, (e) => e.name)));
    const mine = [this.account.me.device, ...Object.values(this.account.me.worlds)], answers = (await Promise.all(mine.map((k) => ask(k.secret)))).flat(), open = (await ask((await newKey(true)).secret)).every((e) => e === null), safe = answers.every(Boolean);
    return [
      safe ? verdict('good', 'No.', `The browser refused ${answers.length} times: both ways, for ${['', 'the key', 'both keys'][mine.length] ?? `all ${mine.length} keys`} on this device.`) : verdict('bad', 'Yes!', 'A key came out. Don’t trust this app.'),
      p(open ? 'To show that the question is real, the app also made a key to throw away, which may be copied. That one came out at once.' : 'The same question about a key to throw away failed too, so this test says nothing. Try another browser.', open ? 'small' : 'warn'),
      p(`What the browser said: ${[...new Set(answers)].join(', ')}`, 'small'),
    ];
  }

  /** Signs the words, and shows that one other letter is enough to break it. The first line keeps this signature from ever counting for something else (IDN-3). */
  async write(words) {
    if (!words.trim()) return [p('Type a word first.', 'warn')];
    const { key, secret } = this.account.me.device, text = (w) => lines('onewanko.check.v1', w), signature = await sign(secret, text(words)), fits = (w) => w && verify(key, signature, text(w));
    const letters = [...words], at = letters.findLastIndex((c) => /\S/.test(c)), answer = el('div', { role: 'status', do: 'fits' });
    letters[at] = letters[at] === 'a' ? 'e' : 'a';
    const look = async () => { const w = other.value, good = await fits(w); if (w === other.value) answer.replaceChildren(good ? verdict('good', 'It fits.', 'These are exactly the words you signed.') : verdict('bad', 'It doesn’t fit.', 'These are not the words you signed.')); };
    const other = el('input', { type: 'text', maxLength: 80, value: letters.join(''), do: 'changed', autocomplete: 'off', oninput: look });
    await look();
    return [await fits(words) ? verdict('good', 'It fits.', `The key of this device signed “${words}”.`) : verdict('bad', 'It doesn’t fit.', 'Something is wrong with this app.'), el('label', {}, 'And with one letter different? Change it as you like', other), answer,
      el('details', {}, el('summary', { textContent: 'The signature' }), facts(['Signature', el('code', { textContent: signature })], ['Signed text', el('code', { textContent: text(words) })], ['Public key', el('code', { textContent: key })]))];
  }

  /** Brings the list up to date. A line that somebody has open, or is on, stays where it is. */
  fill() {
    const all = sent.all, still = this.list.contains(document.activeElement) || this.list.querySelector('[open]'), fresh = [];
    for (const e of all) {
      const id = idOf(e), { who, host, what } = explain(e);
      let row = this.rows.get(id);
      if (!row) {
        row = el('li', {}, el('details', {}, el('summary', {}, el('span', { textContent: what }), el('span', { className: 'small' })), facts(['To', `${who}, ${host}`], ['Address', el('code', { textContent: e.address })], ['Contents', el('code', {})], ['When', ''])));
        this.rows.set(id, row);
        fresh.push(row);
      }
      const [contents, last] = [...row.querySelectorAll('dd')].slice(2);
      row.querySelector('summary .small').textContent = `${who}. ${when(e.last)}${e.times > 1 ? `, ${e.times} times` : ''}`;
      contents.firstChild.textContent = e.text || 'Nothing besides the address';
      last.textContent = e.times > 1 ? `${e.times} times, from ${when(e.first)} until ${when(e.last)}. These are the contents of the last one.` : when(e.last);
    }
    const ids = new Set(all.map(idOf));
    for (const id of this.rows.keys()) if (!ids.has(id)) this.rows.delete(id);
    if (still && all.length) this.list.prepend(...fresh); else this.list.replaceChildren(...all.map((e) => this.rows.get(idOf(e))));
    this.count.textContent = all.length ? `${all.length === 1 ? 'One kind' : `${all.length} kinds`} of message, the newest first. Open one to see exactly what was in it.` : 'Nothing yet, or you cleared the list.';
  }
}
