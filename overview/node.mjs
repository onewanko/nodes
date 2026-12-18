// What is going on: the owner's own page about the nodes and games on this computer. It counts, and never says who was where.
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { strictJson } from '../shared/strict.mjs';
import { isOrigin } from '../shared/description.mjs';
import { Problem, serve } from '../shared/serve.mjs';

const DAY = 86400, KEEP = 30 * DAY, TYPES = { 'index.html': 'text/html; charset=utf-8', 'page.js': 'text/javascript', 'chart.js': 'text/javascript', 'style.css': 'text/css' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** What the public page shows: a few things that people understand, each made of one or more nodes. */
const PUBLIC = [
  { name: 'The app', what: 'Choose a world and cross portals', needs: ['app'] },
  { name: 'World list', what: 'Find worlds', needs: ['list'] },
  { name: 'Accounts', what: 'Worlds remember you, also on a new device', needs: ['accounts', 'mail-1'] },
  { name: 'Safety net', what: 'The backup, and the keys that watch over the account service', needs: ['backup', 'holders', 'source-1', 'source-2', 'source-3'] },
];
const DAYS = 90;
const clean = (s, most) => [...String(s).replace(/[\p{Cc}؜‎‏‪-‮⁦-⁩]/gu, ' ')].slice(0, most).join('');
const count = (v) => (Number.isSafeInteger(v) && v >= 0 && v < 1e7 ? v : null);

/**
 * `parts`: `[{ id, name, what, link }]`, the nodes that the starter runs. `tell(id, news)` is called by the starter.
 * `store` keeps the addresses that the owner watches, the history and what happened. `read(url)` gives `{ status, text }`.
 */
export async function createOverview({ port, parts, store, read, now, local = true, space = null, copies: wantsCopies = false, alerts = null }) {
  const origin = 'http://localhost:' + port, s = { games: [], history: {}, happened: [], known: {}, read: [], up: {}, seen: null, letters: null, ...(store.get() ?? {}) };
  const states = new Map(parts.map((p) => [p.id, { state: 'starting', since: now(), again: 0 }])), numbers = {}, live = new Map();
  const fell = new Map(), refuses = new Set(), outside = new Map();
  let saved = 0, dirty = true, copies = null, clockOff = 0, began = now();
  const happen = (text, kind = 'info') => { s.happened = [...s.happened, { time: now(), text, kind }].slice(-300); dirty = true; };

  // The computer was off, or this page was. The charts show that as nothing known, and don't guess.
  if (s.seen) for (const line of Object.values(s.history)) if (line.length && line.at(-1)[1] !== null) line.push([Math.min(s.seen + 60, now()), null]);

  const name = (g) => live.get(g.address)?.name ?? g.name ?? new URL(g.address).host;
  function note(address, value) {
    const line = (s.history[address] ??= []);
    if (!line.length || line.at(-1)[1] !== value) { line.push([now(), value]); dirty = true; }
    const old = line.findLastIndex(([t]) => t <= now() - KEEP);
    if (old > 0) line.splice(0, old);
  }

  /** Looks at one game. A game that says nothing about players is only open or closed. */
  async function look(g) {
    const before = live.get(g.address), t = now();
    let found = { open: false };
    const get = async (path) => { const r = await read(g.address + path).catch(() => null); try { return r?.status === 200 ? strictJson(r.text) : null; } catch { return null; } };
    if (g.kind === 'library') {
      const index = await get('/library/v1/index/0.json');
      if (index) found = { open: true, name: g.name ?? 'Asset library', assets: Array.isArray(index.ids) ? index.ids.length : 0, more: index.next !== null };
    } else {
      const d = await get('/bridge.json');
      if (d && typeof d.name === 'string') found = { open: true, name: clean(d.name, 60), about: clean(d.description ?? '', 200), players: count(d.players?.now), most: count(d.players?.max), windows: Array.isArray(d.devices) && d.devices.length > 0 && d.devices.every((x) => x === 'windows') };
      else if (await read(g.address + '/').then((r) => r.status === 200, () => false)) found = { open: true, name: g.name ?? new URL(g.address).host, players: count((await get('/players/count'))?.now), most: null };
    }
    if (!s.games.includes(g)) return; // taken away in the meantime
    // One answer that went missing is no news. Two in a row are.
    const misses = found.open ? 0 : (before?.misses ?? 0) + 1;
    if (!found.open && before?.open && misses < 2) { live.set(g.address, { ...before, misses }); return; }
    if (before && before.open !== found.open) happen(`${found.open ? found.name : name(g)} ${found.open ? 'is open' : 'doesn’t answer any more'}`, found.open ? 'good' : 'bad');
    if (found.open && found.name !== g.name) { g.name = found.name; dirty = true; }
    live.set(g.address, { ...found, misses, since: before && before.open === found.open ? before.since : t });
    if (g.kind !== 'library') note(g.address, found.open ? found.players : null);
  }
  /** How long every public part worked, for each day. Time in which nobody looked was no working time either. */
  function measure(t) {
    for (let from = s.seen ?? t; from < t;) {
      const day = Math.floor(from / DAY), until = Math.min(t, (day + 1) * DAY), row = (s.up[day] ??= PUBLIC.map(() => [0, 0]));
      PUBLIC.forEach((p, i) => { row[i][1] += until - from; if (t - s.seen <= 60 && works(p)) row[i][0] += until - from; });
      from = until;
    }
    for (const day of Object.keys(s.up)) if (Number(day) <= t / DAY - DAYS) delete s.up[day];
  }
  const works = (p) => { const all = p.needs.map((id) => states.get(id)?.state).filter(Boolean); return all.includes('stopped') ? false : all.every((x) => x === 'running') ? true : null; };
  /** Everything the public page may know. Only worlds that asked for a place on the list, and only numbers. */
  function open() {
    const today = Math.floor(now() / DAY);
    return {
      time: now(),
      worlds: s.games.filter((g) => g.listed).map((g) => { const l = live.get(g.address) ?? {}; return { address: g.address, name: name(g), about: l.about ?? '', open: !!l.open, players: l.players ?? null, most: l.most ?? null }; }),
      parts: PUBLIC.map((p, i) => ({ name: p.name, what: p.what, works: works(p), days: Array.from({ length: DAYS }, (_, n) => { const day = today - DAYS + 1 + n, v = s.up[day]?.[i]; return { day, up: v?.[1] ? Math.round((v[0] / v[1]) * 10000) / 10000 : null }; }) })),
    };
  }
  /** Worlds join and leave the list by themselves. One that the owner watches anyway stays. */
  function listed(addresses) {
    const all = new Set(addresses.slice(0, 200));
    for (const address of all) if (!s.games.some((g) => g.address === address)) s.games.push({ address, auto: true });
    s.games = s.games.filter((g) => { g.listed = all.has(g.address); return g.listed || !g.auto; });
    dirty = true;
  }
  let looking = null;
  const round = () => (looking ??= Promise.all(s.games.map(look)).finally(() => { looking = null; measure(now()); s.seen = now(); watchOver(); if (dirty || now() - saved >= 60 || now() < saved) { store.set(s); saved = now(); dirty = false; } }));

  /** The starter says: this node runs, stopped, or has these numbers. */
  function tell(id, news) {
    if (id === 'copies') { copies = { ...copies, ...news.numbers }; return; }
    const p = parts.find((x) => x.id === id), was = states.get(id);
    if (!p) return;
    if (news.disk) { if (news.disk === 'refuses') refuses.add(id); else refuses.delete(id); }
    if (news.state && news.state !== was.state) {
      if (news.state === 'stopped') happen(`${p.name} stopped`, 'bad');
      else if (news.state === 'running' && was.state === 'stopped') happen(`${p.name} runs again`, 'good');
      if (news.state === 'stopped') fell.set(id, [...(fell.get(id) ?? []), now()].slice(-10));
      states.set(id, { state: news.state, since: now(), again: was.again + (news.state === 'stopped' ? 1 : 0) });
    }
    if (news.numbers) {
      numbers[id] = news.numbers;
      if (Array.isArray(news.numbers.worlds)) listed(news.numbers.worlds);
      for (const [key, one, many] of [['accounts', 'A new account was made', (n) => `${n} new accounts were made`], ['listed', 'A world joined the list', (n) => `${n} worlds joined the list`], ['recoveries', 'Somebody started to get an account back', (n) => `${n} people started to get an account back`]]) {
        const v = count(news.numbers[key]), before = s.known[id + key];
        if (v === null) continue;
        if (before !== undefined && v > before) happen(v - before === 1 ? one : many(v - before));
        if (v !== before) { s.known[id + key] = v; dirty = true; }
      }
    }
  }

  /** What somebody has to know at once. Each one is right or wrong now, and `after` says how long it may last. Never anything private. */
  function facts() {
    const t = now(), { until } = numbers.holders ?? {}, disk = space?.(), hours = (s) => Math.round(s / 3600);
    return [
      ...parts.flatMap((p) => [
        { id: 'down ' + p.id, bad: states.get(p.id).state !== 'running', after: 120, text: `“${p.name}” has been down for 2 minutes or more.`, fine: `“${p.name}” works again.` },
        { id: 'falls ' + p.id, bad: (fell.get(p.id) ?? []).filter((x) => t - x < 900).length >= 3, text: `“${p.name}” stops again and again. It is started again each time, with a longer wait.`, fine: `“${p.name}” has kept running for 15 minutes.` },
      ]),
      ...[...outside].flatMap(([address, d]) => [
        { id: 'door ' + address, bad: !d.ok, after: 120, text: `${address} can’t be reached from outside.`, fine: `${address} can be reached again.` },
        { id: 'certificate ' + address, bad: !!d.soon, text: `The certificate of ${address} runs out ${d.left > 0 ? `in ${Math.max(1, Math.floor(d.left / 86400))} days` : 'today or earlier'}, and no new one came.`, fine: `${address} has a new certificate.` },
      ]),
      ...(disk ? [{ id: 'disk', bad: disk.free < Math.min(disk.total / 10, 5e9), text: `The disk of the server is nearly full: ${(disk.free / 1e9).toFixed(1)} GB left.`, fine: 'The disk has room again.' }] : []),
      { id: 'writing', bad: refuses.size > 0, text: 'A part can’t write to the disk. Changes are refused until it can.', fine: 'Every part can write to the disk again.' },
      ...(wantsCopies ? [
        { id: 'copy', bad: !!copies?.failed, text: 'The daily copy could not be made.', fine: 'A new copy was made.' },
        { id: 'old copy', bad: t - Math.max(copies?.made ?? 0, began) > 26 * 3600, text: copies?.made ? `The newest copy is ${hours(t - copies.made)} hours old.` : 'There is no copy yet.', fine: 'A new copy was made.' },
      ] : []),
      ...(until ? [{ id: 'permission', bad: until - t < 5 * DAY, text: `The permission of the account service runs out in ${Math.max(0, Math.floor((until - t) / DAY))} days, and it wasn’t renewed.`, fine: 'The permission of the account service was renewed.' }] : []),
      { id: 'clock', bad: Math.abs(clockOff) > 60, text: `The clock of the server is wrong by ${Math.round(Math.abs(clockOff) / 60)} minutes. Nothing new is signed until it is right.`, fine: 'The clock of the server is right again.' },
    ];
  }
  /** What a look from the outside found: a door with its certificate, or how many seconds the clock is off. */
  const seen = { door: (address, d) => outside.set(address, d), clock: (off) => { clockOff = off; } };
  function watchOver() {
    if (!alerts) return;
    const newest = Math.max(0, ...letters().map((l) => l.time));
    if (newest > (s.told ?? 0)) { if (s.told !== undefined || newest > began) alerts.say('There is a new letter for you on your own page.'); s.told = newest; dirty = true; }
    s.told ??= 0;
    alerts.look(facts());
  }

  function letters() {
    const all = [];
    for (const [id, n] of Object.entries(numbers)) for (const l of n.letters ?? []) all.push({ from: parts.find((p) => p.id === id).name, kind: l.kind ?? 'security', about: clean(l.address ?? '', 200), text: String(l.text ?? '').slice(0, 2000), time: l.time });
    if (s.letters && existsSync(s.letters)) for (const line of readFileSync(s.letters, 'utf8').split('\n').slice(-200)) { try { const l = JSON.parse(line); all.push({ from: 'Asset library', kind: 'letter', about: '', text: String(l.text).slice(0, 4000), time: Math.floor(Date.parse(l.time) / 1000) }); } catch { /* an empty or broken line */ } }
    return all.map((l) => ({ ...l, id: `${l.from} ${l.time} ${l.text.length}` })).filter((l) => !s.read.includes(l.id)).sort((a, b) => b.time - a.time).slice(0, 100);
  }
  function state(hours) {
    const t = now(), from = t - hours * 3600;
    const games = s.games.map((g) => {
      const l = live.get(g.address) ?? { open: null }, line = s.history[g.address] ?? [], first = line.findLastIndex(([at]) => at <= from);
      return { address: g.address, kind: g.kind ?? 'game', name: name(g), mine: !!g.fixed, listed: !!g.listed, ...l, misses: undefined, points: [...(first >= 0 ? [[from, line[first][1]]] : []), ...line.slice(first + 1)] };
    });
    const { accounts, recoveries } = numbers.accounts ?? {}, { listed, waiting } = numbers.list ?? {}, { until } = numbers.holders ?? {};
    return { now: t, from, games, parts: parts.map((p) => ({ ...p, ...states.get(p.id) })), numbers: { accounts, recoveries, listed, waiting, until }, happened: s.happened.slice(-60).reverse(), letters: letters(), wrong: alerts?.wrong ?? [], copies };
  }

  const node = await serve(port, async ({ method, path, query, headers, body }) => {
    // Only this page itself may ask. Another name for this computer, or another website, gets nothing.
    if (headers.host !== 'localhost:' + port || (headers['sec-fetch-site'] && !['same-origin', 'none'].includes(headers['sec-fetch-site']) && path !== '/')) throw new Problem(404, { error: 'path' });
    if (method === 'GET') {
      if (path === '/state') { const h = Number(query.get('hours')); return { json: state([1, 24, 168, 720].includes(h) ? h : 24) }; }
      const file = path === '/' ? 'index.html' : path.slice(1);
      if (Object.hasOwn(TYPES, file)) return { type: TYPES[file], text: await readFile(new URL('./page/' + file, import.meta.url), 'utf8'), headers: { 'content-security-policy': CSP } };
    }
    if (method !== 'POST' || headers.origin !== origin) throw new Problem(404, { error: 'path' });
    const m = await body(4096);
    if (path === '/watch') {
      if (!isOrigin(m.address, local)) throw new Problem(400, { error: 'address' });
      if (s.games.length >= 60 || s.games.some((g) => g.address === m.address)) throw new Problem(409, { error: 'known' });
      const g = { address: m.address };
      s.games.push(g); dirty = true;
      await look(g);
      return { json: { open: live.get(g.address).open } };
    }
    if (path === '/forget') { const g = s.games.find((x) => x.address === m.address); if (!g) throw new Problem(404, { error: 'address' }); s.games = s.games.filter((x) => x !== g); delete s.history[g.address]; live.delete(g.address); store.set(s); return { json: {} }; }
    if (path === '/read' && typeof m.id === 'string') { s.read = [...s.read, m.id.slice(0, 200)].slice(-2000); store.set(s); return { json: {} }; }
    throw new Problem(404, { error: 'path' });
  });
  /** Worlds that this network itself opens are always there. */
  function always(list) { for (const { address, name: n } of list) { const g = s.games.find((x) => x.address === address); if (g) g.fixed = true; else s.games.unshift({ address, name: n, fixed: true }); } dirty = true; }
  return { ...node, origin, tell, round, state, open, always, facts, seen };
}
