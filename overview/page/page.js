import { chart, clock, players } from './chart.js';
const $ = (id) => document.getElementById(id);
/** Names and letters come from outside. They are always text, never markup. */
function el(tag, props = {}, ...children) { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k in e) e[k] = v; else e.setAttribute(k, v); e.append(...children.filter((c) => c || c === 0)); return e; }
const p = (textContent, className = '') => el('p', { textContent, className });
const link = (textContent, href) => el('a', { textContent, href, target: '_blank', rel: 'noopener noreferrer' });
/** Where the owner can play it: worlds of this network in the app, other games on their own page. */
const play = (g) => (g.kind === 'library' ? link('Open the library', g.address) : g.windows ? p('Open it with its Windows program', 'soft') : g.mine ? link('Play in the app', state.parts.find((x) => x.id === 'app').link) : link('Open', g.address.replace('//127.0.0.1', '//localhost')));
const status = (good, text) => el('span', { className: 'state ' + (good ? 'good' : good === false ? 'bad' : 'soft'), textContent: (good ? '● ' : good === false ? '▲ ' : '… ') + text });
const ago = (s) => (s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} minutes` : s < 129600 ? `${Math.round(s / 3600)} hours` : `${Math.round(s / 86400)} days`);
const day = (t) => new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
let state = null, cards = new Map(), drawn = {};
const send = async (path, value) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) }); return { ok: r.ok, ...(await r.json()) }; };
/** Draws a part again only when it changed, so that nothing moves while somebody reads or presses. */
const fresh = (id, value) => { const now = JSON.stringify(value); if (drawn[id] === now) return false; drawn[id] = now; return true; };

function head() {
  const { games, parts, numbers: n } = state, worlds = games.filter((g) => g.kind !== 'library'), inside = worlds.reduce((s, g) => s + (g.players ?? 0), 0), wrong = [...parts.filter((x) => x.state === 'stopped').map((x) => x.name), ...games.filter((g) => g.open === false).map((g) => g.name)];
  $('title').textContent = wrong.length ? (wrong.length === 1 ? `${wrong[0]} is not running` : `${wrong.length} things are not running`) : inside ? `${players(inside)} in your games right now` : 'Everything runs. Nobody is playing right now';
  const open = worlds.filter((g) => g.open).length, all = [wrong.length > 1 && wrong.join(', '), wrong.length && `${players(inside)} right now`, `${open} of ${worlds.length} games open`, n.accounts !== undefined && (n.accounts === 1 ? '1 account' : `${n.accounts} accounts`), n.recoveries && `${n.recoveries} being recovered`, n.listed !== undefined && `${n.listed} on the world list`, n.waiting && `${n.waiting} waiting for the list`];
  $('sum').textContent = all.filter(Boolean).join('. ') + '.';
  document.title = wrong.length ? '▲ ' + $('title').textContent : inside ? `(${inside}) What is going on` : 'What is going on';
}

function games() {
  const hours = Number($('range').value), want = state.games.map((g) => g.address);
  for (const [a, c] of cards) if (!want.includes(a)) { c.remove(); cards.delete(a); }
  for (const g of state.games) {
    let c = cards.get(g.address);
    if (!c) { cards.set(g.address, (c = el('article', { className: 'game' }, el('div'), el('div', { className: 'plot' }), el('div', { className: 'line' })))); $('games').append(c); }
    const [top, plot, bottom] = c.children, counts = g.players !== null && g.players !== undefined;
    if (fresh('top' + g.address, [g.name, g.open, g.players, g.most, g.about, g.assets])) top.replaceChildren(...[
      el('div', { className: 'line' }, el('h3', { textContent: g.name }), status(g.open, g.open ? 'Open' : g.open === false ? 'Doesn’t answer' : 'Looking')),
      g.open && el('div', { className: 'now' }, el('strong', { textContent: g.kind === 'library' ? g.assets + (g.more ? '+' : '') : counts ? g.players : '?' }), el('span', { textContent: g.kind === 'library' ? 'shared assets' : counts ? `${g.players === 1 ? 'player' : 'players'} now${g.most ? ', ' + g.most + ' fit' : ''}` : 'It doesn’t say how many players' })),
      g.about && p(g.about, 'soft')].filter(Boolean));
    if (g.kind !== 'library' && g.points.some((x) => x[1] !== null)) { if (!plot.matches(':hover') && !plot.contains(document.activeElement)) chart(plot, { points: g.points, from: state.from, now: state.now, hours, name: g.name }, $('tip')); } else plot.replaceChildren();
    if (fresh('bottom' + g.address, [g.open, g.mine, g.windows])) bottom.replaceChildren(...[g.open ? play(g) : el('span'), !g.mine && el('button', { type: 'button', className: 'plain', textContent: 'Stop watching', onclick: async () => { await send('/forget', { address: g.address }); refresh(); } })].filter(Boolean));
  }
  const rows = state.games.filter((g) => g.kind !== 'library').map((g) => {
    const known = g.points.filter((x) => x[1] !== null);
    let open = 0;
    g.points.forEach(([t, v], i) => { if (v !== null) open += (g.points[i + 1]?.[0] ?? state.now) - t; });
    return [g.name, g.open ? g.players ?? 'Not said' : 'Closed', g.most ?? '', known.length ? Math.max(...known.map((x) => x[1])) : '', open ? ago(open) : ''];
  });
  if (fresh('rows', rows)) $('rows').replaceChildren(...rows.map(([first, ...more]) => el('tr', {}, el('th', { scope: 'row', textContent: first }), ...more.map((textContent) => el('td', { textContent })))));
}

function rest() {
  const { parts, happened, letters, numbers, now } = state;
  if (fresh('parts', [parts, numbers.until, Math.floor(now / 60)])) $('parts').replaceChildren(...parts.map((x) => el('li', {}, el('div', {}, x.link ? link(x.name, x.link) : x.name, p(x.id === 'holders' && numbers.until ? `${x.what}. It is good until ${day(numbers.until)}` : x.what, 'soft')),
    el('div', { className: 'state' }, status(x.state === 'running' ? true : x.state === 'stopped' ? false : null, x.state === 'running' ? 'Runs' : x.state === 'stopped' ? 'Stopped' : 'Starting'), p(x.again ? `stopped ${x.again === 1 ? 'once' : x.again + ' times'}` : '', 'soft')))));
  if (fresh('past', happened)) $('past').replaceChildren(...(happened.length ? happened.map((h) => el('li', {}, el('time', { textContent: day(h.time) }), el('span', { textContent: (h.kind === 'bad' ? '▲ ' : '') + h.text, className: h.kind === 'bad' ? 'bad' : '' }))) : [el('li', { className: 'soft', textContent: 'Nothing yet. New accounts, worlds that join, and parts that stop show up here.' })]));
  $('wrong').hidden = !state.wrong.length;
  if (fresh('wrong', state.wrong)) $('alerts').replaceChildren(...state.wrong.map((w) => el('li', {}, el('span', { textContent: '▲ ' + w.text, className: 'bad' }), p('Since ' + day(w.since), 'soft'))));
  $('letters').hidden = !letters.length;
  const KIND = { report: 'reports a world', appeal: 'objects to a decision', security: 'reports a security problem', letter: 'writes to you' };
  if (fresh('letters', letters)) $('mail').replaceChildren(...letters.map((l) => el('div', { className: 'letter' }, el('strong', { textContent: `Somebody ${KIND[l.kind] ?? 'writes to you'}` }), p(`${l.from}, ${day(l.time)}`, 'soft'), l.about && p(`About ${l.about}`), el('blockquote', { textContent: l.text }), el('button', { type: 'button', textContent: 'I read it', onclick: async () => { await send('/read', { id: l.id }); refresh(); } }))));
}

async function refresh() {
  try { const r = await fetch('/state?hours=' + $('range').value); if (!r.ok) throw 0; state = await r.json(); }
  catch { document.body.classList.add('old'); $('title').textContent = 'The network is not running'; $('sum').textContent = state ? `This is how it was at ${clock(state.now, 1)}.` : ''; document.title = '▲ Not running'; return; }
  document.body.classList.remove('old');
  head(); games(); rest();
}
$('range').onchange = refresh;
$('add').onsubmit = async (e) => {
  e.preventDefault();
  let address = $('address').value.trim();
  try { address = new URL(/:\/\//.test(address) ? address : 'http://' + address).origin; } catch { /* said below */ }
  const r = await send('/watch', { address }).catch(() => ({}));
  $('said').textContent = r.ok ? (r.open ? 'It is on the page now.' : 'It is on the page now, but it doesn’t answer.') : r.error === 'known' ? 'That one is already here.' : 'That is not the address of a game on this computer or a secure website.';
  if (r.ok) $('address').value = '';
  refresh();
};
addEventListener('resize', () => state && games());
await refresh();
setInterval(refresh, 5000);
