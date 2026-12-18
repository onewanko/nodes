// The network with public addresses, as on a server: the settings, the fences, falling over, copies and coming back from a copy.
// Everything stays on this computer. The names are made up and nothing is asked of them.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { request } from '../shared/net.mjs';
import { newBox } from '../shared/seal.mjs';
import { fence } from '../online/fence.mjs';
import { problems } from '../online/settings.mjs';
import { Player, done, post } from './player.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), T = mkdtempSync(join(tmpdir(), 'onewanko-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let B = 44000 + Math.floor(Math.random() * 40) * 20;
const running = new Set();
after(async () => { for (const n of running) await n.stop(); done(); rmSync(T, { recursive: true, force: true, maxRetries: 5 }); });

const example = () => { const s = JSON.parse(readFileSync(join(root, 'online', 'online.example.json'), 'utf8')); s.worlds[1].page = 'lantern'; return s; };
/** Settings for a test: nothing outside this computer is asked for the time or looked at. */
const closed = (more = {}) => { const s = example(); return { ...s, clock: false, ...more, alerts: { webhook: false, email: '', doors: false, ...more.alerts } }; };

async function network(name, settings, { data = join(T, name, 'data'), env = {} } = {}) {
  const dir = join(T, name), file = settings ? join(dir, 'online.json') : '', base = (B += 20);
  mkdirSync(dir, { recursive: true });
  if (settings) writeFileSync(file, JSON.stringify(settings));
  const places = { BASE: String(base), DATA_FOLDER: data, ONLINE: file, SECRETS: join(dir, 'secrets'), COPIES: join(dir, 'copies'), WORLDS: join(dir, 'worlds') };
  const child = spawn(process.execPath, ['start.mjs'], { cwd: root, env: { ...process.env, ...places, ...env }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const n = { base, dir, data, env: places, child, said: '', pulses: new Map(), state: async () => JSON.parse((await request(`http://localhost:${base + 9}/state`, { local: true, max: 8 << 20 })).text) };
  child.stdout.on('data', (d) => { n.said += d; }); child.stderr.on('data', (d) => { n.said += d; });
  child.on('message', (m) => { if (m.pulse) n.pulses.set(m.name, m.pulse); });
  const over = new Promise((r) => child.on('exit', (code) => { running.delete(n); n.code = code; r(code); }));
  n.over = over;
  n.stop = () => { if (child.connected) child.disconnect(); return over; };
  running.add(n);
  const address = (id, port) => ({ port: base + port, address: settings ? id : `http://${port > 10 ? '127.0.0.1' : 'localhost'}:${base + port}` });
  n.net = { accounts: address(settings?.accounts, 4), worlds: [address(settings?.worlds[0].address, 11), address(settings?.worlds[1].address, 12)] };
  for (let i = 0; i < 300 && !/^ready/m.test(n.said) && n.code === undefined; i++) await sleep(100);
  return n;
}
const until = async (what, work, seconds = 40) => { for (let i = 0; i < seconds * 5; i++) { const r = await Promise.resolve().then(work).catch(() => null); if (r) return r; await sleep(200); } throw new Error('never: ' + what); };
const ask = (port, path, headers = {}) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port, path, headers }, (r) => { let t = ''; r.on('data', (d) => (t += d)); r.on('end', () => ok({ status: r.statusCode, text: t, headers: r.headers })); }).on('error', no));
/** A receiver of alerts on this computer. */
async function receiver() {
  const got = [], server = http.createServer((q, r) => { let t = ''; q.on('data', (d) => (t += d)); q.on('end', () => { got.push(JSON.parse(t)); r.writeHead(server.no ? 500 : 204); r.end(); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { got, server, url: `http://127.0.0.1:${server.address().port}/hook` };
}

test('settings: the example is right, and every mistake is told in plain words', () => {
  assert.deepEqual(problems(example()), []);
  const wrong = (change) => { const s = example(); change(s); return problems(s).join('\n'); };
  assert.match(wrong((s) => { s.worlds[0].address = 'https://meadow.example.com'; }), /second domain.*SEC-33/);
  assert.match(wrong((s) => { s.game.visitors = 'https://visit.example.com'; }), /second domain/);
  assert.match(wrong((s) => { s.accounts = s.app; }), /same address as "app".*WLD-8/);
  assert.match(wrong((s) => { s.app = 'http://app.example.com'; }), /"app" has to be an address like https/);
  assert.match(wrong((s) => { s.app = 'http://localhost:4700'; }), /"app" has to be/);
  for (const bad of ['http://meadow.example.net', 'https://Meadow.example.net', 'https://meadow.example.net/', 'https://meadow.example.net:443', 'https://127.0.0.1']) assert.match(wrong((s) => { s.worlds[0].address = bad; }), /"world-1" has to be an address/, `${bad} (WLD-7, MSG-62)`);
  assert.match(wrong((s) => { s.sources.pop(); }), /exactly three/);
  assert.match(wrong((s) => { s.email = true; }), /mail\.json/);
  assert.match(wrong((s) => { s.alerts.webhook = true; }), /alerts\.json/);
  assert.match(wrong((s) => { s.runBy = ''; }), /GOV-11/);
  assert.match(wrong((s) => { s.worlds[0].page = '../data'; }), /isn't there/);
  assert.match(wrong((s) => { s.backups.key = 'half'; }), /isn’t whole/);
});

test('a part can’t read or write outside its own folder, and can’t start other programs (IDN-47)', () => {
  const data = join(T, 'fence'), see = (f) => JSON.stringify(join(data, f));
  for (const d of ['operator', 'world-1']) { mkdirSync(join(data, d), { recursive: true }); writeFileSync(join(data, d, 'key.json'), '{}'); }
  writeFileSync(join(data, 'network.json'), '{}');
  const probe = `const fs=require('fs');const t=(f)=>{try{f();return 'yes'}catch(e){return 'no'}};console.log([t(()=>fs.readFileSync(${see('world-1/key.json')})),t(()=>fs.writeFileSync(${see('world-1/x.json')},'1')),t(()=>fs.readFileSync(${see('network.json')})),t(()=>fs.readFileSync(${see('operator/key.json')})),t(()=>fs.writeFileSync(${see('operator/key.json')},'1')),t(()=>fs.writeFileSync(${see('network.json')},'1')),t(()=>fs.writeFileSync(${JSON.stringify(join(root, 'world', 'never.mjs'))},'1')),t(()=>require('child_process').execSync('echo x'))].join(' '))`;
  const out = spawnSync(process.execPath, [...fence({ data, own: ['world-1'] }), '-e', probe], { encoding: 'utf8' });
  assert.equal(out.stdout.trim(), 'yes yes yes no no no no no', out.stderr);
});

test('online: public addresses everywhere, nothing of the local test, and other addresses are refused later', async () => {
  const settings = closed();
  settings.worlds[1].perAddress = 2;
  const n = await network('public', settings), at = (i, path, host) => ask(n.base + i, path, { host });
  assert.match(n.said, /ready https:\/\/app\.example\.com/, n.said);
  const text = (await Promise.all([at(0, '/', 'app.example.com'), at(0, '/config.js', 'app.example.com'), at(4, '/', 'accounts.example.com'), at(7, '/rules', 'list.example.com'), at(7, '/worlds/v1/index', 'list.example.com'), at(10, '/', 'network.example.com'), at(10, '/status.json', 'network.example.com'), at(11, '/bridge.json', 'meadow.example.net')]));
  for (const r of text) { assert.ok(r.status < 500); assert.doesNotMatch(r.text + JSON.stringify(r.headers), /localhost|127\.0\.0\.1|[Ll]ocal mailbox|on this computer/); }
  assert.match(text[1].text, /TEST = false/);
  const stored = JSON.parse(readFileSync(join(n.data, 'network.json'), 'utf8'));
  assert.equal(stored.operator.address, settings.accounts);
  assert.match(stored.service.note, /one person runs.*Use it only for accounts that you can lose/i, 'every player can read that this is a test (IDN-47)');
  await assert.rejects(ask(n.base + 6, '/'), 'without email there is no mail part');
  // Only this computer itself can reach the doors.
  assert.ok(!listens(n.base), 'a door is open to the outside');
  const p = await Player.make(n.net, { source: '203.0.113.9' });
  assert.equal((await p.create()).status, 200);
  const c = await p.confirm(n.net.worlds[0]);
  assert.equal(await p.enter(n.net.worlds[0], c), 'arrived', 'an account enters a world at its public address');
  p.leave();
  // Behind the web server every visitor still counts with their own address, and nobody can make one up (MSG-66).
  const guest = async (source) => { const g = await Player.make(n.net, { source }); g.said = await g.enter(n.net.worlds[1]); return g; };
  const same = [await guest('203.0.113.50'), await guest('203.0.113.50'), await guest('203.0.113.50'), await guest('198.51.100.1, 203.0.113.50'), await guest('203.0.113.51')];
  assert.deepEqual(same.map((g) => g.said), ['arrived', 'arrived', 'full', 'full', 'arrived']);
  for (const g of same) g.leave();
  const s = await n.state();
  assert.ok(s.parts.every((x) => x.state === 'running'), JSON.stringify(s.parts));
  const t = performance.now();
  await n.stop();
  assert.ok(performance.now() - t < 5000, 'stops in time');
  const moved = await network('public', closed({ accounts: 'https://other.example.com' }));
  assert.equal(await moved.over, 1);
  assert.match(moved.said, /other addresses: https:\/\/accounts\.example\.com/);
});
test('a second server runs only what it is asked to, with the folder it was given (IDN-28)', async () => {
  const all = closed(), a = await network('whole', all);
  await a.stop();
  const data = join(T, 'other', 'data');
  mkdirSync(join(data, 'backup'), { recursive: true });
  copyFileSync(join(a.data, 'network.json'), join(data, 'network.json'));
  for (const f of readdirSync(join(a.data, 'backup'))) copyFileSync(join(a.data, 'backup', f), join(data, 'backup', f));
  const b = await network('other', { ...all, here: ['backup', 'overview'] }, { data });
  assert.match(b.said, /ready/, b.said);
  assert.deepEqual((await b.state()).parts.map((p) => [p.id, p.state]), [['backup', 'running']]);
  assert.equal((await ask(b.base + 5, '/', { host: 'backup.example.com' })).status, 404);
  for (const i of [0, 1, 4, 7, 11]) await assert.rejects(ask(b.base + i, '/'), `door ${i} is closed`);
  const caddy = spawnSync(process.execPath, ['online/caddy.mjs'], { cwd: root, env: { ...process.env, ...b.env }, encoding: 'utf8' }).stdout;
  assert.deepEqual([...caddy.matchAll(/^([a-z0-9.-]+\.example\.(?:com|net)) \{/gm)].map((m) => m[1]), ['backup.example.com']);
  await b.stop();
  const empty = await network('nothing', { ...all, here: ['backup'] });
  assert.equal(await empty.over, 1);
  assert.match(empty.said, /Copy network\.json/);
});
/** Is one of our doors open on an address that is not this computer itself? */
function listens(base) {
  const all = process.platform === 'win32' ? execFileSync('netstat', ['-ano'], { encoding: 'utf8', maxBuffer: 64 << 20 }) : spawnSync('ss', ['-ltn'], { encoding: 'utf8' }).stdout ?? '';
  assert.match(all, new RegExp(`127\\.0\\.0\\.1:${base}\\s`), 'the list of open doors shows our own door, so it was really read');
  return all.split('\n').some((l) => /LISTEN/.test(l) && Array.from({ length: 13 }, (_, i) => base + i).some((p) => new RegExp(`(?:0\\.0\\.0\\.0|\\[::\\]|\\*):${p}\\s`).test(l)));
}

test('a part that falls over comes back, waits longer each time, and raises an alert without anything private', async () => {
  const hook = await receiver(), dir = join(T, 'falls', 'secrets');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'alerts.json'), JSON.stringify({ webhook: hook.url }));
  const n = await network('falls', closed({ alerts: { webhook: true } }), { env: { ALERT_TEST: '1', TEST_PIDS: '1' } });
  const world = async () => (await n.state()).parts.find((x) => x.id === 'world-2'), waits = [];
  for (let i = 0; i < 3; i++) {
    const pid = await until('its number', () => { const all = [...n.said.matchAll(/^pid world-2 (\d+)$/gm)]; return all.length === i + 1 && all.at(-1)[1]; });
    await until('running', async () => (await world()).state === 'running');
    const t = performance.now();
    process.kill(Number(pid), 'SIGKILL');
    await until('stopped', async () => (await world()).state !== 'running', 5);
    await until('back', async () => (await world()).state === 'running');
    waits.push(performance.now() - t);
  }
  assert.ok(waits[0] > 900 && waits[1] > 1900 && waits[2] > 3900, waits.join(' '));
  const said = (await until('an alert', () => hook.got.find((m) => /stops again and again/.test(m.text)))).text;
  assert.match(said, /Cloud Sea/);
  assert.ok((await n.state()).wrong.some((w) => /stops again and again/.test(w.text)));
  for (const p of ['app', 'accounts', 'list']) assert.equal((await n.state()).parts.find((x) => x.id === p).state, 'running', 'the others didn’t notice');
  console.log(`    back after ${waits.map((w) => (w / 1000).toFixed(1)).join(', ')} seconds`);
  await n.stop(); hook.server.close();
});

test('a copy: without private keys, only opened by the owner, and a network that really starts from it', async () => {
  const box = await newBox(), key = join(T, 'my.recovery.json'), node = (args, env, want = 0) => { const r = spawnSync(process.execPath, ['online/backup.mjs', ...args], { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8' }); assert.equal(r.status, want, r.stdout + r.stderr); return r.stdout + r.stderr; };
  writeFileSync(key, JSON.stringify(box));
  const n = await network('first', closed({ backups: { hour: 3, key: box.key } }));
  const people = [];
  for (let i = 0; i < 4; i++) { const p = await Player.make(n.net, { source: `203.0.113.${i + 20}` }); assert.equal((await p.create()).status, 200); people.push(p); }
  const c = await people[0].confirm(n.net.worlds[0]), w = { port: n.net.worlds[0].port, address: n.net.worlds[0].address };
  assert.equal(await people[0].enter(w, c), 'arrived');
  assert.equal((await post(w, '/save', { ticket: people[0].ticket, save: { stones: 5 } })).status, 200);
  people[0].leave();
  const t = performance.now();
  node(['make'], n.env);
  const copying = performance.now() - t, copies = join(n.dir, 'copies'), daily = join(copies, readdirSync(copies).filter((f) => f.endsWith('.copy')).sort().at(-1));
  assert.match(node(['list'], n.env), /onewanko-.*\.copy/);
  assert.match(node(['keys'], n.env), /4 different places/);
  // What was secret isn't in the daily copy, and the copy itself shows nothing.
  const secrets = ['operator', 'list', 'holder-1', 'holder-2', 'holder-3'].map((f) => JSON.parse(readFileSync(join(n.data, f, 'key.json'), 'utf8')).secret);
  const bytes = readFileSync(daily).toString('latin1');
  for (const s of [...secrets, people[0].device.key, 'accounts']) assert.ok(!bytes.includes(s));
  assert.ok(!readdirSync(copies, { recursive: true }).some((f) => /\.json$/.test(f)));
  await n.stop();

  const out = join(T, 'second', 'data'), files = ['keys-service.copy', 'keys-holder-1.copy', 'keys-holder-2.copy', 'keys-holder-3.copy'].map((f) => join(copies, 'keys', f));
  // Another key, one changed letter, and a folder with something in it: nothing is written.
  const other = join(T, 'other.recovery.json'); writeFileSync(other, JSON.stringify(await newBox()));
  assert.match(node(['restore', other, out, daily], n.env, 1), /can’t be opened/);
  const bad = join(T, 'bad.copy'), b = readFileSync(daily); b[Math.floor(b.length / 2)] ^= 1; writeFileSync(bad, b);
  assert.match(node(['restore', key, out, bad], n.env, 1), /can’t be opened/);
  assert.ok(!existsSync(out));
  mkdirSync(join(T, 'full')); writeFileSync(join(T, 'full', 'x'), 'x');
  assert.match(node(['restore', key, join(T, 'full'), daily], n.env, 1), /not empty/);
  assert.match(node(['check', daily, key], n.env), /This copy is whole/);
  // Only the daily copy: everything but the keys, and it says so.
  const half = join(T, 'half');
  const said = node(['restore', key, half, daily], n.env);
  assert.match(said, /Still missing: the keys of operator, list, backup, holder-1, holder-2, holder-3/);
  assert.ok(!readdirSync(half, { recursive: true }).some((f) => /key\.json$|box\.json$/.test(f)), 'no private key in a daily copy (ACC-25)');

  const t2 = performance.now();
  node(['restore', key, out, daily, ...files], n.env);
  const restoring = performance.now() - t2, t3 = performance.now(), m = await network('second', closed({ backups: { hour: 3, key: box.key } }), { data: out });
  assert.match(m.said, /ready https/, m.said);
  await until('all parts run', async () => (await m.state()).parts.every((x) => x.state === 'running'));
  const starting = performance.now() - t3;
  for (const p of people) { // the same devices are still in the same accounts
    p.net = m.net; p.keys.clear();
    const c2 = await p.confirm(m.net.worlds[0]);
    assert.equal(c2.status, 200, JSON.stringify(c2));
    assert.equal(await p.enter(m.net.worlds[0], c2), 'arrived');
    const me = await post(m.net.worlds[0], '/me', { ticket: p.ticket });
    if (p === people[0]) assert.deepEqual(me.save, { stones: 5 }, 'progress is back');
    p.leave();
  }
  const news = await people[0].say('/v1/news');
  assert.ok(news.news.some((x) => x.kind === 'restored'), 'every player hears that an older copy was used');
  const fresh = await Player.make(m.net, { source: '203.0.113.99' });
  assert.equal((await fresh.create()).status, 200, 'and it goes on from there, also with the backup holder');
  console.log(`    copy ${copying.toFixed(0)} ms, restore ${restoring.toFixed(0)} ms, the network runs again after ${starting.toFixed(0)} ms`);
  await m.stop();
});
