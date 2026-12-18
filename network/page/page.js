const $ = (id) => document.getElementById(id);
/** Names come from owners of worlds. They are always text, never markup. */
function el(tag, props = {}, ...children) { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k in e) e[k] = v; else e.setAttribute(k, v); e.append(...children.filter((c) => c || c === 0)); return e; }
const players = (n) => (n === 1 ? '1 player' : `${n} players`);
const percent = (v) => (v >= 0.9995 ? '100%' : `${(Math.floor(v * 1000) / 10).toFixed(1)}%`);
const dayName = (d) => new Date(d * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
let drawn = '';

/** Ninety small bars. A day without numbers is grey, because then nobody looked. */
function days(part) {
  const known = part.days.filter((d) => d.up !== null), up = known.length ? known.reduce((s, d) => s + d.up, 0) / known.length : null;
  const box = el('div', { className: 'days', role: 'img', 'aria-label': up === null ? 'No numbers yet' : `It worked ${percent(up)} of the time in the last ${known.length === 1 ? 'day' : known.length + ' days'}` });
  for (const d of part.days) box.append(el('span', { className: d.up === null ? '' : d.up >= 0.995 ? 'ok' : 'part', title: `${dayName(d.day)}: ${d.up === null ? 'not known' : percent(d.up)}` }));
  return box;
}

function draw(s) {
  const { worlds = [], parts = [], fresh } = s, inside = worlds.reduce((n, w) => n + (w.players ?? 0), 0), open = worlds.filter((w) => w.open), wrong = parts.filter((p) => p.works === false);
  $('name').textContent = s.name;
  $('title').textContent = !fresh ? 'No fresh numbers right now' : wrong.length ? (wrong.length === 1 ? `${wrong[0].name} doesn’t work right now` : 'Some parts don’t work right now') : inside ? `${players(inside)} in ${open.length === 1 ? 'one world' : open.length + ' worlds'}` : 'Everything works';
  $('sum').replaceChildren(...(!fresh ? ['This page will catch up by itself.'] : [`${open.length} of ${worlds.length} worlds ${worlds.length === 1 ? 'is' : 'are'} open. `, s.app && el('a', { href: s.app, textContent: 'Go and play' })].filter(Boolean)));
  $('when').textContent = s.time ? `Last look: ${new Date(s.time * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : '';
  const now = JSON.stringify([worlds, parts]);
  if (now === drawn) return;
  drawn = now;
  $('worlds').replaceChildren(...(worlds.length ? worlds.map((w) => el('li', { className: w.open ? '' : 'closed' }, el('h3', { textContent: w.name }), el('p', { className: 'soft', textContent: w.about }),
    el('p', { className: 'now' }, ...(!w.open ? ['Closed right now'] : w.players === null ? ['Open'] : [el('strong', { textContent: w.players }), ` ${w.players === 1 ? 'player' : 'players'} now${w.most ? `, ${w.most} fit` : ''}`])))) : [el('li', {}, 'No worlds are on the list yet.')]));
  $('parts').replaceChildren(...parts.map((p) => el('li', {}, el('div', {}, el('h3', { textContent: p.name }), el('p', { className: 'soft', textContent: p.what })), el('p', { className: 'state ' + (p.works ? 'good' : p.works === false ? 'bad' : 'soft'), textContent: p.works ? '● Works' : p.works === false ? '▲ Doesn’t work' : '… Starting' }), days(p))));
}

async function refresh() {
  try { const r = await fetch('status.json'); if (!r.ok) throw 0; draw(await r.json()); }
  catch { $('title').textContent = 'This page can’t reach the network'; $('sum').textContent = 'It tries again by itself.'; }
}
await refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
