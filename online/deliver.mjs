// Brings an alert to the owner: to a webhook, by email, or both. Off until the settings say otherwise.
// The address of a webhook is a secret: whoever has it can write there. So it is in a file of its own, secrets/alerts.json.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mailer } from '../mail/smtp.mjs';
import { request } from '../shared/net.mjs';
import { SECRETS } from './settings.mjs';

const read = (folder, name) => JSON.parse(readFileSync(join(folder, name), 'utf8').replace(/^\uFEFF/, ''));
export const mailSettings = (folder = SECRETS) => read(folder, 'mail.json');

/** `send(text)`, or null when alerts are off. `local` allows a receiver on this computer, for a test. */
export function sender(settings, { folder = SECRETS, local = false } = {}) {
  const ways = [], { webhook, email } = settings?.alerts ?? {};
  if (webhook) {
    const url = read(folder, 'alerts.json').webhook;
    // `text` is what Slack and Mattermost read, `content` is for Discord.
    ways.push(async (text) => { const body = JSON.stringify({ text, content: text }), { status } = await request(url, { method: 'POST', body, local }); if (status >= 300) throw new Error(`the webhook says ${status}`); });
  }
  if (email) { const send = mailer({ ...mailSettings(folder), open: local }); ways.push((text) => send({ to: email, subject: 'Onewanko needs attention', text: text + '\n\nThis was sent by your own server. Look at your own page for more.' })); }
  if (!ways.length) return null;
  return async (text) => {
    const all = await Promise.allSettled(ways.map((w) => w('Onewanko: ' + text)));
    if (all.every((a) => a.status === 'rejected')) throw all[0].reason;
  };
}
