// How many players can one server take? Starts a network of its own with made-up names, and lets players arrive, play and leave.
//   node tests/load.mjs [--steps 50,200,500,1000] [--pace 25] [--hold 15] [--worlds 8] [--out out/load.md]
// `pace`: how many arrive each second. Every player makes an account, gets a confirmation, crosses into a world, moves ten times each
// second and hears everybody else there. The players run on this same computer, so a real server has more room than this shows.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { Player, done } from './player.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const option = (name, or) => { const i = process.argv.indexOf('--' + name); return i < 0 ? or : process.argv[i + 1]; };
export const at = (list, part) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * part))] : NaN; };
const mb = (b) => Math.round(b / 1048576);

/** A whole network beside everything else. `pulses`: the newest memory and time of each part. */
export async function begin({ worlds, max, base = 25400, keep = null }) {
  const T = keep ?? mkdtempSync(join(os.tmpdir(), 'onewanko-load-')), s = JSON.parse(readFileSync(join(root, 'online', 'online.example.json'), 'utf8'));
  Object.assign(s, { clock: false, alerts: { doors: false }, backups: undefined, game: undefined, worlds: Array.from({ length: worlds }, (_, i) => ({ address: `https://world-${i + 1}.example.net`, name: `World ${i + 1}`, about: '', page: 'lantern', max })) });
  writeFileSync(join(T, 'online.json'), JSON.stringify(s));
  const child = spawn(process.execPath, ['start.mjs'], { cwd: root, env: { ...process.env, BASE: String(base), DATA_FOLDER: join(T, 'data'), ONLINE: join(T, 'online.json') }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const n = { child, said: '', pulses: new Map(), falls: 0, T };
  const hear = (d) => { n.said = (n.said + d).slice(-20000); n.falls += (String(d).match(/It starts again in/g) ?? []).length; };
  child.stdout.on('data', hear); child.stderr.on('data', hear);
  child.on('message', (m) => { if (m.pulse) n.pulses.set(m.name, m.pulse); });
  const over = new Promise((r) => child.on('exit', r));
  n.stop = async () => { if (child.connected) child.disconnect(); await over; done(); if (!keep) rmSync(T, { recursive: true, force: true, maxRetries: 5 }); };
  for (let i = 0; i < 600 && !/^ready/m.test(n.said); i++) await sleep(100);
  if (!/^ready/m.test(n.said)) throw new Error('The network did not start: ' + n.said);
  n.net = { accounts: { address: s.accounts, port: base + 4 }, worlds: s.worlds.map((w, i) => ({ address: w.address, port: base + 11 + i })) };
  return n;
}
let number = 0;
/** A visitor with an address of their own, as behind the web server. */
export const source = () => { number++; return `10.${(number >> 16) & 255}.${(number >> 8) & 255}.${number & 255}`; };

async function main() {
  const steps = option('steps', '50,200,500,1000').split(',').map(Number), pace = Number(option('pace', 25)), hold = Number(option('hold', 15)), worlds = Number(option('worlds', 8)), out = resolve(root, option('out', 'out/load.md'));
  const n = await begin({ worlds, max: Math.ceil(Math.max(...steps) / worlds) + 5 }), players = [], rows = [], errors = new Map(), lag = monitorEventLoopDelay({ resolution: 10 });
  const wrong = (what) => errors.set(what, (errors.get(what) ?? 0) + 1), quiet = Object.fromEntries([...n.pulses].map(([k, v]) => [k, v.rss]));
  const free = () => mb(os.freemem()), start = free();
  console.log(`${os.cpus().length} cores, ${start} MB free. ${worlds} worlds, ${pace} players arrive each second.\n`);
  const sum = (f) => [...n.pulses].reduce((t, [k, v]) => t + (f(k) ? v.rss : 0), 0);
  try {
    for (const want of steps) {
      const t = { create: [], confirm: [], enter: [] }, before = new Map([...n.pulses].map(([k, v]) => [k, v.cpu])), from = performance.now(), jobs = [];
      errors.clear(); lag.reset(); lag.enable();
      const timed = async (what, work) => { const b = performance.now(), r = await work(); t[what].push(performance.now() - b); return r; };
      for (let i = players.length; i < want; i++) {
        const world = n.net.worlds[i % worlds];
        jobs.push((async () => {
          const p = await Player.make(n.net, { name: 'Player ' + i, source: source() });
          const made = await timed('create', () => p.create());
          if (made.status !== 200) return wrong(`account: ${made.status} ${made.error ?? ''}`);
          const c = await timed('confirm', () => p.confirm(world));
          if (c.status !== 200) return wrong(`confirmation: ${c.status} ${c.error ?? ''}`);
          const r = await timed('enter', () => p.enter(world, c));
          if (r !== 'arrived') return wrong(`entrance: ${r}`);
          p.play(); players.push(p);
        })().catch((e) => wrong(e.code ?? e.message)));
        const due = from + (jobs.length * 1000) / pace - performance.now();
        if (due > 0) await sleep(due);
      }
      await Promise.all(jobs);
      const arriving = (performance.now() - from) / 1000;
      for (const p of players) { p.gaps = []; p.heard = 0; }
      const mid = new Map([...n.pulses].map(([k, v]) => [k, v.cpu])), h = performance.now();
      await sleep(hold * 1000);
      const held = (performance.now() - h) / 1000, pings = (await Promise.allSettled(players.filter((_, i) => i % Math.ceil(players.length / 100) === 0).map((p) => p.ping()))).map((x) => (x.status === 'fulfilled' ? x.value : 9999));
      const lost = players.filter((p) => p.closed || p.game.readyState !== 1).length, gaps = players.flatMap((p) => p.gaps), cpu = (map, secs, f) => [...n.pulses].filter(([k]) => f(k)).map(([k, v]) => ((v.cpu - (map.get(k) ?? 0)) / secs) * 100);
      lag.disable();
      const row = { players: players.length, arriving, create: [at(t.create, 0.5), at(t.create, 0.95), at(t.create, 1)], confirm: [at(t.confirm, 0.5), at(t.confirm, 0.95), at(t.confirm, 1)], enter: [at(t.enter, 0.5), at(t.enter, 0.95), at(t.enter, 1)], gap: [at(gaps, 0.5), at(gaps, 0.95)], ping: at(pings, 0.95), lost, errors: [...errors].map(([k, v]) => `${v} × ${k}`).join(', '), service: mb(n.pulses.get('accounts').rss), worlds: mb(sum((k) => k.startsWith('world'))), all: mb(sum(() => true)), cpuService: cpu(before, arriving + held, (k) => k === 'accounts')[0], cpuWorld: Math.max(...cpu(mid, held, (k) => k.startsWith('world'))), falls: n.falls, lag: lag.percentile(95) / 1e6, net: players.reduce((x, p) => x + p.heard, 0) / held / 1e6 };
      rows.push(row);
      const f = (x) => x.map((v) => Math.round(v)).join(' / ');
      console.log(`${row.players} players after ${arriving.toFixed(0)} s: account ${f(row.create)} ms, confirmation ${f(row.confirm)} ms, entrance ${f(row.enter)} ms, news of others every ${f(row.gap)} ms, sign of life ${Math.round(row.ping)} ms. Service ${row.service} MB ${Math.round(row.cpuService)}%, busiest world ${Math.round(row.cpuWorld)}%, all ${row.all} MB, ${row.net.toFixed(1)} MB/s out. Lost ${lost}, fell ${row.falls}, this test itself is ${row.lag.toFixed(0)} ms late. ${row.errors}`);
      if (os.freemem() < 500e6) { console.log('Less than 500 MB is free here, so this stops.'); break; }
    }
    for (const p of players) p.leave();
    const told = [...new Set(n.said.split('\n').filter((l) => /could not|refuses|Error|doesn't answer/.test(l)))];
    if (told.length) console.log('The parts said: ' + told.slice(0, 10).join(' | '));
    await sleep(20000);
    const after = mb(sum(() => true)), table = `# How many players one server takes\n\nMeasured on ${new Date().toISOString().slice(0, 10)} with \`npm run load\`: ${os.cpus().length} cores (${os.arch()}), Node ${process.versions.node}, ${worlds} worlds, ${pace} new players each second. The players ran on the same computer.\nTimes are in milliseconds: usual / 95 of 100 are faster / slowest.\n\n| Players | New account | Confirmation | Entrance | News of the others every | Sign of life (95%) | Account service | Busiest world | Memory of all parts | Traffic out | Lost | Errors |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n${rows.map((r) => { const f = (x) => x.map((v) => Math.round(v)).join(' / '); return `| ${r.players} | ${f(r.create)} | ${f(r.confirm)} | ${f(r.enter)} | ${f(r.gap)} | ${Math.round(r.ping)} | ${r.service} MB, ${Math.round(r.cpuService)}% of a core | ${Math.round(r.cpuWorld)}% of a core | ${r.all} MB | ${r.net.toFixed(1)} MB/s | ${r.lost} | ${r.errors || 'none'} |`; }).join('\n')}\n\nAt the start all parts together used ${mb(Object.values(quiet).reduce((a, b) => a + b, 0))} MB, and 20 seconds after everybody left ${after} MB. Parts that fell over: ${n.falls}.\n`;
    mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, table);
    console.log(`\nThe table is in ${out}`);
  } finally { await n.stop(); }
  process.exit(0);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
