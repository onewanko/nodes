// Lantern Meadow: walk through the dusk and light the stones. Everybody in the meadow sees each other's lantern.
// With an account the meadow remembers your stones. The server keeps them, see /save in world/node.mjs.
import { bridges, keep, openBridge, playAddress, visit } from '/visit.js';

const $ = (id) => document.getElementById(id), canvas = $('view'), g = canvas.getContext('2d');
const SIZE = 1500, STONES = 24, GATE = { x: 0, y: -620 };
const random = ((s) => () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 2 ** 32)(7);
const spread = (n, least) => { const all = []; while (all.length < n) { const a = random() * 6.283, r = Math.sqrt(random()) * SIZE * 0.9, p = { x: Math.cos(a) * r, y: Math.sin(a) * r, s: 0.7 + random() * 0.7, t: random() * 6 }; if (Math.hypot(p.x - GATE.x, p.y - GATE.y) > 160 && all.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > least)) all.push(p); } return all; };
const stones = spread(STONES, 230), grass = spread(900, 8), flies = spread(60, 20);
// One gate for each bridge, around the middle. They step aside for the stones, because players have saved which ones they lit.
const gates = bridges.map((b, i) => {
  const at = (a) => ({ ...b, x: GATE.x + Math.sin(a) * 620, y: -Math.cos(a) * 620 }), first = (i / bridges.length) * 6.283;
  for (let step = 0; step < 40; step++) { const p = at(first + (step % 2 ? 1 : -1) * Math.ceil(step / 2) * 0.05); if (stones.every((s) => Math.hypot(s.x - p.x, s.y - p.y) > 130)) return p; }
  return at(first);
});
let gateHere = null;
const me = { x: 0, y: 80, name: '' }, lit = new Set(), others = new Map(), keys = new Set();
let goal = null, account = false, running = false, last = 0, socket = null;

const KEYS = { ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0], ArrowUp: [0, -1], w: [0, -1], ArrowDown: [0, 1], s: [0, 1] };
const nameOf = (e) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
addEventListener('keydown', (e) => { if (KEYS[nameOf(e)]) { keys.add(nameOf(e)); goal = null; e.preventDefault(); } });
addEventListener('keyup', (e) => keys.delete(nameOf(e)));
addEventListener('blur', () => keys.clear());
const point = (e) => { goal = { x: me.x + (e.clientX - innerWidth / 2) / zoom(), y: me.y + (e.clientY - innerHeight / 2) / zoom() }; };
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); point(e); });
canvas.addEventListener('pointermove', (e) => { if (e.buttons) point(e); });
$('cross').onclick = () => { if (gateHere) openBridge(gateHere.to); };

const zoom = () => Math.min(1.25, Math.max(0.6, Math.min(innerWidth, innerHeight) / 700));
const tell = () => { $('lit').textContent = lit.size === STONES ? 'Every stone is lit' : `${lit.size} of ${STONES} stones lit`; };

function walk(dt) {
  let x = 0, y = 0;
  for (const k of keys) { x += KEYS[k][0]; y += KEYS[k][1]; }
  if (goal) { x = goal.x - me.x; y = goal.y - me.y; if (Math.hypot(x, y) < 6) { goal = null; x = y = 0; } }
  const n = Math.hypot(x, y);
  if (n) { me.x += (x / n) * 230 * dt; me.y += (y / n) * 230 * dt; $('hint').style.opacity = 0; }
  const r = Math.hypot(me.x, me.y);
  if (r > SIZE) { me.x *= SIZE / r; me.y *= SIZE / r; }
  stones.forEach((s, i) => { if (!lit.has(i) && Math.hypot(s.x - me.x, s.y - me.y) < 60) { lit.add(i); s.at = last; tell(); keep(); } });
  const near = gates.find((p) => Math.hypot(p.x - me.x, p.y - me.y) < 130) ?? null;
  if (near !== gateHere) { gateHere = near; $('cross').hidden = !near; if (near) $('cross').textContent = 'Cross to ' + near.name; }
}

function glow(x, y, r, color, strength) {
  const c = g.createRadialGradient(x, y, 0, x, y, r);
  c.addColorStop(0, color + strength); c.addColorStop(1, color + '00');
  g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
}
function lantern(p, t, mine) {
  const bob = Math.sin(t * 5 + p.x * 0.05) * 1.5;
  g.fillStyle = '#0c1126'; g.beginPath(); g.ellipse(p.x, p.y + 16, 13, 5, 0, 0, 7); g.fill();
  g.fillStyle = mine ? '#f0d8b4' : '#b9cbe8'; g.beginPath(); g.moveTo(p.x, p.y - 22); g.lineTo(p.x + 12, p.y + 15); g.lineTo(p.x - 12, p.y + 15); g.fill();
  g.beginPath(); g.arc(p.x, p.y - 22, 8, 0, 7); g.fill();
  g.fillStyle = '#ffe6a8'; g.beginPath(); g.arc(p.x + 17, p.y - 2 + bob, 4.5, 0, 7); g.fill();
  if (p.name) { g.font = '600 14px "Segoe UI", system-ui'; g.textAlign = 'center'; g.fillStyle = '#f4ecd8'; g.fillText(p.name, p.x, p.y - 38); }
}

function draw(now) {
  if (!running) return;
  const t = now / 1000, dt = Math.min(0.05, t - last || 0), k = Math.min(devicePixelRatio, 2);
  last = t;
  if (canvas.width !== Math.round(innerWidth * k) || canvas.height !== Math.round(innerHeight * k)) { canvas.width = Math.round(innerWidth * k); canvas.height = Math.round(innerHeight * k); }
  walk(dt);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#141a33'; g.fillRect(0, 0, canvas.width, canvas.height);
  const z = zoom() * k;
  g.setTransform(z, 0, 0, z, canvas.width / 2 - me.x * z, canvas.height / 2 - me.y * z);
  const meadow = g.createRadialGradient(0, 0, 200, 0, 0, SIZE + 120);
  meadow.addColorStop(0, '#27406a'); meadow.addColorStop(0.75, '#203056'); meadow.addColorStop(1, '#141a33');
  g.fillStyle = meadow; g.beginPath(); g.arc(0, 0, SIZE + 120, 0, 7); g.fill();

  g.globalCompositeOperation = 'lighter';
  stones.forEach((s, i) => { if (lit.has(i)) glow(s.x, s.y, 150 + Math.sin(t * 2 + s.t) * 6, '#ffb45c', '66'); });
  for (const p of others.values()) glow(p.x + 17, p.y, 130, '#86b4ff', '48');
  glow(me.x + 17, me.y, 230 + Math.sin(t * 7) * 4, '#ffcb7a', '78');
  g.globalCompositeOperation = 'source-over';

  const w = innerWidth / 2 / zoom() + 40, h = innerHeight / 2 / zoom() + 60, near = (p) => Math.abs(p.x - me.x) < w && Math.abs(p.y - me.y) < h;
  g.strokeStyle = '#4c7a8c'; g.lineWidth = 1.6; g.beginPath();
  for (const b of grass) if (near(b)) for (const a of [-5, 0, 5]) { g.moveTo(b.x + a, b.y); g.lineTo(b.x + a * 1.6 + Math.sin(t * 1.3 + b.t + b.x * 0.01) * 4, b.y - 13 * b.s); }
  g.stroke();

  const things = [...stones.map((s, i) => ({ y: s.y, draw: () => stone(s, lit.has(i)) })), ...[...others.values()].map((p) => ({ y: p.y, draw: () => lantern(p, t) })), { y: me.y, draw: () => lantern(me, t, true) }];
  for (const p of gates) if (near(p)) things.push({ y: p.y, draw: () => gate(p, t) });
  for (const x of things.sort((a, b) => a.y - b.y)) x.draw();
  g.fillStyle = '#e8ff9c';
  for (const f of flies) { const x = f.x + Math.sin(t * 0.6 + f.t) * 40, y = f.y + Math.cos(t * 0.8 + f.t * 2) * 30; if (near({ x, y })) { g.globalAlpha = 0.35 + 0.35 * Math.sin(t * 3 + f.t * 5); g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill(); } }
  g.globalAlpha = 1;
  requestAnimationFrame(draw);
}
function stone(s, on) {
  const h = 46 * s.s, w = 20 * s.s;
  g.fillStyle = '#0c112699'; g.beginPath(); g.ellipse(s.x, s.y + 4, w * 1.3, 7, 0, 0, 7); g.fill();
  g.fillStyle = on ? '#8f7a73' : '#55617f'; g.beginPath(); g.moveTo(s.x - w, s.y + 4); g.lineTo(s.x - w * 0.8, s.y - h * 0.8); g.quadraticCurveTo(s.x, s.y - h * 1.25, s.x + w * 0.75, s.y - h * 0.75); g.lineTo(s.x + w, s.y + 4); g.fill();
  g.strokeStyle = on ? '#ffd58a' : '#6c7998'; g.lineWidth = 2.5; g.beginPath(); g.arc(s.x, s.y - h * 0.48, w * 0.42, 0.6, 5.6); g.stroke();
}
function gate({ x, y, name, color }, t) {
  g.lineWidth = 13; g.strokeStyle = '#7d86a6'; g.beginPath(); g.arc(x, y - 40, 62, Math.PI, 0); g.lineTo(x + 62, y + 6); g.moveTo(x - 62, y - 40); g.lineTo(x - 62, y + 6); g.stroke();
  glow(x, y - 38, 62 + Math.sin(t * 2) * 3, color, 'aa');
  g.font = '600 17px "Segoe UI", system-ui'; g.textAlign = 'center'; g.fillStyle = '#f4ecd8'; g.fillText(name, x, y - 120);
}

/** The meadow's own connection, for seeing the others. It comes back by itself. */
function together() {
  if (!playAddress || !running) return;
  socket = new WebSocket(playAddress.url);
  socket.onopen = () => socket.send(JSON.stringify({ ticket: playAddress.ticket }));
  socket.onmessage = (e) => {
    const seen = new Set();
    for (const [id, name, x, y] of JSON.parse(e.data)) { const p = others.get(id) ?? { x, y }; seen.add(id); others.set(id, { name, x: p.x + (x - p.x) * 0.5, y: p.y + (y - p.y) * 0.5 }); }
    for (const id of others.keys()) if (!seen.has(id)) others.delete(id);
  };
  socket.onclose = () => { others.clear(); setTimeout(together, 1500); };
}
setInterval(() => { if (socket?.readyState === 1) socket.send(JSON.stringify([Math.round(me.x), Math.round(me.y), 0, 0, 0, 0])); }, 100);

visit({
  async enter(player) {
    me.name = player.name;
    account = player.account;
    if (Array.isArray(player.save?.lit)) for (const i of player.save.lit) if (Number.isInteger(i) && i >= 0 && i < STONES) lit.add(i);
    document.body.dataset.lit = lit.size;
    tell();
    running = true;
    requestAnimationFrame(draw);
    together();
  },
  save: () => ({ lit: [...lit] }),
  async leave() {
    running = false;
    socket?.close();
    return account ? `The meadow remembers your ${lit.size} ${lit.size === 1 ? 'stone' : 'stones'}.` : `You lit ${lit.size} ${lit.size === 1 ? 'stone' : 'stones'}. The meadow forgets guests.`;
  },
});
Object.assign(window, { meadow: { lit, me, light(i) { lit.add(i); tell(); return keep(); } } });
