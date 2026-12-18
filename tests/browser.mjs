// The whole network, as a player uses it: `npm run test:browser`. A second network runs beside the real one, with its own keys.
// The browser is hidden and silent.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, sleep } from './steer.mjs';
import { short } from '../app/web/parts.js';
import { fingerprint } from '../shared/text.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), B = 27000 + Math.floor(Math.random() * 300) * 20, data = mkdtempSync(join(tmpdir(), 'nodes-data-')), out = join(root, 'out');
const APP = `http://localhost:${B}/`, MEADOW = `http://127.0.0.1:${B + 11}`, SEA = `http://127.0.0.1:${B + 12}`, EMAIL = 'player@example.com';
mkdirSync(out, { recursive: true });
let browser, step = 0;
const ok = (text, extra = '') => console.log(`ok ${extra ? step + extra : ++step}  ${text}`); // RULES.md names the steps, so a step in between gets a letter
const net = spawn(process.execPath, ['start.mjs'], { cwd: root, env: { ...process.env, BASE: String(B), DATA_FOLDER: data, ONLINE: '' }, stdio: ['ignore', 'pipe', 'inherit', 'ipc'] }); // it stops when this test stops
const code = async (to = EMAIL) => (await (await fetch(`http://localhost:${B + 6}/mails?to=${to}`)).json()).map((m) => /code is (\d{4} \d{4})/.exec(m.subject)?.[1]).find(Boolean);

/** Opens the account website from the app's panel, as the player does with the button there, or with the address in a scanned picture. */
async function website(app, credential, address) {
  await app.until(() => app.has('website'), 8000, 'the link to the website');
  const site = await browser.page(address ?? (await app.eval(`document.querySelector('[data-do=website]').href`)), { context: app.context, ready: `!!document.querySelector('main[data-page]')` });
  await site.reader(credential);
  return site;
}
const pairing = (app) => app.eval(`document.querySelector('[data-do=code]').textContent`);
/** What the app keeps in this browser under a name. `change` is code that changes `value` first. */
const kept = (app, name, change = '') => app.eval(`new Promise((ok, no) => { const o = indexedDB.open('onewanko'); o.onsuccess = () => { const all = o.result.transaction('all').objectStore('all'), k = all.getAllKeys(), v = all.getAll(); v.onsuccess = async () => { const i = k.result.findIndex((x) => x.startsWith(${JSON.stringify(name)}) && !x.endsWith('authority')), value = v.result[i]; ${change}; if (${!!change}) { const t = o.result.transaction('all', 'readwrite'); t.objectStore('all').put(value, k.result[i]); t.oncomplete = () => ok(); t.onerror = no; } else ok(JSON.parse(JSON.stringify(value ?? null))); }; }; })`);
const lit = (app) => app.inFrame(MEADOW, 'document.getElementById("lit").textContent');
const name = async (app, n) => { await app.eval(`(() => { const e = document.getElementById('player'); e.value = ${JSON.stringify(n)}; e.onchange(); })()`); };
async function cross(app, world) { const card = `document.querySelector('.card[data-origin="${world}"]')`; await app.until(() => app.eval(`!!${card}`), 8000, 'the world in the list'); await app.eval(`${card}.click()`); return app.inWorld(world); }

try {
  await new Promise((yes, no) => { let o = ''; net.stdout.on('data', (d) => { o += d; if (/^ready/m.test(o)) yes(); }); net.on('exit', () => no(new Error('the network stopped'))); });
  browser = await Browser.start(B + 19);

  const one = await browser.page(APP + 'style.css', { ready: 'true' });
  await one.listen(); // before the app is there
  await one.eval(`location.href = ${JSON.stringify(APP)}`);
  await one.until(() => one.eval('!!document.body?.dataset.state').catch(() => false), 8000, 'the app opens');
  await one.shows(/Lantern Meadow/);
  assert.match(await one.text(), /Not reviewed/);
  const asked = await one.eval(`performance.getEntriesByType('resource').map((r) => r.name).join(' ')`);
  assert.ok(asked.includes(`:${B + 7}/worlds/v1/`) && !asked.includes(MEADOW) && !asked.includes(SEA));
  await one.picture(join(out, '1-start.png'));
  ok('the app shows the worlds of a list, without contacting a world');

  await name(one, 'Robin');
  await one.click('account');
  await one.click('create');
  await one.until(async () => (await one.eval('document.body.dataset.account')) === 'unprotected', 8000, 'an account');
  assert.match(await one.text(), /not protected/);
  ok('an account, without an email address, and the app says that it is not protected');

  await one.click('manage');
  const set = await website(one);
  await set.fill('job-code', await pairing(one));
  await set.click('unlock');
  await set.click('protect');
  await set.shows(/Devices/);
  ok('the first passkey, on the website of the service, after typing the code from the app');

  for (const to of ['before@example.com', EMAIL]) { // the first address, and then another one
    if (to === EMAIL) await set.click('email-change');
    await set.fill('email', to);
    await set.click('mail');
    await set.shows(/on its way/);
    await set.fill('email-code', await code(to));
    await set.click('email-set');
    await set.until(async () => (await set.text()).includes(`Use ${to} to get`), 8000, 'the question about ' + to);
    await set.click('approve');
    await set.until(async () => (await set.text()).includes(`${to}, checked by Local mailbox`), 8000, to);
  }
  await set.click('printed');
  await set.shows(/Your printed key/);
  const printed = await set.eval(`document.querySelector('[data-do=key]').textContent`);
  await set.click('saved');
  await set.click('printed-use');
  await set.click('approve');
  await set.shows(/You have one/);
  await set.picture(join(out, '2-website.png'));
  await one.click('stop-job');
  await one.until(async () => (await one.eval('document.body.dataset.account')) === 'protected', 8000, 'the app knows that the account is protected');
  ok('an email address, another one instead, and a printed key, each approved with the passkey');

  await one.click('close');
  await cross(one, MEADOW);
  await one.inFrame(MEADOW, 'Promise.all([0, 1, 2].map((i) => window.meadow.light(i)))');
  await sleep(400);
  await one.picture(join(out, '3-meadow.png'));
  await one.click('exit');
  await one.shows(/The meadow remembers your 3 stones/);
  await cross(one, MEADOW);
  assert.match(await lit(one), /^3 of/);
  ok('into a world with the account, and the world remembers the player');

  // "Your keys": the same seal as on the website, and no secret and no account number anywhere.
  const state = await kept(one, 'service '), print = await fingerprint(Buffer.from(state.device.key, 'base64url'));
  await one.click('account');
  await one.click('keys');
  await one.shows(/Your keys/);
  await one.eval(`document.querySelector('[data-do=details]').open = true`);
  const keys = await one.text();
  assert.equal(await one.eval(`document.querySelector('[data-do=print]').textContent`), short(print));
  assert.ok(keys.includes(state.device.key) && keys.includes(state.worlds[MEADOW].key) && keys.includes(print) && /Permission 1, from .* until/.test(keys) && new RegExp(`For ${new URL(MEADOW).host} until \\d\\d:`).test(keys));
  assert.ok(!keys.includes(state.account) && /so it is never shown/.test(keys), 'IDN-10');
  await set.until(async () => (await set.text()).includes(short(print)), 5000, 'the website shows the same letters for this device');
  ok('“Your keys” shows the public keys, who runs the service and until when, and never the number of the account', 'a');

  await one.click('check');
  await one.click('try');
  await one.shows(/No\. The browser refused 4 times: both ways, for both keys/);
  await one.shows(/made a key to throw away, which may be copied\. That one came out at once/);
  await one.fill('words', 'Lantern, twelve stones');
  await one.click('sign');
  await one.shows(/It fits\. The key of this device signed “Lantern, twelve stones”/);
  await one.until(() => one.eval(`document.querySelector('[data-do=changed]').value`).then((v) => v === 'Lantern, twelve stonea'), 5000, 'one letter is different');
  const fits = () => one.eval(`document.querySelector('[data-do=fits]').textContent`);
  assert.match(await fits(), /^It doesn’t fit/);
  await one.fill('changed', 'Lantern, twelve stones');
  await one.until(async () => /^It fits/.test(await fits()), 5000, 'the right words fit again');
  await one.picture(join(out, '6-check.png'));
  ok('the private key can’t be copied out, and a signature fits only the words that were signed', 'b');

  // The list against what the browser itself saw: every request and every message, the same number of times.
  const type = (t) => /"type":"([a-z-]+)"/.exec(t)?.[1] ?? '', line = (e) => `${e.how === 'page' || e.how === 'box' ? 'GET' : e.how} ${e.address} ${e.how === 'message' ? type(e.text) : ''}`;
  const count = (list) => { const n = {}; for (const e of list) n[line(e)] = (n[line(e)] ?? 0) + (e.times ?? 1); return Object.entries(n).sort().map((x) => x.join(' × ')); };
  const own = (e) => e.address.startsWith('blob:') || (e.how === 'GET' && e.address.startsWith(APP) && !e.address.endsWith('/frame')) || e.how === 'OPTIONS';
  let written = [], real = [];
  await one.until(async () => { written = count((await kept(one, 'sent')).filter((e) => e.how !== 'to page')); real = count(one.left.filter((e) => !own(e))); return JSON.stringify(written) === JSON.stringify(real); }, 12000, 'the list is complete').catch((e) => { throw new Error(`${e.message}\nonly in the list: ${written.filter((x) => !real.includes(x)).join('; ')}\nonly in the browser: ${real.filter((x) => !written.includes(x)).join('; ')}`); });
  for (const what of ['/v1/create', '/v1/confirm', '/v1/open', '/v1/news', '/v1/authority', '/bridge.json', '/worlds/v1/index.json', 'passport', 'arrive', '/frame']) assert.ok(written.some((l) => l.includes(what)), what);
  const list = JSON.stringify(await kept(one, 'sent')), secrets = new Set(one.left.flatMap((e) => [...e.text.matchAll(/\\?"(?:number|request|crossing|ticket|confirmation)\\?":\\?"([\w.-]+)/g)].map((m) => m[1])));
  assert.ok(secrets.size > 8);
  for (const s of secrets) assert.ok(!list.includes(s), 'a secret is in the list');
  await one.shows(/Asked to confirm you for one world/);
  await one.click('clear');
  await one.until(async () => (await kept(one, 'sent')).every((e) => /ping|"hidden|number|result|authority/.test(e.text + e.address)), 5000, 'the list is empty');
  await one.click('close');
  ok(`the list of what left this device is the same as what the browser saw (${real.length} kinds), without one secret in it`, 'c');

  // Another device of the same player. The picture on the first one opens the app on the second one.
  await one.click('account');
  await one.click('another');
  const invitation = await one.scan();
  assert.equal(invitation, `${APP}#add=${await one.eval(`import('/config.js').then((c) => c.SERVICE.service)`)}`);
  const other = await browser.page(invitation.replace(/.$/, (c) => (c === 'A' ? 'E' : 'A')));
  await other.shows(/another account service/);
  assert.ok(!(await other.has('add')));
  const two = await browser.page(invitation);
  await two.shows(/Do you want this device to use the account/);
  assert.equal(await two.eval('location.href'), APP);
  assert.equal(await two.eval('document.body.dataset.account'), 'none', 'a link alone asks for nothing');
  await name(two, 'Robin');
  await two.click('add');
  // The picture on the second one opens the page for exactly this request, with the code that no server sees.
  const address = await two.scan(), theCode = await pairing(two);
  assert.match(address, new RegExp(`^http://localhost:${B + 4}/job/[\\w-]{43}#${theCode}$`));
  await two.picture(join(out, '7-scan.png'));
  const [passkey] = await set.passkeys(), wrong = await website(two, passkey, address.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')));
  await wrong.shows(/Something is wrong with that picture/);
  assert.ok(!(await wrong.has('add')));
  // Without a camera: the code, typed on the website by the first device, finds the same page.
  await one.click('type-code');
  const typing = await website(one, passkey);
  await typing.click('unlock');
  await typing.fill('new-code', 'AAAA-AAAA');
  await typing.click('find');
  await typing.shows(/No new device shows that code/);
  await typing.fill('new-code', theCode.toLowerCase());
  await typing.click('find');
  await typing.shows(/Add a new device to your account\?/);
  assert.equal(await typing.eval('location.href'), address.split('#')[0]);
  await one.click('stop-job');
  await one.click('close');
  const add = await website(two, (await typing.passkeys())[0], address), seen = await add.text();
  assert.ok(seen.includes(theCode) && seen.includes('“Edge on Windows”, as it calls itself') && /Only go on if you see this code on your own new device right now\./.test(seen) && /Then stop\. They want your account/.test(seen) && /It works until \d\d:\d\d/.test(seen));
  assert.ok(!(await add.eval('location.hash')));
  assert.ok(await add.eval(`document.querySelector('[data-do=add]').disabled`), 'not before the player compared the code');
  await add.picture(join(out, '8-approve.png'));
  await add.click('same');
  await add.click('add');
  await add.shows(/is in your account now/);
  await two.until(async () => (await two.eval('document.body.dataset.account')) === 'protected', 15000, 'the second device is in');
  await two.click('close');
  await cross(two, MEADOW);
  assert.match(await lit(two), /^3 of/);
  await one.until(async () => /on another device now/.test(await one.text()), 8000, 'the first device hears that the player is elsewhere');
  ok('a second device, with the two pictures to scan and after comparing the code. The first visit ends because the player is elsewhere');

  // A guest, in another browser.
  const guest = await browser.page(APP);
  await name(guest, 'Sam');
  await cross(guest, MEADOW);
  assert.match(await lit(guest), /^0 of/);
  await guest.bridge(MEADOW, SEA);
  await guest.inWorld(SEA);
  await sleep(2500);
  await guest.picture(join(out, '4-sea.png'));
  ok('a guest walks in without anything, and crosses a bridge to the second world');

  // Somebody else asks for a code and starts a recovery. The player's own device hears about it, and stops it.
  await one.click('account');
  await one.click('manage');
  const mine = await website(one, (await add.passkeys())[0]);
  await mine.click('unlock');
  await mine.until(() => mine.has('check'), 8000, 'the settings');
  await mine.click('check');
  await mine.click('approve');
  await mine.shows(/Two codes, 3 days apart/);
  await one.click('stop-job');
  await one.click('close');
  const thief = await browser.page(APP);
  await thief.click('account');
  await thief.click('recover');
  const theirs = await website(thief);
  await theirs.fill('email', EMAIL);
  await theirs.click('recover');
  await theirs.shows(/Type the first code/);
  await sleep(500);
  await theirs.fill('code', await code());
  await theirs.click('code-first');
  await theirs.shows(/Now you wait/);
  await thief.shows(/Your account comes back after/);
  await one.eval('location.reload()');
  await one.shows(/Somebody is getting your account back on another device/, 15000);
  await one.click('pause');
  await one.shows(/Paused\. It can go on from/);
  await one.click('stop-recovery');
  const stop = await website(one, (await mine.passkeys())[0]);
  await stop.click('unlock');
  await stop.click('stop');
  await stop.click('approve');
  await thief.until(async () => !/Your account comes back/.test(await thief.text()), 15000, 'the recovery of the other one is over');
  assert.equal(await thief.eval('document.body.dataset.account'), 'none');
  ok('a recovery by somebody else is shown on the old device, which pauses it and stops it');

  // Everything is lost: the printed key.
  const three = await browser.page(APP);
  await three.click('account');
  await three.click('recover');
  const back = await website(three);
  await back.fill('printed-key', printed);
  await back.click('printed-recover');
  await back.until(() => back.has('saved'), 8000, 'the new printed key');
  assert.notEqual(await back.eval(`document.querySelector('[data-do=key]').textContent`), printed);
  await back.click('saved');
  await back.click('printed-finish');
  await back.shows(/All earlier devices were removed/);
  await three.until(async () => (await three.eval('document.body.dataset.account')) === 'protected', 15000, 'the account is back');
  await three.click('close');
  await name(three, 'Robin');
  await cross(three, MEADOW);
  assert.match(await lit(three), /^3 of/);
  ok('the printed key brings the account back on a new device, with its progress');
  await two.until(async () => (await two.state()) !== 'in', 8000, 'the removed device is out of the world');
  await two.click('retry');
  await two.shows(/Go into Lantern Meadow as a guest\?/);
  await two.picture(join(out, '5-removed.png'));
  await sleep(700);
  await two.click('yes');
  await two.inWorld(MEADOW);
  assert.match(await lit(two), /^0 of/);
  ok('a removed device can’t use the account any more, and the app asks before it goes on as a guest');

  // A device without a camera: the code of the new device, typed on the website, finds the same page. Here on the small screen of a phone.
  await three.click('account');
  await three.click('another');
  await three.shows(/Choose “Add this device” there/);
  const four = await browser.page(APP);
  await browser.call('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 2, mobile: true }, four.session);
  await four.click('account');
  await four.click('add');
  const small = await four.scan();
  assert.ok(small.endsWith('#' + (await pairing(four))), 'the picture can be read on a phone too');
  await three.click('type-code');
  const early = await website(three, (await back.passkeys())[0]);
  await early.click('unlock');
  await early.shows(/This device is new itself/);
  await three.click('stop-job');
  ok('the pictures can be read on a small screen, and a device that is new itself can’t let others in with a code', 'a');

  // Links into the app from outside. They ask, and nothing more.
  const linked = await browser.page(`${APP}#to=${MEADOW}&from=${SEA}&more=x`);
  await linked.is('asking');
  const question = await linked.text();
  assert.ok(/A link to Lantern Meadow/.test(question) && question.includes('The link says you come from') && question.includes(SEA) && /Nothing has been sent there yet/.test(question));
  const quiet = async () => assert.ok(!(await linked.eval(`performance.getEntriesByType('resource').map((r) => r.name).join(' ')`)).includes(MEADOW) && !JSON.stringify((await kept(linked, 'sent')) ?? []).includes(MEADOW), 'the world heard something before the player chose');
  await quiet();
  assert.equal(await linked.eval('location.href'), APP);
  await linked.press('no', 600);
  await linked.is('start');
  assert.equal(await linked.eval(`document.querySelector('[data-do=address]').value`), MEADOW);
  await quiet();
  for (const bad of ['to=javascript:alert(1)', `to=${MEADOW}/path`, 'to=', `from=${SEA}`, 'to=https://user@a.example', 'add=abc', 'anything']) {
    await linked.eval(`location.hash = ${JSON.stringify(bad)}`);
    await linked.until(async () => (await linked.eval('location.hash')) === '', 3000, 'the address is clean again after ' + bad);
    assert.equal(await linked.state(), 'start', bad);
    assert.ok(!(await linked.eval(`document.getElementById('panel').checkVisibility()`)), bad);
  }
  await linked.eval(`location.hash = 'to=${encodeURIComponent(MEADOW)}&from=<b>x</b>'`);
  await linked.is('asking');
  assert.ok(!/come from/.test(await linked.text()));
  await linked.press('yes', 600);
  await linked.shows(/Enter Lantern Meadow\?/);
  assert.equal(await linked.world(), '');
  await linked.inWorld(MEADOW);
  ok('a link with a world in it fills in the address and asks first. Anything else in a link is ignored', 'b');

  await linked.click('exit');
  // Leaving the account on this device also takes away the list, because it says where the player went.
  await linked.click('account');
  await linked.click('create');
  await linked.until(async () => (await linked.eval('document.body.dataset.account')) === 'unprotected', 8000, 'an account');
  const went = async () => JSON.stringify(await kept(linked, 'sent')).includes(MEADOW);
  assert.ok(await went());
  await linked.eval(`document.querySelector('[data-do=leave]').open = true`);
  await linked.click('forget');
  await linked.until(async () => !(await went()) && (await linked.eval('document.body.dataset.account')) === 'none', 8000, 'nothing is left of where the player went');

  // The test about the private key has to be able to fail: a key that may be copied is put in its place.
  await kept(linked, 'service ', `{ const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); value.device = { key: value.device.key, secret: pair.privateKey }; }`);
  await linked.eval('location.reload()');
  await linked.until(() => linked.eval('!!document.body?.dataset.state').catch(() => false), 8000, 'the app again');
  await linked.click('account');
  await linked.click('keys');
  await linked.click('check');
  await linked.click('try');
  await linked.shows(/Yes! A key came out\. Don’t trust this app/);
  await linked.click('sign');
  await linked.shows(/Something is wrong with this app/);
  ok('a key that can be copied, or that signs wrongly, is noticed. Leaving the account also empties the list', 'c');

  // Lists belong to the player, and the network works without them.
  const free = await browser.page(APP);
  await name(free, 'Alex');
  await free.click('lists');
  await free.click('remove-list');
  await free.shows(/You use no list/);
  await free.click('close');
  await free.type(MEADOW);
  await free.press('go');
  await free.inWorld(MEADOW);
  await free.click('exit');
  await free.click('lists');

  await free.eval(`document.querySelector('[data-do=list-address]').value = 'http://localhost:${B + 7}'`);
  await free.click('meet');
  await free.shows(/Its key has the fingerprint/);
  await free.click('add-list');
  await free.until(() => free.eval(`!!document.querySelector('.card[data-origin="${SEA}"]')`), 8000, 'the worlds of the list are back');
  ok('without any list a world still opens by its address, and a list is added after its key was shown');

  // Blocking (SEC-21).
  await guest.front();
  await guest.click('about');
  await sleep(1000);
  await guest.click('block');
  await guest.until(async () => (await guest.state()) === 'start', 8000, 'out of the blocked world');
  assert.ok(!(await guest.eval(`!!document.querySelector('.card[data-origin="${SEA}"]')`)));
  await guest.type(SEA);
  await guest.press('go');
  await guest.shows(/You blocked this world/);
  await guest.eval(`location.hash = 'to=${SEA}'`);
  await guest.until(async () => (await guest.eval('location.hash')) === '', 3000, 'the link is read');
  await sleep(500);
  assert.notEqual(await guest.state(), 'asking', 'a blocked world is not offered by a link either');
  ok('a blocked world is gone from the lists, can’t be entered, and isn’t offered by a link');
  console.log('\nall steps passed');
} catch (e) {
  console.error(`\nFAILED after step ${step}: ${e.stack}`);
  process.exitCode = 1;
  for (const [i, s] of [...(browser?.sessions ?? [])].entries()) if (s[1].type === 'page') await browser.call('Page.captureScreenshot', { format: 'png' }, s[0]).then(async ({ data: d }) => (await import('node:fs')).writeFileSync(join(out, `failed-${i}.png`), Buffer.from(d, 'base64'))).catch(() => {});
} finally {
  await browser?.kill();
  net.kill();
  await sleep(700);
  await rm(data, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
}
