// What keeps a network healthy: alerts, email, a full disk, a wrong clock, which copies stay, and the web server in front.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProvider } from '../mail/provider.mjs';
import { mailer } from '../mail/smtp.mjs';
import { keepers } from '../online/backup.mjs';
import { sender } from '../online/deliver.mjs';
import { endsSoon, offBy } from '../online/outside.mjs';
import { Alerts } from '../overview/alerts.mjs';
import { createOverview } from '../overview/node.mjs';
import { fileStore, serve } from '../shared/serve.mjs';
import { Clock, memory } from './kit.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), T = mkdtempSync(join(tmpdir(), 'onewanko-care-')), DAY = 86400, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
after(() => rmSync(T, { recursive: true, force: true, maxRetries: 5 }));
const PORT = 43000 + Math.floor(Math.random() * 400);

test('alerts: down for 2 minutes, disk, copies, certificate, clock, a letter. Once, and again when it is solved', async (t) => {
  const clock = new Clock(), sent = [], alerts = new Alerts({ store: memory(), now: clock.now, send: async (x) => { sent.push(x); } });
  let disk = { free: 40e9, total: 50e9 };
  const parts = [{ id: 'accounts', name: 'Account service', what: '' }, { id: 'list', name: 'World list', what: '' }];
  const o = await createOverview({ port: PORT, parts, store: memory(), read: async () => { throw new Error('closed'); }, now: clock.now, alerts, copies: true, space: () => disk });
  t.after(() => o.close());
  const go = async (s) => { clock.go(s); await o.round(); await sleep(1); return sent.splice(0).join('\n'); };
  for (const p of parts) o.tell(p.id, { state: 'running' });
  o.tell('copies', { numbers: { made: clock.now(), failed: false } });
  assert.equal(await go(1), '');

  o.tell('accounts', { state: 'stopped' });
  assert.equal(await go(10), '');
  assert.equal(await go(110), '', 'less than 2 minutes is not yet worth an alert');
  assert.equal(await go(10), '“Account service” has been down for 2 minutes or more.');
  assert.equal(await go(600), '', 'it is said once');
  assert.match(await go(DAY), /Still: “Account service”/, 'and once more each day');
  o.tell('accounts', { state: 'running' });
  assert.match(await go(1), /“Account service” works again/);

  o.tell('copies', { numbers: { made: clock.now(), failed: false } });
  await go(1);
  disk = { free: 3e9, total: 50e9 };
  assert.equal(await go(1), 'The disk of the server is nearly full: 3.0 GB left.');
  disk = { free: 30e9, total: 50e9 };
  assert.equal(await go(1), 'The disk has room again.');
  o.tell('list', { disk: 'refuses' });
  assert.match(await go(1), /can’t write to the disk/);
  o.tell('list', { disk: 'works' });
  assert.match(await go(1), /can write to the disk again/);

  o.tell('copies', { numbers: { failed: true } });
  assert.equal(await go(1), 'The daily copy could not be made.');
  o.tell('copies', { numbers: { made: clock.now(), failed: false } });
  assert.match(await go(1), /A new copy was made/);
  assert.match(await go(27 * 3600), /The newest copy is 27 hours old/);
  o.tell('copies', { numbers: { made: clock.now() } });
  await go(1);

  o.tell('list', { state: 'running', numbers: {} });
  o.seen.door('https://app.example.com', { ok: true, left: 9 * DAY, life: 90 * DAY, soon: endsSoon({ left: 9 * DAY, life: 90 * DAY }) });
  assert.match(await go(1), /certificate of https:\/\/app\.example\.com runs out in 9 days/);
  o.seen.clock(400);
  assert.match(await go(1), /clock of the server is wrong by 7 minutes/);
  o.seen.clock(0);
  assert.match(await go(1), /clock of the server is right again/);

  await go(1);
  o.tell('accounts', { numbers: { letters: [{ time: clock.now() + 5, text: 'A secret story of Robin', address: 'https://w.example' }] } });
  assert.equal(await go(10), 'There is a new letter for you on your own page.', 'and nothing from the letter itself');
  assert.equal(await go(10), '');
});

test('an alert that can’t be sent waits, and a restart doesn’t say it twice', async () => {
  const clock = new Clock(), store = memory(), sent = [];
  let works = false;
  const make = () => new Alerts({ store, now: clock.now, send: async (x) => { if (!works) throw new Error('no'); sent.push(x); } }), bad = [{ id: 'x', bad: true, text: 'Something is wrong.' }];
  const quiet = console.error; console.error = () => {};
  await make().look(bad);
  works = true; console.error = quiet;
  clock.go(61);
  await make().look(bad);
  await make().look(bad);
  assert.deepEqual(sent, ['Something is wrong.']);
  // A clock that is put back doesn't hold an alert for ever.
  const later = [{ id: 'y', bad: true, after: 120, text: 'Late.' }], a = make();
  await a.look(later); clock.go(-10 * DAY); await a.look(later); clock.go(121); await a.look(later);
  assert.deepEqual(sent, ['Something is wrong.', 'Late.']);
});

test('certificates and the clock', async (t) => {
  assert.ok(!endsSoon({ left: 31 * DAY, life: 90 * DAY }) && endsSoon({ left: 17 * DAY, life: 90 * DAY }) && endsSoon({ left: 1 * DAY, life: 6 * DAY }) && !endsSoon({ left: 3 * DAY, life: 6 * DAY }));
  let ahead = 0;
  const s = http.createServer((_q, r) => { r.setHeader('date', new Date(Date.now() - ahead * 1000).toUTCString()); r.end('{}'); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => s.close());
  const at = `http://127.0.0.1:${s.address().port}/`;
  assert.ok(Math.abs(await offBy(at, { local: true })) <= 1);
  ahead = 300;
  assert.ok(Math.abs((await offBy(at, { local: true })) - 300) <= 1);
  assert.equal(await offBy('http://127.0.0.1:9/', { local: true }), null, 'without an answer nobody says that the clock is wrong');
});

test('a disk that refuses: nobody hears "done", nothing is lost, and it goes on by itself', async (t) => {
  const path = join(T, 'disk', 'things.json'), store = fileStore(path), port = PORT + 1;
  const node = await serve(port, async () => { store.set({ n: (store.get()?.n ?? 0) + 1 }); return { json: store.get() }; });
  t.after(() => node.close());
  const ask = async () => { const r = await fetch(`http://127.0.0.1:${port}/`); return [r.status, await r.json()]; };
  assert.deepEqual(await ask(), [200, { n: 1 }]);
  const quiet = console.error; console.error = () => {};
  mkdirSync(path + '.new'); // in the way of the new file, as a full disk is
  assert.deepEqual(await ask(), [503, { error: 'later' }]);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { n: 1 }, 'the old file is whole');
  rmSync(path + '.new', { recursive: true });
  assert.deepEqual(await ask(), [200, { n: 3 }]);
  console.error = quiet;
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { n: 3 });
  writeFileSync(join(T, 'disk', 'half.json'), '{"name":"Robin');
  assert.throws(() => fileStore(join(T, 'disk', 'half.json')), (e) => /half\.json is damaged/.test(e.message) && !/Robin/.test(e.message));
});

test('which copies stay: 7 days, 4 weeks and 6 months', () => {
  const start = Date.UTC(2026, 0, 1, 3) / 1000, kept = new Set();
  for (let d = 0; d < 400; d++) { kept.add(start + d * DAY); const stay = keepers([...kept]); for (const x of kept) if (!stay.has(x)) kept.delete(x); }
  const now = start + 399 * DAY, ages = [...kept].map((x) => (now - x) / DAY).sort((a, b) => a - b);
  assert.deepEqual(ages.slice(0, 7), [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(ages.length >= 12 && ages.length <= 17, ages.join(' '));
  assert.ok(ages.at(-1) > 120 && ages.at(-1) < 185, ages.join(' '));
});

/** An email server for this test only. `secure`: it begins with encryption. */
function mailServer({ refuse = null } = {}) {
  const got = [], server = net.createServer((s) => {
    let data = '', letter = null;
    s.on('error', () => {}); s.write('220 test\r\n');
    s.on('data', (d) => {
      data += d;
      for (let i; (i = data.indexOf('\r\n')) >= 0;) {
        const line = data.slice(0, i); data = data.slice(i + 2);
        if (letter !== null) { if (line === '.') { got.push(letter); letter = null; s.write('250 ok\r\n'); } else letter += line + '\n'; continue; }
        if (refuse && line.startsWith(refuse)) s.write('550 no\r\n');
        else if (/^EHLO/.test(line)) s.write('250-test\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH/.test(line)) { got.auth = line; s.write('235 ok\r\n'); } else if (line === 'DATA') { letter = ''; s.write('354 go\r\n'); } else if (line === 'QUIT') s.end('221 bye\r\n'); else { (got.said ??= []).push(line); s.write('250 ok\r\n'); }
      }
    });
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ got, server, port: server.address().port })));
}
test('email: a whole letter arrives, nobody adds a receiver, and without encryption it stays here', async (t) => {
  const m = await mailServer(); t.after(() => m.server.close());
  const o = { host: '127.0.0.1', port: m.port, user: 'u', password: 'p', from: 'hello@example.com' }, send = mailer({ ...o, open: true });
  await send({ to: 'robin@example.net', subject: 'Your code is 1234 5678 ✓', text: 'Hello.\r\n.\r\nMAIL FROM:<evil@example.org>\n' });
  assert.deepEqual(m.got.said, ['MAIL FROM:<hello@example.com>', 'RCPT TO:<robin@example.net>']);
  const body = m.got[0].split('\n\n')[1].replace(/\n/g, '');
  assert.match(Buffer.from(body, 'base64').toString(), /^Hello\.\r\n\.\r\nMAIL FROM/);
  for (const to of ['a@b.c\r\nRCPT TO:<x@example.org>', 'a b@example.com', '<a@example.com>', 'nobody']) await assert.rejects(send({ to, subject: 's', text: 't' }), /can’t be used/);
  await assert.rejects(mailer({ ...o, seconds: 2 })({ to: 'robin@example.net', subject: 's', text: 't' }), (e) => /encryption/.test(e.message) && !/robin/.test(e.message), 'never a password over an open line');
  const no = await mailServer({ refuse: 'RCPT' }); t.after(() => no.server.close());
  await assert.rejects(mailer({ ...o, port: no.port, open: true })({ to: 'robin@example.net', subject: 's', text: 't' }), (e) => /550/.test(e.message) && !/robin/.test(e.message));
});

test('email: real mail is shown to nobody, and a warning is tried again until it arrives (IDN-23)', async (t) => {
  const clock = new Clock(), sent = [], { speak } = await import('../shared/seal.mjs');
  let works = false;
  const store = memory(), port = PORT + 2, { Town } = await import('./town.mjs'), town = await Town.make({ clock });
  t.after(() => town.stop());
  const me = { key: town.holderKey.key, secret: town.holderKey.secret }, p = await createProvider({ port, me, watch: town.watchers.mail, store, now: clock.now, name: 'Mail', send: async (x) => { if (!works) throw new Error('the email provider could not be used'); sent.push(x); } });
  t.after(() => p.close());
  for (const path of ['/', '/mails', '/v1/mails']) assert.equal((await fetch(`http://localhost:${port}${path}`)).status, 404, path);
  const quiet = console.error; console.error = () => {};
  const note = await speak('mail-notice', town.holders.service, town.operator, clock.now(), { to: 'robin@example.net', subject: 'Somebody asks', text: 'Look at it.' });
  const r = await fetch(`http://localhost:${port}/v1/notice`, { method: 'POST', body: JSON.stringify(note) });
  assert.equal(r.status, 200);
  await sleep(30);
  works = true; clock.go(3600);
  await p.tick(); console.error = quiet;
  assert.equal(sent.length, 1);
  assert.equal(store.get().length, 0, 'and then it is forgotten');
});

test('alerts go to a webhook, with the address from the secret file', async (t) => {
  const got = [], s = http.createServer((q, r) => { let x = ''; q.on('data', (d) => (x += d)); q.on('end', () => { got.push(JSON.parse(x)); r.end('ok'); }); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => s.close());
  mkdirSync(join(T, 'secrets')); writeFileSync(join(T, 'secrets', 'alerts.json'), JSON.stringify({ webhook: `http://127.0.0.1:${s.address().port}/x` }));
  assert.equal(sender({ alerts: { webhook: false, email: '' } }, { folder: join(T, 'secrets') }), null, 'off by default');
  await sender({ alerts: { webhook: true } }, { folder: join(T, 'secrets'), local: true })('Hello');
  assert.deepEqual(got, [{ text: 'Onewanko: Hello', content: 'Onewanko: Hello' }]);
  await assert.rejects(sender({ alerts: { webhook: true } }, { folder: join(T, 'secrets') })('Hello'), 'only over https when it is real');
});

test('the web server in front: every public part, no list of visitors, and worlds can be shown in the app', () => {
  const s = JSON.parse(readFileSync(join(root, 'online', 'online.example.json'), 'utf8'));
  s.worlds[1].page = 'lantern'; s.game.port = 5280;
  writeFileSync(join(T, 'online.json'), JSON.stringify(s));
  const out = join(T, 'web', 'Caddyfile'), make = () => spawnSync(process.execPath, ['online/caddy.mjs', out], { cwd: root, env: { ...process.env, ONLINE: join(T, 'online.json'), SECRETS: join(T, 'secrets') }, encoding: 'utf8' });
  assert.equal(make().status, 0);
  const text = readFileSync(out, 'utf8'), block = (host) => { const from = text.indexOf(`\n${host} {`); assert.ok(from >= 0, host); return text.slice(from, text.indexOf('\n}\n', from)); };
  assert.equal(text.split('{').length, text.split('}').length, 'every bracket is closed');
  for (const host of ['app', 'network', 'accounts', 'source-1', 'source-2', 'source-3', 'list', 'docs', 'play'].map((x) => x + '.example.com').concat('meadow.example.net', 'sea.example.net', 'onewanko.example.net')) assert.match(block(host), host.startsWith('docs') ? /file_server/ : /reverse_proxy 127\.0\.0\.1:\d+/);
  assert.ok(!/backup\.example|mail\.example/.test(text), 'parts that only the account service needs have no public door');
  assert.ok(!/^\s*log(?! default)/m.test(text) && /request>remote_ip delete/.test(text) && /request>uri delete/.test(text), 'no list of visits (MSG-8, ACC-22)');
  for (const w of ['meadow.example.net', 'onewanko.example.net']) assert.doesNotMatch(block(w), /frame|import quiet/i, 'MSG-3');
  assert.doesNotMatch(block('accounts.example.com'), /encode/);
  s.accounts = 'nothing'; writeFileSync(join(T, 'online.json'), JSON.stringify(s));
  const wrong = make();
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /"accounts" has to be an address/);
  assert.match(readFileSync(out, 'utf8'), /accounts\.example\.com/, 'the old file stays');
});

test('the owner’s script, with something that stands in for Docker', { skip: spawnSync('bash', ['--version']).status !== 0 }, () => {
  const bin = join(T, 'bin'), place = join(T, 'place'), log = join(T, 'docker.log'), src = join(T, 'src', 'onewanko'), p = (f) => f.replaceAll('\\', '/');
  mkdirSync(bin); mkdirSync(join(src, 'docs'), { recursive: true }); writeFileSync(join(src, 'docs', 'index.html'), 'docs');
  mkdirSync(join(src, 'code', 'online'), { recursive: true });
  const script = readFileSync(join(root, 'online', 'onewanko.sh'), 'utf8').replaceAll('\r', '');
  const pack = (v) => { for (const f of ['compose.yml', 'online.example.json']) writeFileSync(join(src, 'code', 'online', f), readFileSync(join(root, 'online', f))); writeFileSync(join(src, 'code', 'online', 'onewanko.sh'), script); writeFileSync(join(src, 'code', 'version'), v); execFileSync('tar', ['-czf', 'pack.tar.gz', 'onewanko'], { cwd: join(T, 'src') }); };
  // It writes down what it was asked. `bad` in this folder makes the new version say that it isn't well.
  writeFileSync(join(bin, 'docker'), `#!/usr/bin/env bash\necho "$*" >> "${p(log)}"\ncase "$*" in *check.mjs\\ --short*) [ "$(cat "$PLACE/code/version")" != bad ];; *"backup.mjs restore"*) mkdir -p "$PLACE/restored/data"; echo back > "$PLACE/restored/data/network.json";; esac\n`);
  writeFileSync(join(bin, 'chown'), '#!/usr/bin/env bash\nexit 0\n');
  for (const f of ['docker', 'chown']) chmodSync(join(bin, f), 0o755);
  writeFileSync(join(T, 'run.sh'), script);
  const run = (...args) => { const r = spawnSync('bash', ['-c', `export PATH="$(cygpath -u "$STUB" 2>/dev/null || echo "$STUB"):$PATH"; exec bash "$@"`, 'x', p(join(T, 'run.sh')), ...args], { encoding: 'utf8', cwd: T, env: { ...process.env, STUB: p(bin), PLACE: p(place), COMMAND: p(join(T, 'onewanko')), PAUSE: '0', TRIES: '2' } }); return { ...r, all: r.stdout + r.stderr }; };
  const version = () => readFileSync(join(place, 'code', 'version'), 'utf8'), asked = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');

  pack('one');
  let r = run('first', 'src/pack.tar.gz');
  assert.equal(r.status, 0, r.all);
  assert.ok(existsSync(join(place, 'settings', 'online.json')) && existsSync(join(place, 'docs', 'index.html')) && existsSync(join(T, 'onewanko')));
  assert.equal(run('first', 'src/pack.tar.gz').status, 1, 'only once');
  assert.match(run('start').all, /Everything runs/);
  writeFileSync(join(place, 'settings', 'online.json'), '{"mine":1}'); writeFileSync(join(place, 'data', 'network.json'), 'mine');

  pack('two');
  r = run('update', 'src/pack.tar.gz');
  assert.equal(r.status, 0, r.all); assert.equal(version(), 'two');
  assert.ok(asked().indexOf('backup.mjs make') < asked().indexOf('build -q -t onewanko-nodes:new'), 'a copy comes first');
  assert.equal(readFileSync(join(place, 'settings', 'online.json'), 'utf8'), '{"mine":1}', 'the settings stay');
  pack('bad');
  r = run('update', 'src/pack.tar.gz');
  assert.equal(r.status, 1); assert.match(r.all, /Going back/); assert.equal(version(), 'two', 'a bad version goes away by itself');
  rmSync(join(place, 'code.before'), { recursive: true }); assert.match(run('back').all, /no version before/);

  writeFileSync(join(T, 'k.recovery.json'), '{}'); writeFileSync(join(T, 'a.copy'), 'x');
  r = run('restore', 'k.recovery.json', 'a.copy');
  assert.equal(r.status, 0, r.all);
  assert.equal(readFileSync(join(place, 'data', 'network.json'), 'utf8').trim(), 'back');
  assert.ok(readdirSync(place).some((f) => f.startsWith('data.until-')), 'the data from before is kept');
  assert.ok(!existsSync(join(place, 'restored', 'from')), 'the recovery key doesn’t stay on the server');
  assert.equal(run('restore', 'k.recovery.json').status, 1);
  assert.equal(run('something').status, 1);
});

test('behind the web server: one visitor who asks far too much is slowed down, and the others aren’t (MSG-66)', async (t) => {
  const port = PORT + 3, node = await serve(port, async ({ source }) => ({ json: { source } })), before = process.env.BEHIND_PROXY;
  t.after(async () => { if (before === undefined) delete process.env.BEHIND_PROXY; else process.env.BEHIND_PROXY = before; await node.close(); });
  const agent = new http.Agent({ keepAlive: true, maxSockets: 20 }); t.after(() => agent.destroy());
  const ask = (said) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port, agent, headers: said ? { 'x-forwarded-for': said } : {} }, (r) => { let x = ''; r.on('data', (d) => (x += d)); r.on('end', () => ok([r.statusCode, x ? JSON.parse(x).source : null])); }).on('error', no));
  assert.deepEqual(await ask('203.0.113.5'), [200, '127.0.0.1'], 'without a web server in front nobody is believed');
  process.env.BEHIND_PROXY = '1';
  assert.deepEqual(await ask('198.51.100.7, 203.0.113.5'), [200, '203.0.113.5'], 'what a visitor writes before it doesn’t count');
  assert.equal((await ask('2001:db8:1:2:3:4:5:6'))[1], (await ask('2001:db8:1:2:aaaa::1'))[1], 'one home with IPv6 is one visitor');
  assert.notEqual((await ask('2001:db8:1:2::1'))[1], (await ask('2001:db8:1:3::1'))[1]);
  assert.deepEqual(await ask('nonsense'), [200, '127.0.0.1']);
  const many = (await Promise.all(Array.from({ length: 1000 }, () => ask('203.0.113.6')))).map(([s]) => s);
  assert.ok(many.filter((s) => s === 200).length >= 590 && many.filter((s) => s === 429).length > 100, `${many.filter((s) => s === 429).length} were refused`);
  assert.equal((await ask('203.0.113.7'))[0], 200);
});
