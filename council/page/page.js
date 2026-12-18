// The public page of the votes. It reads records.json beside it and checks every record and signature here, in the visitor's browser.
import { seal } from './app/web/parts.js';
import { isKey, keyFingerprint } from './shared/text.mjs';
import { history, readRecord } from './council/check.mjs';
import { date } from './council/words.mjs';
import { showRecord } from './show.js';

const $ = (id) => document.getElementById(id);
const founder = $('founder');
founder.value = localStorage.getItem('founder') ?? '';
let raw = [];

async function draw() {
  const key = founder.value.trim(), known = key && (await isKey(key));
  localStorage.setItem('founder', known ? key : '');
  $('founder-seal').replaceChildren(...(known ? [seal(await keyFingerprint(key), 40)] : []));
  const read = (await Promise.all(raw.map(readRecord))), records = read.filter(Boolean).sort((a, b) => a.p.number - b.p.number);
  const broken = read.length - records.length;
  const h = known ? await history(raw, { founder: key, now: Math.floor(Date.now() / 1000) }) : null;
  const byId = new Map(records.map((r) => [r.id, r])), chain = new Set();
  for (let r = h?.trusted; r; r = byId.get(r.p.previous)) chain.add(r.id);
  const state = (r) => !h ? '' : chain.has(r.id) ? 'Counts' : h.freeze?.id === r.id ? 'Alarm in force' : h.rejected.has(r.id) ? 'Doesn’t count' : 'Waiting';
  $('now').textContent = !records.length ? 'No proposals yet.'
    : !known ? 'Paste the founder’s key above to see which proposals count. Every signature is already checked.'
    : `${h.trusted ? `The rules now are edition ${h.trusted.p.version}, from proposal ${h.trusted.p.number}, counting since ${date(h.trusted.p.effective)}.` : 'Nothing counts yet: the handover is still missing or waiting.'}`
      + (h.freeze ? ' An alarm is in force: no new approvals until a recovery.' : '') + (h.conflict ? ' Two proposals compete: stay on the last one that counts until people sort it out.' : '')
      + (broken ? ` ${broken} record${broken > 1 ? 's are' : ' is'} broken and left out.` : '');
  $('records').replaceChildren(...(await Promise.all(records.slice().reverse().map((r) => showRecord(r, records.find((x) => x.id === r.p.previous)?.p ?? null, state(r))))));
}

founder.addEventListener('input', () => void draw());
try { raw = await (await fetch('records.json', { cache: 'no-store' })).json(); } catch { $('now').textContent = 'The records couldn’t be read.'; }
await draw();
