// Is everything running? For whoever runs it: node online/check.mjs. With --short it says nothing and only ends well or not (for Docker).
import { DOORS, ONLINE, PORTS, runs } from '../setup.mjs';
import { request } from '../shared/net.mjs';
import { door, endsSoon, offBy } from './outside.mjs';

const short = process.argv.includes('--short'), outside = process.argv.includes('--outside'), wrong = [];
const say = (good, text) => { if (!good) wrong.push(text); if (!short) console.log(`${good ? '  good ' : '  WRONG'}  ${text}`); };
const get = (url) => request(url, { local: true, seconds: 5, max: 8 << 20 }).catch(() => null);

for (const [id, address, port] of DOORS.filter(([id]) => runs(id))) { const r = await get(`http://127.0.0.1:${port}/`); say(r && r.status < 500, `${id} answers${ONLINE ? ` (${address})` : ''}`); }
if (runs('overview')) {
  const r = await get(`http://localhost:${PORTS.overview}/state`), s = r?.status === 200 ? JSON.parse(r.text) : null;
  say(s, 'your own page answers');
  for (const p of s?.parts ?? []) if (p.state !== 'running') say(false, `${p.name}: ${p.state}`);
  for (const w of s?.wrong ?? []) say(false, w.text);
  if (!short && s) {
    console.log(`\n  ${s.games.reduce((n, g) => n + (g.players ?? 0), 0)} players now, ${s.numbers.accounts ?? '?'} accounts.`);
    if (ONLINE) console.log(s.copies?.made ? `  The newest copy is of ${new Date(s.copies.made * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC.` : '  There is no copy yet.');
  }
}
if (outside && ONLINE) {
  console.log('\n  From outside:');
  for (const a of [...DOORS.filter(([id]) => runs(id) && !(runs('accounts') && /^(backup|mail)/.test(id))).map((d) => d[1]), ONLINE.docs, ONLINE.game?.port && ONLINE.game.address, ONLINE.game?.port && ONLINE.game.visitors].filter(Boolean)) { const d = await door(a); say(d.ok && !endsSoon(d), d.ok ? `${a}, certificate good for ${Math.floor(d.left / 86400)} days` : `${a} can’t be reached, or its certificate isn’t right`); }
  const off = await offBy(ONLINE.clock || undefined);
  say(off === null || Math.abs(off) <= 60, off === null ? 'the clock could not be compared' : `the clock is ${Math.abs(off)} seconds off`);
}
if (!short) console.log(wrong.length ? `\n${wrong.length} ${wrong.length === 1 ? 'thing needs' : 'things need'} attention.` : '\nEverything runs.');
process.exit(wrong.length ? 1 : 0);
