// The one file with every public address: `online/online.json`. Without it the network is the test on one computer, as always.
// ONLINE=<file> takes another file, and an empty ONLINE none at all.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAddress, isKeyText, isObject } from '../shared/text.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
export const PATH = process.env.ONLINE ?? join(root, 'online', 'online.json');
/** Passwords and secret addresses, each in a file of its own. Never in the settings, and never in Git. */
export const SECRETS = process.env.SECRETS ?? join(root, 'online', 'secrets');
/** Games that are not in this folder: a folder for each world, named in `page`. And the website with the documentation. */
export const WORLDS = process.env.WORLDS ?? join(root, 'online', 'worlds');

export const PILOT = 'This is a test. One person runs the account service, its backup, its three sources and its three key holders, so nobody independent watches over it yet. Use it only for accounts that you can lose.';

/**
 * The part of a name that somebody can own: `example.com`. There is no complete list of endings without a package, so this knows the
 * common ones (`co.uk`, `com.br`) by their form. It is used to stop a mistake, not as a lock.
 */
export function siteOf(address) {
  const parts = new URL(address).hostname.split('.'), short = parts.length > 2 && parts.at(-1).length === 2 && /^(?:[a-z]{2,3}|gob|gouv|govt|asso|info|shop)$/.test(parts.at(-2));
  return parts.slice(short ? -3 : -2).join('.');
}
const text = (v, from, to) => typeof v === 'string' && [...v].length >= from && [...v].length <= to;

/** Everything that is wrong with the settings, in plain words. An empty list is good. */
export function problems(s, { secrets = SECRETS, worlds = WORLDS } = {}) {
  if (!isObject(s)) return ['The file has to be one object, from { to }.'];
  const out = [], real = (v) => isAddress(v) && /\.[a-z][a-z0-9-]*$/.test(new URL(v).hostname), need = (v, name) => { if (!real(v)) out.push(`"${name}" has to be an address like https://${name.replace(/\W.*/, '')}.example.com, without a slash at the end.`); return real(v); };
  const all = [];
  const one = (v, name) => { if (need(v, name)) { if (all.some(([x]) => x === v)) out.push(`"${name}" has the same address as "${all.find(([x]) => x === v)[1]}". Every part needs its own (WLD-8).`); all.push([v, name]); } };
  one(s.app, 'app'); one(s.network, 'network'); one(s.accounts, 'accounts'); one(s.backup, 'backup');
  if (s.docs) one(s.docs, 'docs');
  if (!Array.isArray(s.sources) || s.sources.length !== 3) out.push('"sources" needs exactly three addresses (ACC-29).'); else s.sources.forEach((v, i) => one(v, `source-${i + 1}`));
  if (!isObject(s.list) || !text(s.list.name, 1, 40)) out.push('"list" needs an address and a name.'); else one(s.list.address, 'list');
  if (!isObject(s.mail) || !text(s.mail.name, 1, 40)) out.push('"mail" needs an address and a name.'); else one(s.mail.address, 'mail');
  if (!text(s.runBy, 1, 80)) out.push('"runBy" has to say who runs this. Visitors read it (GOV-11).');
  if (!Array.isArray(s.worlds) || s.worlds.length > 8) out.push('"worlds" is a list of at most 8 worlds.');
  else s.worlds.forEach((w, i) => {
    const name = `world-${i + 1}`;
    if (!isObject(w) || !text(w.name, 1, 40) || !text(w.about ?? '', 0, 160) || !Number.isInteger(w.max) || w.max < 1) return out.push(`World ${i + 1} needs "address", "name", "about" and "max".`);
    one(w.address, name);
    if (w.perAddress !== undefined && !(Number.isInteger(w.perAddress) && w.perAddress > 0)) out.push(`"perAddress" of "${w.name}" is how many guests may come from one address, 1 or more.`);
    if (!pageOf(w, worlds)) out.push(`The game of "${w.name}" isn't there: "page" is the name of a folder in world/ or in the folder for worlds, with an index.html in it.`);
  });
  if (s.bridges !== undefined && (!Array.isArray(s.bridges) || s.bridges.length > 12 || !s.bridges.every((b) => isObject(b) && isAddress(b.to) && text(b.name, 1, 40) && /^#[0-9a-f]{6}$/i.test(b.color ?? '#8fe0b0')))) out.push('"bridges" is a list of at most 12 worlds elsewhere, each with "to", "name" and a "color" like "#8fe0b0".');
  if (s.game) { if (!isObject(s.game)) out.push('"game" needs "address" and "visitors".'); else { one(s.game.address, 'game'); one(s.game.visitors, 'visitors'); for (const p of ['port', 'visitorsPort']) if (s.game[p] !== undefined && !(Number.isInteger(s.game[p]) && s.game[p] > 1023 && s.game[p] < 65536)) out.push(`"game.${p}" is a number from 1024 to 65535.`); } }
  if (isAddress(s.app)) {
    // A browser keeps two names of one owner less apart than two different ones. The app and the games may not share one.
    const shown = [...(Array.isArray(s.worlds) ? s.worlds.map((w) => [w?.address, w?.name]) : []), ...(s.game ? [[s.game?.visitors, 'the visitors’ address of the game']] : [])];
    for (const [address, name] of shown) for (const [mine, what] of [[s.app, 'the app'], ...(isAddress(s.game?.address) ? [[s.game.address, 'the game itself']] : [])])
      if (isAddress(address) && siteOf(address) === siteOf(mine)) out.push(`"${name}" and ${what} are both at ${siteOf(mine)}. Worlds need a second domain: another name in front is not enough (SEC-33).`);
  }
  if (s.here !== undefined && (!Array.isArray(s.here) || !s.here.every((x) => typeof x === 'string' && /^[a-z]+(-\d)?$/.test(x)))) out.push('"here" is a list of parts, for example ["backup"].');
  if (s.email && !existsSync(join(secrets, 'mail.json'))) out.push('Email is on, but the file mail.json with the details of the email provider is missing in the folder for secrets.');
  if (s.alerts?.webhook && !existsSync(join(secrets, 'alerts.json'))) out.push('The webhook is on, but the file alerts.json with its address is missing in the folder for secrets.');
  if (s.alerts?.email && (!s.email || !/^[^\s@<>]+@[^\s@<>]+$/.test(s.alerts.email))) out.push('Alerts by email need "email": true and a right address.');
  if (s.certificates !== undefined && !/^[^\s@<>{}]+@[^\s@<>{}]+$/.test(s.certificates)) out.push('"certificates" is an email address, or leave it away.');
  if (s.backups?.holders !== undefined && !(Array.isArray(s.backups.holders) && s.backups.holders.length === 3 && s.backups.holders.every(isKeyText))) out.push('"backups.holders" needs three lines, one from each key holder.');
  if (s.backups?.key && !isKeyText(s.backups.key)) out.push('"backups.key" isn’t whole. Copy the line again that `node online/backup.mjs key` showed.');
  if (s.backups && !(Number.isInteger(s.backups.hour) && s.backups.hour >= 0 && s.backups.hour < 24)) out.push('"backups.hour" is an hour from 0 to 23.');
  return out;
}
/** The folder of a world's game, or null. */
export function pageOf(w, worlds = WORLDS) {
  if (typeof w.page !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(w.page)) return null;
  return [join(root, 'world', w.page), join(worlds, w.page)].find((f) => existsSync(join(f, 'index.html'))) ?? null;
}

/** The settings, or null for the test on one computer. Throws with everything that is wrong, so that it can be put right at once. */
export function readOnline(path = PATH) {
  if (!path || !existsSync(path)) return null;
  let s;
  try { s = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { throw new Error(`The settings can't be read. Often a comma or a quote is missing.\n  ${e.message}`); }
  // The starter checks for everybody. A single node may not even see the folder with secrets (see `fence` in start.mjs).
  const wrong = process.env.ONLINE_CHECKED === '1' ? [] : problems(s);
  if (wrong.length) throw new Error('The settings are not right yet:\n' + wrong.map((w) => '  - ' + w).join('\n'));
  return s;
}
