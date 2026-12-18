// Does the network stay healthy for days? Players keep coming, playing and leaving, and every part's memory is written down.
//   node tests/soak.mjs [--hours 168] [--players 40] [--minutes 5] [--out out/soak.csv]
// `players` are there at the same time, and each stays about `minutes`. Stop it with Ctrl+C whenever you like: then it tells what it found.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { begin, option, source } from './load.mjs';
import { Player } from './player.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hours = Number(option('hours', 168)), many = Number(option('players', 40)), minutes = Number(option('minutes', 5)), out = resolve(root, option('out', 'out/soak.csv'));
const n = await begin({ worlds: 2, max: many + 5, base: 25440 }), start = performance.now(), past = () => (performance.now() - start) / 3600000, notes = [], count = { visits: 0, guests: 0, wrong: 0 };
let stop = false;
process.on('SIGINT', () => { stop = true; });
mkdirSync(dirname(out), { recursive: true });
let names = null;
/** Half of the players come back with the same account, and the others are new or guests, as in real life. */
const regulars = [];
async function life(i) {
  await sleep((i / many) * minutes * 60000 * Math.min(1, hours));
  while (!stop) {
    const world = n.net.worlds[Math.random() * 2 | 0], guest = Math.random() < 0.3;
    try {
      let p;
      if (guest) p = await Player.make(n.net, { source: source() });
      else if (regulars.length > many && Math.random() < 0.8) { const old = regulars[Math.random() * regulars.length | 0]; p = await Player.make(n.net, { device: old.device, source: source() }); p.keys = old.keys; } else { p = await Player.make(n.net, { source: source() }); const r = await p.create(); if (r.status !== 200) throw new Error('account ' + r.status); if (regulars.length < many * 20) regulars.push(p); }
      const paper = guest ? null : await p.confirm(world);
      if (paper && paper.status !== 200) throw new Error('confirmation ' + paper.status);
      const r = await p.enter(world, paper);
      if (r !== 'arrived') throw new Error('entrance ' + r);
      count[guest ? 'guests' : 'visits']++;
      p.play(200);
      const end = performance.now() + minutes * 60000 * (0.5 + Math.random());
      while (performance.now() < end && !stop && !p.closed) await sleep(500);
      if (Math.random() < 0.8) p.leave(); else { clearInterval(p.alive); clearInterval(p.moving); p.line.terminate(); p.game.terminate(); } // some just disappear
    } catch (e) { count.wrong++; if (count.wrong < 20) console.error(`${past().toFixed(2)} h: ${e.message}`); await sleep(2000); }
  }
}
const all = Array.from({ length: many }, (_, i) => life(i));
const every = Math.min(60000, (hours * 3600000) / 120);
while (!stop && past() < hours) {
  await sleep(every);
  names ??= [...n.pulses.keys()].sort();
  if (!notes.length) writeFileSync(out, `hours,visits,guests,wrong,fell,${names.join(',')}\n`);
  const row = [past().toFixed(4), count.visits, count.guests, count.wrong, n.falls, ...names.map((k) => (n.pulses.get(k).rss / 1048576).toFixed(1))];
  notes.push(row.map(Number));
  appendFileSync(out, row.join(',') + '\n');
}
stop = true;
await Promise.race([Promise.all(all), sleep(5000)]);
// The first fifth is warming up. After that a healthy part stays level: the line through the rest says how fast it grows.
const rest = notes.slice(Math.floor(notes.length / 5)), slope = (c) => { const x = rest.map((r) => r[0]), y = rest.map((r) => r[c]), mx = x.reduce((a, b) => a + b, 0) / x.length, my = y.reduce((a, b) => a + b, 0) / y.length; return x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / x.reduce((s, v) => s + (v - mx) ** 2, 0); };
console.log(`\n${past().toFixed(2)} hours, ${count.visits} visits with an account, ${count.guests} as a guest, ${count.wrong} went wrong, ${n.falls} parts fell over.\n`);
if (rest.length > 2) for (const [i, k] of names.entries()) { const c = i + 5, g = slope(c); console.log(`${k.padEnd(10)} ${String(Math.round(rest[0][c])).padStart(5)} MB → ${String(Math.round(rest.at(-1)[c])).padStart(5)} MB   ${g >= 0 ? '+' : ''}${g.toFixed(1)} MB each hour`); }
console.log(`\nEvery measurement is in ${out}. Over a few minutes memory goes up and down by itself: only a day or more says something.`);
await n.stop();
process.exit(0);
