// The voting tool of the council and the recovery holders (chapter 08, GOV-21 to GOV-31). Type `node council/vote.mjs` to see what it does.
// A vote is a signature on the exact text of a proposal. It is made here, on this computer: the private key stays in its own
// file, is never shown and is never sent anywhere. Only the public key and the signature leave.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { Problem, serve } from '../shared/serve.mjs';
import { keyFingerprint, lines, loadKey, newKey, saveKey, sign, strictJson, verify } from '../shared/text.mjs';
import { readRecord } from './check.mjs';
import { describe, people, ROLES } from './words.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), FORMAT = 'onewanko.council-key.v1';
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
/** The same twelve letters as the seal in the pages (app/web/parts.js). */
const letters = (print) => { const b = Buffer.from(print, 'base64url'); return [0, 4, 8].map((i) => [0, 1, 2, 3].map((k) => LETTERS[b[i + k] % LETTERS.length]).join('')).join(' '); };
const say = (...t) => console.log(...t);
const fail = (why) => { console.error(why); process.exit(1); };
const json = (file) => { try { return strictJson(readFileSync(file, 'utf8')); } catch { fail(`${file} isn't a readable JSON file.`); } };
const vote = (id, key) => lines('onewanko.governance.v1', id, key);

async function openKeyFile(file) {
  const f = json(file);
  if (f.format !== FORMAT || typeof f.key !== 'string' || typeof f.secret !== 'string') fail(`${file} isn't a voting key.`);
  return { key: f.key, ...(await loadKey(f)) };
}
async function openRecord(file) {
  const raw = readFileSync(file, 'utf8'), r = await readRecord(raw);
  if (!r) fail(`${file} isn't a complete and correct record of the council (GOV-29).`);
  return { r, raw: strictJson(raw) };
}
async function show(r, before) {
  for (const [label, text] of describe(r.p)) say(`${label.padEnd(26)} ${text}`);
  say(`${'Fingerprint of the text'.padEnd(26)} ${r.id}`);
  say('\nWho appears in it:');
  for (const s of people(r.p, before)) say(`  ${r.votes.has(s.key) ? 'signed ' : 'not yet'}  ${letters(await keyFingerprint(s.key))}  ${s.seat} (${ROLES[s.role] ?? s.role}, ${s.where})`);
  const others = [...r.votes].filter((k) => !people(r.p, before).some((s) => s.key === k));
  for (const k of others) say(`  signed   ${letters(await keyFingerprint(k))}  a key that isn't in the rosters (the founder's key before the handover?)`);
}

const HELP = `The voting tool of the council.

  node council/vote.mjs key <new key file>          Makes your voting key. Keep the file offline, with a second copy.
  node council/vote.mjs me <key file>               Shows your public key and its twelve letters.
  node council/vote.mjs read <record> [before]      Shows a proposal in plain words, and who has signed.
  node council/vote.mjs sign <key file> <record>    Shows the proposal, asks you, and writes your vote to a file.
  node council/vote.mjs add <record> <vote>...      Adds votes to a record, after checking each one.
  node council/vote.mjs page <records folder>       Opens the pages on this computer: the votes, and signing in a browser.
  node council/vote.mjs publish <records> <folder>  Makes the public page of the votes, for any web host.

A record is one JSON file { id, text, votes } (GOV-29). The text is never changed: any change makes a new proposal.`;

const [command, ...args] = process.argv.slice(2);

if (command === 'key') {
  const [file] = args;
  if (!file) fail('Say where the new key file goes.');
  if (existsSync(file)) fail(`${file} already exists. A voting key is never overwritten.`);
  const made = await saveKey(await newKey(true));
  writeFileSync(file, `${JSON.stringify({ format: FORMAT, ...made }, null, 1)}\n`, { flag: 'wx', mode: 0o600 });
  say(`Your voting key is in ${file}. Only you have it.`);
  say(`\nYour public key (send this to be put on the roster):\n${made.key}`);
  say(`\nIts twelve letters: ${letters(await keyFingerprint(made.key))}`);
  say('\nKeep the file on a computer or stick that is offline, and keep a second copy in another safe place (GOV-21). Never send the file itself.');
} else if (command === 'me') {
  const k = await openKeyFile(args[0] ?? fail('Say which key file.'));
  say(`Your public key:\n${k.key}\n\nIts twelve letters: ${letters(await keyFingerprint(k.key))}`);
} else if (command === 'read') {
  const { r } = await openRecord(args[0] ?? fail('Say which record.'));
  await show(r, args[1] ? (await openRecord(args[1])).r.p : null);
} else if (command === 'sign') {
  const [keyFile, recordFile, out] = args;
  if (!keyFile || !recordFile) fail('Say which key file and which record.');
  const k = await openKeyFile(keyFile), { r } = await openRecord(recordFile);
  await show(r, null);
  const mine = letters(await keyFingerprint(k.key));
  say(`\nYou sign as ${mine}. Your signature says that you agree with exactly this text, and nothing else.`);
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const yes = (await ask.question('Type yes to sign: ')).trim().toLowerCase() === 'yes';
  ask.close();
  if (!yes) fail('Not signed. Nothing was written.');
  const v = { key: k.key, signature: await sign(k.secret, vote(r.id, k.key)) };
  if (!(await verify(v.key, v.signature, vote(r.id, k.key)))) fail('The signature failed its own check. Nothing was written.');
  const file = out ?? `vote-${r.p.number}-${mine.replaceAll(' ', '-')}.json`;
  if (existsSync(file)) fail(`${file} already exists.`);
  writeFileSync(file, `${JSON.stringify({ id: r.id, ...v }, null, 1)}\n`, { flag: 'wx' });
  say(`\nSigned. Your vote is in ${file}. It holds only your public key and the signature: send it to be added to the public record.`);
} else if (command === 'add') {
  const [recordFile, ...votes] = args;
  const { r, raw } = await openRecord(recordFile ?? fail('Say which record.'));
  let added = 0;
  for (const file of votes) {
    const v = json(file);
    if (v.id !== r.id) { say(`${file}: a vote for another proposal. Left out.`); continue; }
    if (!(await verify(v.key, v.signature, vote(r.id, v.key)))) { say(`${file}: the signature isn't right. Left out.`); continue; }
    if (raw.votes.some((x) => x.key === v.key)) { say(`${file}: this key has already signed.`); continue; }
    if (raw.votes.length >= 32) fail('A record holds at most 32 votes (GOV-29).');
    raw.votes.push({ key: v.key, signature: v.signature }); added++;
    say(`${file}: added, signed by ${letters(await keyFingerprint(v.key))}.`);
  }
  if (added) writeFileSync(recordFile, `${JSON.stringify(raw, null, 1)}\n`);
} else if (command === 'page' || command === 'publish') {
  const [folder, out] = args;
  if (!folder || !existsSync(folder)) fail('Say which folder holds the records.');
  const records = async () => (await Promise.all(readdirSync(folder).filter((f) => f.endsWith('.json')).map(async (f) => strictJson(await readFile(join(folder, f), 'utf8')))));
  // The pages and the code they run in the browser, at the same places as in this folder.
  const FILES = { 'index.html': 'council/page/index.html', 'sign.html': 'council/page/sign.html', 'page.js': 'council/page/page.js', 'sign.js': 'council/page/sign.js', 'style.css': 'council/page/style.css', 'show.js': 'council/page/show.js',
    'council/check.mjs': 'council/check.mjs', 'council/words.mjs': 'council/words.mjs', 'shared/text.mjs': 'shared/text.mjs', 'shared/strict.mjs': 'shared/strict.mjs', 'app/web/parts.js': 'app/web/parts.js' };
  const TYPE = (f) => (f.endsWith('.html') ? 'text/html; charset=utf-8' : f.endsWith('.css') ? 'text/css' : 'text/javascript');
  if (command === 'publish') {
    if (!out) fail('Say which folder the public page goes to.');
    mkdirSync(out, { recursive: true });
    // Signing never happens on a public page: there, someone else could change the code. It stays on your own computer.
    for (const [to, from] of Object.entries(FILES)) if (!to.startsWith('sign.')) { mkdirSync(dirname(join(out, to)), { recursive: true }); cpSync(join(ROOT, from), join(out, to)); }
    writeFileSync(join(out, 'records.json'), JSON.stringify(await records()));
    say(`The public page is in ${resolve(out)}. Put that folder on any web host. Every visitor's browser checks every signature itself.`);
  } else {
    const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    let port = Number(process.env.PORT ?? 0);
    const node = await serve(port, async ({ method, path, headers }) => {
      // Only this page itself may ask. Another name for this computer, or another website, gets nothing.
      if (method !== 'GET' || headers.host !== 'localhost:' + port) throw new Problem(404, { error: 'path' });
      if (path === '/records.json') return { json: await records() };
      const name = path === '/' ? 'index.html' : path.slice(1);
      if (!Object.hasOwn(FILES, name)) throw new Problem(404, { error: 'path' });
      return { type: TYPE(name), text: await readFile(join(ROOT, FILES[name]), 'utf8'), headers: { 'content-security-policy': CSP } };
    });
    port = node.server.address().port;
    say(`The votes: http://localhost:${port}/\nSigning in a browser: http://localhost:${port}/sign.html\nOnly this computer can open them. Stop with Ctrl+C.`);
  }
} else say(HELP);
