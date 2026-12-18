// Checks that somebody can read a mailbox, and nothing more (IDN-8, ACC-37). With `send` it sends real email and shows nothing.
// In the test on one computer no real email is sent: the mailboxes are shown on this node's own page, so everybody who uses this
// computer can read them.
import { randomInt, randomUUID } from 'node:crypto';
import { fingerprint, isKeyText, isObject } from '../shared/text.mjs';
import { hear, vouch } from '../shared/seal.mjs';
import { Problem, serve } from '../shared/serve.mjs';

const bad = (status, error) => new Problem(status, { error }), MINUTES = 600, GUESSES = 5, COPIES = 5;
export const RESULT = ['job', 'stage', 'to', 'device', 'revision', 'ok'];
const html = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** `send({ to, subject, text })` sends a real email. Without it the mail is kept in `store` and shown, only for a test. */
export async function createProvider({ port, me, watch, store, now, name = 'Local mailbox', send = null }) {
  const seen = new Map(), codes = new Map(), boxes = () => store.get() ?? [];
  const deliver = async (to, subject, text) => {
    if (!send) return store.set([{ to, subject, text, at: now() }, ...boxes()].slice(0, 200));
    try { await send({ to, subject, text }); } catch (e) { console.error(`${name}: ${e.message}`); throw bad(503, 'later'); }
  };
  /** A warning has to arrive, also when the email provider is away for a while (IDN-23). It is tried again for 3 days, and then forgotten. */
  let sending = null;
  const tick = () => (sending ??= (async () => {
    for (const m of send ? boxes().filter((x) => x.next <= now()) : []) {
      let done = now() - m.at > 3 * 86400;
      if (!done) try { await send(m); done = true; } catch (e) { console.error(`${name}: ${e.message}`); m.next = now() + Math.min(3600, 30 * 2 ** ++m.tries); }
      store.set(boxes().flatMap((x) => (x.id !== m.id ? [x] : done ? [] : [m])));
    }
  })().finally(() => { sending = null; }));
  const listen = async (m, purpose) => { const v = await hear(m, { purpose, watch, now: now(), seen }); if (!isObject(v)) throw bad(403, 'who'); return v; };

  return Object.assign(await serve(port, async ({ method, path, body, query }) => {
    if (method === 'POST' && path === '/v1/send') {
      const v = await listen(await body(16384), 'mail-send'), id = `${v.job} ${v.stage}`, old = codes.get(id);
      if (![v.job, v.stage, v.to, v.why].every((x) => typeof x === 'string' && x) || !isKeyText(v.device)) throw bad(400, 'mail');
      if (old && (old.sent >= COPIES || old.wrong >= GUESSES)) throw bad(429, 'slow');
      const code = String(randomInt(1e8)).padStart(8, '0');
      for (const [k, c] of codes) if (c.until < now() - 86400) codes.delete(k);
      codes.set(id, { to: v.to, device: v.device, revision: v.revision, code: await fingerprint(`${id} ${code}`), until: now() + MINUTES, wrong: old?.wrong ?? 0, sent: (old?.sent ?? 0) + 1 });
      await deliver(v.to, `Your code is ${code.slice(0, 4)} ${code.slice(4)}`, `${v.why} The code works once, for 10 minutes. Type it only on ${v.site}. If this wasn’t you, don’t give the code to anybody.`);
      return { json: {} };
    }
    if (method === 'POST' && path === '/v1/check') {
      const v = await listen(await body(16384), 'mail-check'), id = `${v.job} ${v.stage}`, c = codes.get(id);
      let ok = false;
      if (c && c.code && now() < c.until && c.wrong < GUESSES && c.device === v.device && c.revision === v.revision) {
        ok = c.code === (await fingerprint(`${id} ${String(v.code).replace(/\s/g, '')}`));
        if (ok) c.code = null; else c.wrong++;
      }
      return { json: await vouch('mail-result', me, { job: v.job, stage: v.stage, to: await fingerprint(c?.to ?? '-'), device: v.device, revision: v.revision, ok }) };
    }
    if (method === 'POST' && path === '/v1/notice') {
      const v = await listen(await body(16384), 'mail-notice');
      if (![v.to, v.subject, v.text].every((x) => typeof x === 'string' && x)) throw bad(400, 'mail');
      if (send) { store.set([...boxes(), { id: randomUUID(), to: v.to, subject: v.subject, text: v.text, at: now(), next: now(), tries: 0 }].slice(-5000)); tick(); } else await deliver(v.to, v.subject, v.text);
      return { json: {} };
    }
    if (method === 'GET' && send) throw bad(404, 'path'); // real mail is nobody else's business
    if (method === 'GET' && path === '/') {
      const all = boxes().filter((m) => !query.get('to') || m.to === query.get('to'));
      const list = all.map((m) => `<article><h2>${html(m.subject)}</h2><p class="to">To ${html(m.to)}, ${new Date(m.at * 1000).toLocaleString('en-GB')}</p><p>${html(m.text)}</p></article>`).join('') || '<p>No mail yet.</p>';
      return { type: 'text/html; charset=utf-8', headers: { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" }, text: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${html(name)}</title><style>:root{color-scheme:light dark}body{font:16px/1.5 "Segoe UI",system-ui,sans-serif;max-width:42rem;margin:2rem auto;padding:0 1rem}article{border-top:1px solid #8885;padding:.6rem 0}h2{font-size:1.1rem;margin:0}.to{margin:0;opacity:.7}p{margin:.3rem 0}</style><h1>${html(name)}</h1><p>This stands in for real email while Onewanko runs only on this computer. Everybody who uses this computer can read it.</p>${list}</html>` };
    }
    if (method === 'GET' && path === '/mails') return { json: boxes().filter((m) => m.to === query.get('to')) };
    throw bad(404, 'path');
  }), { name, tick });
}
