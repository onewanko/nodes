// How many players over time, as a line with steps. Where nothing is known, there is no line.
const NS = 'http://www.w3.org/2000/svg', H = 96, TOP = 14, BASE = 76;
const make = (tag, props, text) => { const e = document.createElementNS(NS, tag); for (const k in props) e.setAttribute(k, props[k]); if (text !== undefined) e.textContent = text; return e; };
export const players = (n) => (n === 1 ? '1 player' : `${n} players`);
export function clock(t, hours) { return new Date(t * 1000).toLocaleString('en-GB', hours > 24 ? { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' }); }

/** `points`: `[[second, players or null]]`, each one lasts until the next. */
export function chart(box, { points, from, now, hours, name }, tip) {
  const W = Math.max(200, box.clientWidth), most = Math.max(...points.map((p) => p[1] ?? 0)), top = most <= 4 ? 4 : most <= 10 ? 10 : Math.ceil(most / 10) * 10, right = W - 26;
  const x = (t) => ((Math.max(from, t) - from) / (now - from)) * right, y = (v) => BASE - (v / top) * (BASE - TOP);
  const svg = make('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': `${name}: at most ${players(most)} at once. Use the arrow keys to read the times.` });
  svg.append(make('line', { class: 'grid', x1: 0, x2: right, y1: TOP, y2: TOP }), make('line', { class: 'base', x1: 0, x2: right, y1: BASE, y2: BASE }), make('text', { x: W, y: TOP + 4, 'text-anchor': 'end' }, top), make('text', { x: W, y: BASE + 4, 'text-anchor': 'end' }, 0), make('text', { x: 0, y: H - 3 }, clock(from, hours)), make('text', { x: right, y: H - 3, 'text-anchor': 'end' }, 'now'));
  let line = '', area = '';
  points.forEach(([t, v], i) => {
    if (v === null) return;
    const a = x(t).toFixed(1), b = x(points[i + 1]?.[0] ?? now).toFixed(1), h = y(v).toFixed(1), joined = i && points[i - 1][1] !== null;
    line += joined ? `V${h}H${b}` : `M${a} ${h}H${b}`;
    if (v) area += `M${a} ${BASE}V${h}H${b}V${BASE}Z`;
  });
  const cross = make('line', { class: 'cross', y1: TOP, y2: BASE, visibility: 'hidden' }), dot = make('circle', { class: 'dot', r: 5, visibility: 'hidden' });
  svg.append(make('path', { class: 'area', d: area }), make('path', { class: 'path', d: line }), cross, dot);
  let at = now;
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
  function show(t) {
    at = Math.min(now, Math.max(from, t));
    const v = points.findLast((p) => p[0] <= at)?.[1] ?? null, px = x(at), r = svg.getBoundingClientRect();
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('visibility', v === null ? 'hidden' : 'visible');
    if (v !== null) { dot.setAttribute('cx', px); dot.setAttribute('cy', y(v)); }
    const strong = document.createElement('strong');
    strong.textContent = v === null ? 'Not known' : players(v);
    tip.replaceChildren(strong, clock(at, hours));
    tip.hidden = false;
    tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, Math.max(8, r.left + (px / W) * r.width - tip.offsetWidth / 2)) + 'px';
    tip.style.top = Math.max(8, r.top - tip.offsetHeight + 4) + 'px';
  }
  svg.onpointermove = (e) => { const r = svg.getBoundingClientRect(); show(from + (((e.clientX - r.left) / r.width) * W / right) * (now - from)); };
  svg.onpointerleave = svg.onblur = hide;
  svg.onfocus = () => { if (svg.matches(':focus-visible')) show(at); };
  svg.onkeydown = (e) => { const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (step) { e.preventDefault(); show(at + step * (now - from) / 48); } else if (e.key === 'Escape') hide(); };
  box.replaceChildren(svg);
}
