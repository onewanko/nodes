// An account service: it knows which devices belong to a player, and confirms them to worlds (files 04 and 10).
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DAY, fingerprint, strictJson, isAddress, isKey, isNumber, isObject, isSecret, keyFingerprint, lines, random, signJwt, verify } from '../shared/text.mjs';
import { Limit, Problem, serve } from '../shared/serve.mjs';
import { isVouched, speak } from '../shared/seal.mjs';
import { RESULT } from '../mail/provider.mjs';
import { Book, Later } from './book.mjs';
import { checkPasskey, readNewPasskey } from './passkeys.mjs';

const MINUTE = 60, HOUR = 3600, WAIT = 3 * DAY, PAUSES = 3;
const OPEN = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600' };
const no = (error, wait) => new Problem(error === 'slow' ? 429 : error === 'later' ? 503 : 400, wait ? { error, wait } : { error });
const tell = (text) => new Problem(400, { error: 'site', text });
const isLabel = (v) => typeof v === 'string' && [...v].length >= 1 && [...v].length <= 64 && v.isWellFormed();
const clean = (s) => s.replace(/[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, '');
const mailbox = (v) => (typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(v.trim()) ? v.trim().toLowerCase() : null);
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const pairing = () => [0, 0].map(() => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-');
const FILES = { '/site.js': ['site.js', 'text/javascript'], '/parts.js': ['../../app/web/parts.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };

/**
 * `address`: where everybody finds this service. `operator`: the key in the permission. `watch`: follows the sources.
 * `providers`: { name: { address, key } } who can check mailboxes. None at all means that this service has no email. `ask(url, value)` sends JSON to another node.
 * `rp`: the name of the website that passkeys belong to.
 */
export async function createAccounts({ port, address, operator, watch, store, now, holder, providers, ask, rp = new URL(address).hostname, local = false, limits = {}, about = null, letters = null }) {
  const { service } = watch.pin, numbers = new Map(), questions = new Map(), views = new Map();
  const mine = () => { const s = watch.status(now()); return s.ok && s.current.record.operator === operator.key && s.current.record.address === address ? s.current : null; };
  const book = new Book({
    store, now, service, operator, holder,
    keep: (m) => ask(holder.address + '/v1/keep', m),
    permission: () => (mine() ?? watch.judge(now()).chain.at(-1))?.record ?? null,
    history: () => ({ sources: watch.pin.sources, records: [...watch.entries.values()].map(({ type, record, seen, listed }) => ({ type, record, seen, listed })), settled: watch.settled }),
  });
  const slow = { number: new Limit(limits.number ?? 600, MINUTE), create: new Limit(limits.create ?? 20, HOUR), open: new Limit(limits.open ?? 30, HOUR), recover: new Limit(limits.recover ?? 10, DAY), guess: new Limit(limits.guess ?? 60, HOUR), letter: new Limit(5, HOUR) };
  const take = (kind, name) => { const wait = slow[kind].take(name, now()); if (wait) throw no('slow', wait); };
  const later = async (work) => { try { return await work(); } catch (e) { if (e instanceof Later) throw no('later'); throw e; } };

  // --- small questions about accounts ---

  const S = () => book.state, accounts = () => S().accounts;
  const accountOf = (key) => accounts()[book.devices.get(key)] ?? null;
  const deviceOf = (a, key) => a?.devices.find((d) => d.key === key) ?? null;
  const active = (key) => { const a = accountOf(key), d = deviceOf(a, key); return d?.state === 'active' ? { a, d } : null; };
  const passkeys = (a) => a.passkeys.filter((p) => p.state === 'active' && p.rp === rp);
  const isProtected = (a) => a.passkeys.some((p) => p.state === 'active') || !!a.recovery.email || !!a.recovery.printed;
  const news = (a, kind, more = {}) => { a.news = [...a.news, { id: random(9), kind, time: now(), ...more }].slice(-30); };
  /** Every change of keys or recovery settings ends recoveries that were begun before it (IDN-40). */
  const changed = (a, kind, by, more = {}) => { a.version++; a.basis++; a.events = [...a.events, { id: random(9), kind, time: now(), by, ...more }].slice(-200); };
  const endRecoveries = (s, a, except) => {
    for (const j of Object.values(s.jobs)) if (j.account === a.id && j.id !== except && j.recovery && ['waiting', 'pending'].includes(j.state)) Object.assign(j, { state: 'refused', ended: now() });
    if (a.recovery.pending?.job === except && except) return;
    a.recovery.pending = null;
    a.news = a.news.filter((n) => n.kind !== 'recovery');
  };
  const revoke = (s, test) => {
    for (const c of s.confirmations.filter(test)) s.removed.push({ n: ++s.count, jti: c.jti, until: c.exp });
    s.confirmations = s.confirmations.filter((c) => !test(c));
  };
  const block = (s, a, key, state) => { const d = deviceOf(a, key); d.state = state; d.ended = now(); revoke(s, (c) => c.device === key); };

  // --- mail ---

  const speaker = (purpose, provider, path, value) => speak(purpose, service, operator, now(), value).then((m) => ask(providers[provider].address + path, m));
  const sendCode = (j, stage, to, provider, why) => speaker('mail-send', provider, '/v1/send', { job: j.id, stage, to, device: j.key, revision: j.revision, why, site: address });
  async function rightCode(j, stage, to, provider, code) {
    if (typeof code !== 'string' || code.length > 20) return false;
    const r = await speaker('mail-check', provider, '/v1/check', { job: j.id, stage, device: j.key, revision: j.revision, code });
    return (await isVouched('mail-result', providers[provider].key, RESULT, r)) && r.ok === true && r.job === j.id && r.stage === stage && r.device === j.key && r.revision === j.revision && r.to === (await fingerprint(to));
  }
  const notice = (a, subject, text) => { const e = a.recovery.email; if (e) speaker('mail-notice', e.provider, '/v1/notice', { to: e.address, subject, text }).catch(() => {}); };

  // --- what an app asks (file 10, "Asking the service") ---

  async function signed(path, m) {
    if (!isObject(m) || typeof m.body !== 'string' || Buffer.byteLength(m.body) > 4096 || typeof m.key !== 'string' || typeof m.number !== 'string') throw no('signature');
    const until = numbers.get(m.number);
    numbers.delete(m.number); // it works once, also when the rest is wrong
    if (!until || now() >= until) throw no('number');
    if (!(await verify(m.key, m.signature, lines('onewanko.account.v1', address, path, m.number, m.key, await fingerprint(m.body))))) throw no('signature');
    let body;
    try { body = strictJson(m.body); } catch { throw no('signature'); }
    if (!isObject(body)) throw no('signature');
    return { key: m.key, body };
  }
  const ready = () => mine() ?? (() => { throw no('later'); })();
  const device = (key) => active(key) ?? (() => { throw no('device'); })();
  const emptyAccount = (id, d) => ({ id, version: 1, basis: 1, devices: [d], passkeys: [], recovery: { email: null, check: false, printed: null, used: [], pending: null }, worlds: {}, events: [], news: [] });

  const app = {
    create: ({ key, body }, source) => later(() => book.together(key, async () => {
      if (!isLabel(body.device)) throw no('signature');
      const a = accountOf(key);
      if (a) { device(key); return { result: { account: a.id } }; }
      ready();
      take('create', source);
      const id = random(), d = { key, label: clean(body.device), added: now(), approves: now(), state: 'active', by: 'first' };
      return { result: { account: id }, change: (s) => { s.accounts[id] = emptyAccount(id, d); s.accounts[id].events.push({ id: random(9), kind: 'made', time: now(), by: 'first' }); } };
    })),

    async confirm({ key, body }) {
      const right = ready(), { a } = device(key), n = now();
      if (!isAddress(body.world, local) || !(await isKey(body.key)) || body.key === key) throw no('signature');
      if (!Object.hasOwn(a.worlds, body.world)) {
        // The ID is given out only once the backup has it (ACC-10).
        await later(() => book.together(a.id, async () => (accounts()[a.id].worlds[body.world] ? {} : { change: (s) => { s.accounts[a.id].worlds[body.world] = random(); s.accounts[a.id].version++; } })));
        device(key);
      }
      const sub = accounts()[a.id].worlds[body.world], exp = Math.min(n + HOUR, right.record.end), jti = random();
      const confirmation = await signJwt(operator.secret, { typ: 'onewanko-confirm+jwt', alg: 'ES256' }, { iss: service, permission: right.number, sub, aud: body.world, key: await keyFingerprint(body.key), iat: n, exp, jti });
      book.note((s) => { s.confirmations = [...s.confirmations.filter((c) => c.exp > n), { jti, account: a.id, device: key, exp }]; });
      device(key); // removed in the meantime?
      return { confirmation, permission: right.record, player: sub, until: exp };
    },

    async open({ key, body }) {
      ready();
      if (!['add', 'recover', 'manage'].includes(body.for) || (body.for !== 'manage' && !isLabel(body.device))) throw no('signature');
      const known = accountOf(key);
      if (body.for === 'manage') device(key); else if (known) throw no('device');
      take('open', key);
      const j = { id: random(), page: random(), for: body.for, key, label: body.for === 'manage' ? deviceOf(known, key).label : clean(body.device), code: pairing(), made: now(), until: now() + 10 * MINUTE, state: 'waiting', account: known?.id ?? null, revision: known?.basis ?? 0 };
      book.note((s) => { s.jobs[j.id] = structuredClone(j); });
      return { page: `${address}/job/${j.page}`, request: j.id, code: j.code, until: j.until };
    },

    async result({ key, body }) {
      tidy();
      const j = S().jobs[body.request];
      if (!j || j.key !== key || (j.ended && now() >= j.ended + DAY)) throw no('request');
      if (['waiting', 'pending'].includes(j.state)) return { state: j.state, until: j.until };
      return { state: j.state, ...(j.state === 'done' && j.for !== 'manage' ? { account: j.account } : {}) };
    },

    async news({ key }) { const { a } = device(key); return { protected: isProtected(a), news: a.news }; },

    pause: ({ key, body }) => later(() => book.turn(async () => {
      const { a, d } = device(key), j = Object.values(S().jobs).find((x) => x.recovery === body.recovery && x.account === a.id);
      if (!j || j.state !== 'pending' || d.added >= j.made || j.key === key || j.pauses >= PAUSES) throw no('request');
      await book.commit((s) => {
        const job = s.jobs[j.id], b = s.accounts[a.id];
        job.pauses++; job.until += WAIT; job.reminded = false; job.codes = 0;
        b.recovery.pending = { ...b.recovery.pending, pauses: job.pauses, until: job.until };
        b.version++;
        b.news = b.news.map((n) => (n.recovery === job.recovery ? { ...n, until: job.until } : n));
        b.events.push({ id: random(9), kind: 'recovery-paused', time: now(), by: 'a device' });
      });
      notice(accounts()[a.id], 'The recovery of your account was paused', `A device of your account added 3 days. It can go on from ${when(S().jobs[j.id].until)}.`);
      return { until: S().jobs[j.id].until };
    })),
  };
  const when = (t) => new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

  // --- the website (ACC-16 to ACC-19, ACC-35) ---

  const jobOf = (page) => { tidy(); const j = isSecret(page) && Object.values(S().jobs).find((x) => x.page === page); if (!j) throw tell('This page has run out. Start again in the game.'); return j; };
  const alive = (j) => { if (!['waiting', 'pending'].includes(j.state) || S().pending?.job === j.id) throw tell('This job is over, or it is still being saved.'); return j; };
  const accountFor = (j) => accounts()[j.account];
  const set = (j, values) => book.note((s) => { if (s.jobs[j.id]) Object.assign(s.jobs[j.id], values); });

  /** A question for a passkey: it counts once, for one job, one action and one version of the account. */
  function question(j, a, action, params, text) {
    const id = random(), q = { challenge: random(), create: random(), job: j.id, account: a?.id ?? null, basis: a?.basis ?? 0, action, params, text, until: now() + 5 * MINUTE };
    for (const [k, v] of questions) if (v.until <= now()) questions.delete(k);
    questions.set(id, q);
    return { id, text, rp, challenge: q.challenge, create: q.create, user: random(16), allow: a ? passkeys(a).map((p) => p.id) : [] };
  }
  function asked(j, id, action) {
    const q = questions.get(id);
    if (q?.job === j.id) questions.delete(id);
    if (!q || q.job !== j.id || q.until <= now() || (action && q.action !== action)) throw tell('That took too long. Try again.');
    return q;
  }
  /** Who said yes? Gives the account and the passkey, with its new counter. */
  async function approved(q, r) {
    const a = q.account ? accounts()[q.account] : Object.values(accounts()).find((x) => passkeys(x).some((p) => p.id === r?.id));
    const p = a && isObject(r) && passkeys(a).find((x) => x.id === r.id), counter = p ? await checkPasskey(r, p, { challenge: q.challenge, origin: address, rp }) : null;
    if (counter === null) throw tell('That passkey doesn’t belong to this account.');
    const use = (s) => { s.accounts[a.id].passkeys.find((x) => x.id === p.id).counter = counter; };
    return { a, use, passkey: p, still: () => { if (!passkeys(accounts()[a.id]).some((x) => x.id === p.id)) throw tell('That passkey was removed.'); } };
  }
  async function newPasskey(q, r) {
    const p = isObject(r) ? await readNewPasskey(r, { challenge: q.create, origin: address, rp }) : null;
    if (!p) throw tell('The new passkey could not be read. Try again.');
    if (Object.values(accounts()).some((a) => a.passkeys.some((x) => x.id === p.id))) throw tell('This passkey is already in use.');
    return { ...p, state: 'active', enrolled: now() };
  }
  const isPrinted = (v) => isObject(v) && isSecret(v.handle) && isSecret(v.verifier);

  /** Makes the change and ends the job with it. When the backup can't be reached the job waits (ACC-19). */
  async function finish(j, a, change, { end = true } = {}) {
    try {
      await book.commit((s) => { change(s, s.accounts[a.id]); if (end) Object.assign(s.jobs[j.id], { state: 'done', ended: now(), account: a.id }); }, end ? j.id : null);
      return { state: 'done' };
    } catch (e) {
      if (e instanceof Later && e.queued) return { state: 'saving' };
      if (e instanceof Later) throw tell('This can’t be saved right now. Try again in a moment.');
      throw e;
    }
  }

  /** What can be changed with a passkey, and the words that the player says yes to. */
  const ACTIONS = {
    'passkey-add': { text: () => 'Add one more passkey to your account' },
    'passkey-remove': { text: () => 'Remove this passkey from your account' },
    email: { text: (p) => `Use ${p.address} to get your account back` },
    'email-remove': { text: () => 'Stop using an email address to get your account back' },
    check: { text: (p) => (p.on ? 'Always ask for a passkey next to the email code' : 'Let two email codes, 3 days apart, be enough to take your account') },
    printed: { text: () => 'Use this new printed key. An older one stops working' },
    remove: { text: (p, a) => `Remove the device “${deviceOf(a, p.device)?.label}” for good` },
    stop: { text: () => 'Stop the recovery that is running' },
    provider: { text: (p, a) => `Let ${p.provider} check your email codes from now on, instead of ${a.recovery.email?.provider}` },
  };
  async function checkAction(j, a, action, p) {
    if (action === 'remove' && !['active', 'blocked'].includes(deviceOf(a, p.device)?.state)) throw tell('That device is not in your account.');
    if (action === 'passkey-remove' && (!passkeys(a).some((x) => x.id === p.passkey) || passkeys(a).length < 2)) throw tell('Add another passkey first.');
    if (action === 'printed' && !isPrinted(p)) throw tell('The printed key is missing.');
    if (action === 'stop' && !a.recovery.pending) throw tell('No recovery is running.');
    if (['email-remove', 'check', 'provider'].includes(action) && !a.recovery.email) throw tell('There is no email address yet.');
    if (action === 'check' && typeof p.on !== 'boolean') throw tell('That is not possible.');
    if (action === 'email' || action === 'provider') {
      const to = action === 'email' ? mailbox(p.address) : a.recovery.email.address, provider = action === 'email' ? a.recovery.email?.provider ?? Object.keys(providers)[0] : p.provider;
      if (!to || !providers[provider] || (action === 'provider' && provider === a.recovery.email.provider)) throw tell('That is not possible.');
      if (!(await rightCode(j, 'enrol', to, provider, p.code))) throw tell('That code isn’t right, or it has run out.');
      if (action === 'email' && Object.values(accounts()).some((x) => x.id !== a.id && x.recovery.email?.address === to)) throw tell('This address belongs to another account here.');
      return { address: to, provider };
    }
    return p;
  }
  const apply = {
    'passkey-add': (s, a, p, fresh) => { a.passkeys.push(fresh); changed(a, 'passkey-added', 'passkey'); news(a, 'passkey-changed'); },
    'passkey-remove': (s, a, p) => { Object.assign(a.passkeys.find((x) => x.id === p.passkey), { state: 'removed' }); changed(a, 'passkey-removed', 'passkey'); news(a, 'passkey-changed'); },
    email: (s, a, p) => { a.recovery.email = { ...p, since: now() }; a.recovery.check ||= !!a.passkeys.length; changed(a, 'email-changed', 'passkey'); news(a, 'email-changed'); },
    'email-remove': (s, a) => { a.recovery.email = null; changed(a, 'email-removed', 'passkey'); news(a, 'email-changed'); },
    check: (s, a, p) => { a.recovery.check = p.on; changed(a, p.on ? 'check-on' : 'check-off', 'passkey'); news(a, 'email-changed'); },
    printed: (s, a, p) => { replacePrinted(a, p); changed(a, 'printed-key', 'passkey'); },
    remove: (s, a, p) => { block(s, a, p.device, 'removed'); changed(a, 'device-removed', 'passkey'); news(a, 'device-removed'); },
    stop: (s, a) => { changed(a, 'recovery-stopped', 'passkey'); },
    provider: (s, a, p) => { a.recovery.email = { ...a.recovery.email, provider: p.provider }; changed(a, 'provider-changed', 'passkey'); news(a, 'email-changed'); },
  };
  const replacePrinted = (a, p) => {
    const old = a.recovery.printed;
    if (old) a.recovery.used.push(old.generation);
    a.recovery.printed = { handle: p.handle, verifier: p.verifier, generation: (old?.generation ?? Math.max(0, ...a.recovery.used)) + 1, since: now() };
  };

  /** What somebody may see of an account: nothing without a passkey, once there is one. */
  function view(j, token) {
    const a = accountFor(j);
    if (j.for !== 'manage' || !a || views.get(token)?.job !== j.id || views.get(token).until <= now()) return null;
    const pending = a.recovery.pending && S().jobs[a.recovery.pending.job];
    return {
      first: !passkeys(a).length && !a.recovery.email, mayChange: deviceOf(a, j.key).approves <= now(), approves: deviceOf(a, j.key).approves, me: j.key,
      devices: a.devices.filter((d) => d.state !== 'removed').map(({ key, label, added, approves, state }) => ({ key, label, added, approves, state })),
      passkeys: passkeys(a).map(({ id, enrolled }) => ({ id, enrolled })), email: a.recovery.email, check: a.recovery.check, printed: !!a.recovery.printed,
      providers: Object.keys(providers), recovery: pending?.state === 'pending' ? { until: pending.until, label: pending.label, pauses: pending.pauses } : null,
    };
  }
  const show = (j) => { const t = random(); for (const [k, v] of views) if (v.until <= now()) views.delete(k); views.set(t, { job: j.id, until: j.until }); return t; };
  const mayChange = (j, a) => { const d = deviceOf(a, j.key); if (d?.state !== 'active' || d.approves > now()) throw tell('This device is new. It can change the account 3 days after it was added.'); };

  /** The end of a recovery: every condition once more, and then everything in one step (IDN-40, IDN-44, ACC-12 of file 10). */
  function recovered(j, a, { method, passkey = null, keepKey = null, printed = null }) {
    return finish(j, a, (s, b) => {
      const keep = j.setup === true;
      if (!keep) {
        for (const d of b.devices) if (d.state !== 'removed') block(s, b, d.key, 'removed');
        for (const p of b.passkeys) if (p.id !== keepKey) p.state = 'removed';
        b.devices.push({ key: j.key, label: j.label, added: now(), approves: now() + WAIT, state: 'active', by: method });
        news(b, 'device-added');
      }
      if (passkey) { b.passkeys.push(passkey); news(b, 'passkey-changed'); }
      if (printed) replacePrinted(b, printed);
      changed(b, keep ? 'first-passkey' : 'recovered', method);
      endRecoveries(s, b, j.id);
      b.recovery.pending = null;
      b.news = b.news.filter((n) => n.kind !== 'recovery');
    });
  }
  const passes = (j, a) => { if (!a || a.basis !== j.revision) throw tell('Your account changed in the meantime. Start again in the game.'); };

  const site = {
    async look({ page, view: token }) {
      const j = jobOf(page), saving = S().pending?.job === j.id;
      return { for: j.for, label: j.label, code: j.code, state: saving ? 'saving' : j.state, until: j.until, stage: j.stage ?? 0, setup: !!j.setup, mailed: !!j.method, now: now(), view: view(j, token), locked: j.for === 'manage' && accountFor(j) ? (passkeys(accountFor(j)).length > 0 ? 'passkey' : 'code') : null, about: { ...about, email: Object.keys(providers).length > 0 } };
    },

    // Opening the settings: with a passkey, or for an account without one with the code that only the device shows.
    async unlock({ page, id, answer, code }) {
      const j = alive(jobOf(page)), a = accountFor(j);
      if (j.for !== 'manage') throw tell('That is not possible.');
      if (!passkeys(a).length) {
        take('guess', j.id);
        if (typeof code !== 'string' || code.toUpperCase().replace(/[^A-Z0-9]/g, '') !== j.code.replace('-', '')) throw tell('That isn’t the code that the game shows.');
      } else {
        const { use } = await approved(asked(j, id, 'see'), answer);
        book.note(use);
      }
      return { view: show(j) };
    },

    /**
     * The page of a new device, by the code on its screen: for somebody without a camera who opened the settings. The code gives no
     * right. It only finds the page, and that page asks for the passkey as always (ACC-17, ACC-18).
     */
    async find({ page, view: token, code }) {
      const j = alive(jobOf(page)), a = accountFor(j);
      if (!view(j, token)) throw tell('Open the settings first.');
      mayChange(j, a);
      take('guess', 'find ' + a.id);
      const typed = typeof code === 'string' ? code.toUpperCase().replace(/[^A-Z0-9]/g, '') : '', found = Object.values(S().jobs).filter((x) => x.for === 'add' && x.state === 'waiting' && x.code.replace('-', '') === typed);
      if (found.length !== 1) throw tell('No new device shows that code right now. A code works for 10 minutes.');
      return { page: found[0].page };
    },

    async prepare({ page, view: token, action, params = {} }) {
      const j = alive(jobOf(page)), a = accountFor(j);
      if (action === 'see' && j.for === 'manage') return question(j, a, 'see', {}, 'See the settings of your account');
      if (action === 'add' && j.for === 'add') return question(j, null, 'add', {}, `Add “${j.label}” with the code ${j.code} to your account`);
      if (action === 'finish' && (j.for === 'recover' || j.setup)) return question(j, j.stage === 'check' ? a : null, 'finish', {}, j.stage === 'check' ? `Get your account back on “${j.label}”` : 'Make a passkey for next time');
      if (!view(j, token)) throw tell('Open the settings first.');
      mayChange(j, a);
      if (action === 'protect') { if (passkeys(a).length || a.recovery.email) throw tell('That is not possible.'); return question(j, a, 'protect', {}, 'Make a passkey for your account'); }
      if (!Object.hasOwn(ACTIONS, action) || !isObject(params) || !passkeys(a).length) throw tell('That is not possible.');
      const p = await checkAction(j, a, action, params);
      return question(j, a, action, p, ACTIONS[action].text(p, a));
    },

    /** Says yes to exactly one prepared change. */
    async act({ page, id, answer, made }) {
      const j = alive(jobOf(page)), q = asked(j, id);
      if (q.action === 'add') {
        const { a, use, still } = await approved(q, answer);
        return book.turn(async () => {
          alive(jobOf(page));
          still();
          if (accountOf(j.key)) throw tell('This device already belongs to an account.');
          const r = await finish(j, a, (s, b) => {
            use(s);
            b.devices.push({ key: j.key, label: j.label, added: now(), approves: now() + WAIT, state: 'active', by: 'passkey' });
            changed(b, 'device-added', 'passkey'); news(b, 'device-added'); endRecoveries(s, b);
          });
          return r;
        });
      }
      const a = accounts()[q.account];
      mayChange(j, a);
      if (q.action === 'protect') {
        const p = await newPasskey(q, made);
        return book.turn(async () => {
          if (accounts()[a.id].basis !== q.basis) throw tell('Your account changed in the meantime. Look again.');
          return finish(j, a, (s, b) => { b.passkeys.push(p); changed(b, 'first-passkey', 'first device'); news(b, 'passkey-changed'); endRecoveries(s, b); }, { end: false });
        });
      }
      if (!Object.hasOwn(apply, q.action)) throw tell('That is not possible.');
      const { use } = await approved(q, answer), fresh = q.action === 'passkey-add' ? await newPasskey(q, made) : null;
      // A lost device is blocked at once, also when the backup can't be reached (IDN-7).
      if (q.action === 'remove') book.note((s) => { if (deviceOf(s.accounts[a.id], q.params.device)?.state === 'active') block(s, s.accounts[a.id], q.params.device, 'blocked'); });
      return book.turn(async () => {
        if (accounts()[a.id].basis !== q.basis) throw tell('Your account changed in the meantime. Look again.');
        const r = await finish(j, a, (s, b) => { use(s); apply[q.action](s, b, q.params, fresh); endRecoveries(s, b); }, { end: false });
        if (q.action === 'stop' && r.state === 'done') notice(accounts()[a.id], 'The recovery of your account was stopped', 'Somebody with your passkey stopped it. Nothing changed.');
        return { ...r, blocked: q.action === 'remove' };
      });
    },

    /** A code to show that somebody can read a new address, or the one that moves to another provider. */
    async mail({ page, view: token, address: to, provider }) {
      const j = alive(jobOf(page)), a = accountFor(j);
      if (!view(j, token)) throw tell('Open the settings first.');
      mayChange(j, a);
      const box = provider ? a.recovery.email?.address : mailbox(to), by = provider ?? a.recovery.email?.provider ?? Object.keys(providers)[0];
      if (!box) throw tell('That is not an email address.');
      if (!providers[by]) throw tell('This service can’t send email right now.');
      take('recover', 'mail ' + a.id);
      await sendCode(j, 'enrol', box, by, 'Somebody wants to use this address to get an Onewanko account back.').catch(() => { throw tell('The code could not be sent. Try again later.'); });
      return {};
    },

    // --- getting an account back ---

    /** With an address. The answer is the same whether it is known or not. */
    async recover({ page, address: to }) {
      const j = alive(jobOf(page)), box = mailbox(to);
      if (j.method || !(j.for === 'recover' || j.for === 'manage')) throw tell('That is not possible.');
      const a = j.for === 'manage' ? accountFor(j) : Object.values(accounts()).find((x) => x.recovery.email && x.recovery.email.address === box);
      if (j.for === 'manage' && (passkeys(a).length || !a.recovery.email)) throw tell('That is not possible.');
      if (!box && j.for !== 'manage') throw tell('That is not an email address.');
      if (!Object.keys(providers).length) throw tell('This service can’t send email right now.'); // the same for every address
      take('recover', box ?? a.id);
      const email = a?.recovery.email ?? null;
      set(j, { method: 'email', setup: j.for === 'manage', stage: 1, account: a?.id ?? null, revision: a?.basis ?? 0, check: !!a?.recovery.check && j.for !== 'manage', contact: email?.address ?? null, provider: email?.provider ?? null, ready: true });
      if (email) sendCode(S().jobs[j.id], 'first', email.address, email.provider, j.for === 'manage' ? 'Somebody wants to add the first passkey to your Onewanko account.' : `Somebody wants to get your Onewanko account back on “${j.label}”.`).catch(() => {});
      return { sent: true };
    },

    /** The first or the second code. */
    async code({ page, code, id, made }) {
      const j = alive(jobOf(page)), a = accountFor(j);
      take('guess', j.id);
      if (!j.method) throw tell('Type your address first.');
      const second = j.state === 'pending', stage = second ? `second ${j.pauses}` : 'first';
      if (second && (now() < j.until || !j.codes)) throw tell('It isn’t time for the second code yet.');
      if (!second && j.stage !== 1) throw tell('That is not possible.');
      if (!a || !j.contact || !(await rightCode(j, stage, j.contact, j.provider, code))) throw tell('That code isn’t right, or it has run out.');
      passes(j, a);
      if (second) {
        const passkey = made ? await newPasskey(asked(j, id, 'finish'), made) : null;
        if (j.setup && !passkey) throw tell('The new passkey is missing.');
        return book.turn(async () => {
          const job = alive(jobOf(page)), b = accounts()[a.id]; // a pause or a stop that came first wins
          passes(job, b);
          if (job.state !== 'pending' || now() < job.until) throw tell('This recovery was paused or stopped.');
          const r = await recovered(job, b, { method: 'email', passkey });
          if (r.state === 'done') notice(accounts()[a.id], j.setup ? 'Your account has its first passkey' : 'Your account is back', j.setup ? 'Your devices keep working.' : 'All earlier devices were removed. If this wasn’t you, your mailbox is in somebody else’s hands.');
          return r;
        });
      }
      if (j.check) { set(j, { stage: 'check' }); return { next: 'passkey' }; } // never skipped (IDN-8)
      return book.turn(async () => {
        const recovery = random();
        passes(alive(jobOf(page)), accounts()[a.id]);
        const r = await later(() => book.commit((s) => {
          const b = s.accounts[a.id];
          endRecoveries(s, b);
          Object.assign(s.jobs[j.id], { state: 'pending', stage: 2, recovery, pauses: 0, until: now() + WAIT, began: now(), codes: 0 });
          b.recovery.pending = { job: j.id, recovery, until: now() + WAIT, pauses: 0, method: 'email' };
          b.version++;
          news(b, 'recovery', { until: now() + WAIT, recovery });
          b.events.push({ id: random(9), kind: 'recovery-begun', time: now(), by: 'email' });
        })).then(() => ({ next: 'wait', until: S().jobs[j.id].until }));
        notice(accounts()[a.id], 'Somebody is getting your account back', `It started on “${j.label}”. In 3 days a second code finishes it. If this wasn’t you, open the game on one of your devices and choose “This wasn’t me”.`);
        return r;
      });
    },

    /** After the wait: asks for the second code. */
    async again({ page }) {
      const j = alive(jobOf(page)), a = accountFor(j);
      if (j.state !== 'pending' || now() < j.until) throw tell('It isn’t time for the second code yet.');
      passes(j, a);
      await sendCode(j, `second ${j.pauses}`, j.contact, j.provider, 'This is the second code. With it your account is moved to the new device.').catch(() => { throw tell('The code could not be sent. Try again later.'); });
      set(j, { codes: (j.codes ?? 0) + 1 });
      return { sent: true };
    },

    /** The extra check that was set up before: a passkey next to the first code. No wait. */
    async extra({ page, id, answer }) {
      const j = alive(jobOf(page)), a = accountFor(j);
      if (j.stage !== 'check') throw tell('That is not possible.');
      const q = asked(j, id, 'finish'), { use, passkey } = await approved(q, answer);
      return book.turn(async () => {
        passes(alive(jobOf(page)), accounts()[a.id]);
        book.note(use);
        return recovered(j, accounts()[a.id], { method: 'email and passkey', keepKey: passkey.id });
      });
    },

    /** The printed key works once, and is replaced in the same step (IDN-25, ACC-36). */
    async printed({ page, handle, secret, next, saved, id, made }) {
      const j = alive(jobOf(page));
      take('guess', j.id);
      if (j.for !== 'recover' || j.method || !isSecret(handle) || !isSecret(secret)) throw tell('That isn’t a printed key.');
      if (!isPrinted(next) || saved !== true || next.handle === handle) throw tell('Save the new printed key first.');
      const verifier = await fingerprint(`onewanko.printed.v1\n${secret}`), passkey = made ? await newPasskey(asked(j, id, 'finish'), made) : null;
      return book.turn(async () => {
        alive(jobOf(page));
        const a = Object.values(accounts()).find((x) => x.recovery.printed?.handle === handle && x.recovery.printed.verifier === verifier);
        if (!a) throw tell('This printed key doesn’t work. Perhaps it was used already.');
        const r = await recovered(j, a, { method: 'printed key', printed: next, passkey });
        if (r.state === 'done') notice(accounts()[a.id], 'Your account is back', 'Somebody used your printed key. All earlier devices were removed.');
        return r;
      });
    },

    async refuse({ page }) {
      const j = alive(jobOf(page));
      if (j.state === 'pending') throw tell('Stop it from one of your devices.');
      set(j, { state: 'refused', ended: now() });
      return {};
    },
  };

  // --- time ---

  function tidy() {
    const t = now(), s = S(), old = [];
    for (const j of Object.values(s.jobs)) {
      const busy = s.pending?.job === j.id && !s.pending.dropped;
      if ((j.state === 'waiting' && !busy && t >= j.until) || (j.state === 'pending' && t >= j.until + DAY)) old.push(() => set(j, { state: 'refused', ended: t }));
      if (j.state === 'pending' && t >= j.until + DAY) old.push(() => book.note((x) => { const a = x.accounts[j.account]; a.recovery.pending = null; a.news = a.news.filter((n) => n.recovery !== j.recovery); }));
      if (j.ended && t >= j.ended + DAY) old.push(() => book.note((x) => { delete x.jobs[j.id]; }));
    }
    old.forEach((f) => f());
    for (const [n, until] of numbers) if (until <= t) numbers.delete(n); else break;
  }
  /** Once in a while: reminders, copies that still have to go out, and news about a new operator. */
  async function tick() {
    tidy();
    book.giveUp();
    if (S().pending) await book.turn(() => book.settle()).catch(() => {});
    const t = now();
    for (const j of Object.values(S().jobs)) {
      if (j.state !== 'pending' || j.reminded || t < j.until - DAY) continue;
      set(j, { reminded: true });
      const a = accountFor(j);
      book.note((s) => news(s.accounts[a.id], 'recovery', { until: j.until, recovery: j.recovery }));
      notice(a, 'One day left: somebody is getting your account back', `From ${when(j.until)} a second code can finish it on “${j.label}”. If this isn’t you, stop it now from one of your devices.`);
    }
    const { next } = watch.status(t);
    if (next && next.record.operator !== operator.key && S().moving !== next.fp) {
      book.note((s) => { s.moving = next.fp; for (const a of Object.values(s.accounts)) news(a, 'moving', { until: next.record.start }); });
    }
    if (S().removed.some((r) => r.until <= t)) book.note((s) => { s.removed = s.removed.filter((r) => r.until > t); });
  }

  // --- doors ---

  /** A private way to say that something is wrong with the security here (SEC-25). Only the operator reads it. */
  async function security(method, source, headers, body) {
    const page = (inside) => ({ type: 'text/html; charset=utf-8', headers: { ...csp, 'content-security-policy': csp['content-security-policy'].replace("form-action 'none'", "form-action 'self'") }, text: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Report a security problem</title><link rel="stylesheet" href="/style.css"><header>Onewanko account</header><main><h1>Report a security problem</h1>${inside}</main></html>` });
    if (method !== 'POST') return page('<p>Only the person who runs this service reads it, within 3 days. Don’t write codes, keys or passwords.</p><form method="post" action="/security"><label>What is wrong?<input name="text" maxlength="2000" required></label><button class="main">Send</button></form>');
    if (headers.origin !== address || !letters) throw new Problem(404, { error: 'request' });
    take('letter', source);
    letters.set([...(letters.get() ?? []), { time: now(), text: (new URLSearchParams(await body(16384, true)).get('text') ?? '').slice(0, 2000) }].slice(-500));
    return page('<p>Thank you. It was kept for the person who runs this service.</p>');
  }
  const here = new URL('./site/', import.meta.url);
  const csp = { 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", 'x-frame-options': 'DENY' };
  const node = await serve(port, async ({ method, path, query, headers, source, body }) => {
    if (method === 'GET' && Object.hasOwn(FILES, path)) return { text: readFileSync(new URL(FILES[path][0], here), 'utf8'), type: FILES[path][1], headers: csp };
    if (method === 'GET' && (path === '/' || /^\/job\/[A-Za-z0-9_-]{43}$/.test(path))) return { text: readFileSync(new URL('index.html', here), 'utf8'), type: 'text/html; charset=utf-8', headers: csp };
    if (path === '/security') return security(method, source, headers, body);
    if (path.startsWith('/site/')) {
      const name = path.slice(6);
      if (method !== 'POST' || headers.origin !== address || !Object.hasOwn(site, name)) throw new Problem(404, { error: 'site', text: 'Not here.' });
      const m = await body(32768);
      if (!isObject(m)) throw tell('That is not possible.');
      return { json: await site[name](m) };
    }
    if (method === 'OPTIONS') return { status: 204, text: '', headers: OPEN };
    if (method === 'GET' && path === '/v1/removed') {
      const after = Number(query.get('after'));
      if (!isNumber(after)) throw no('request');
      const list = S().removed.filter((r) => r.n > after && r.until > now()).slice(0, 1000);
      return { json: { next: list.length === 1000 ? list.at(-1).n : Math.max(after, S().count), removed: list.map((r) => r.jti) }, headers: OPEN };
    }
    if (method !== 'POST') throw new Problem(404, { error: 'request' });
    if (path === '/v1/number') {
      take('number', source);
      const number = random();
      numbers.set(number, now() + MINUTE);
      return { json: { number, seconds: MINUTE }, headers: OPEN };
    }
    const name = path.slice(4);
    if (!path.startsWith('/v1/') || !Object.hasOwn(app, name)) throw new Problem(404, { error: 'request' });
    return { json: await app[name](await signed(path, await body(32768)), source), headers: OPEN };
  }, { errors: OPEN });
  return { ...node, book, tick, site, app, address, service };
}
