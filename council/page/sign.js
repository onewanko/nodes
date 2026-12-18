// Signing a proposal in the browser, on this computer. The key file is read here and kept only in this tab: closing it forgets the key.
// Nothing is sent anywhere. The vote is only shown, copied or saved, and the person sends it on themselves.
import { seal, short } from './app/web/parts.js';
import { keyFingerprint, lines, loadKey, newKey, saveKey, sign, strictJson, verify } from './shared/text.mjs';
import { readRecord } from './council/check.mjs';
import { showRecord } from './show.js';

const $ = (id) => document.getElementById(id), FORMAT = 'onewanko.council-key.v1';
let me = null, record = null;

function save(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const copy = async (text, said) => { try { await navigator.clipboard.writeText(text); said.textContent = 'Copied.'; } catch { said.textContent = 'Copying didn’t work here: select the text and copy it.'; } };

async function useKey(file, text) {
  const print = await keyFingerprint(file.key);
  me = { key: file.key, secret: (await loadKey(file)).secret, letters: short(print), text };
  $('my-seal').replaceChildren(seal(print, 72));
  $('my-letters').textContent = me.letters;
  $('my-key').value = me.key;
  $('no-key').hidden = true; $('has-key').hidden = false;
  ready();
}
$('key-file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const text = await f.text(), file = strictJson(text);
    if (file.format !== FORMAT || typeof file.key !== 'string' || typeof file.secret !== 'string') throw new Error();
    await useKey(file, text); $('key-said').textContent = '';
  } catch { $('key-said').textContent = 'That file isn’t a voting key.'; }
});
$('make').addEventListener('click', async () => {
  const made = await saveKey(await newKey(true)), text = `${JSON.stringify({ format: FORMAT, ...made }, null, 1)}\n`;
  await useKey(made, text);
  save(`council-key-${me.letters.replaceAll(' ', '-')}.json`, text);
  $('key-said').textContent = 'Your new key file was saved to your downloads. Move it somewhere safe and offline, and keep a second copy.';
});
$('backup').addEventListener('click', () => save(`council-key-${me.letters.replaceAll(' ', '-')}.json`, me.text));
$('copy-key').addEventListener('click', () => copy(me.key, $('key-said')));
$('forget').addEventListener('click', () => { me = null; $('no-key').hidden = false; $('has-key').hidden = true; $('key-said').textContent = 'Your key is closed. This page no longer has it.'; ready(); });

async function useRecord(text) {
  record = null; $('record').replaceChildren(); $('done').hidden = true; $('read').checked = false;
  if (!text.trim()) { $('record-said').textContent = ''; return ready(); }
  const r = await readRecord(text.trim());
  if (!r) { $('record-said').textContent = 'That isn’t a complete and correct record. Ask for the file again, unchanged.'; return ready(); }
  record = r; $('record-said').textContent = '';
  $('record').replaceChildren(await showRecord(r, null));
  ready();
}
$('record-file').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { $('record-text').value = await f.text(); await useRecord($('record-text').value); } });
$('record-text').addEventListener('input', () => void useRecord($('record-text').value));
$('read').addEventListener('change', ready);

function ready() {
  $('signing').hidden = !record;
  $('sign').disabled = !(me && record && $('read').checked);
}
$('sign').addEventListener('click', async () => {
  const text = lines('onewanko.governance.v1', record.id, me.key), signature = await sign(me.secret, text);
  if (!(await verify(me.key, signature, text))) { $('done-said').textContent = 'The signature failed its own check. Nothing was made.'; $('done').hidden = false; return; }
  const vote = `${JSON.stringify({ id: record.id, key: me.key, signature }, null, 1)}\n`;
  $('vote').value = vote;
  $('done-said').textContent = `Signed by ${me.letters}, for proposal ${record.p.number}. Send this vote to be added to the public record. After that, your seal shows “Signed” on the page of votes.`;
  $('done').hidden = false;
  $('copy-vote').onclick = () => copy(vote, $('done-said'));
  $('save-vote').onclick = () => save(`vote-${record.p.number}-${me.letters.replaceAll(' ', '-')}.json`, vote);
});
