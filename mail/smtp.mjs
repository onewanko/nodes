// Sends one email through the owner's own email provider (SMTP). Always over an encrypted connection, and with the right certificate.
// What goes wrong is told without the address or the text, because those are private.
import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';

const MAILBOX = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
/** A line of the head of an email. Letters outside ASCII are packed (RFC 2047), and nothing can begin a new line. */
function word(text) {
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const parts = [''];
  for (const c of text.replace(/[\r\n]/g, ' ')) { if (Buffer.byteLength(parts.at(-1) + c) > 42) parts.push(''); parts[parts.length - 1] += c; }
  return parts.map((p) => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n ');
}
const letter = ({ from, name, to, subject, text }, now = new Date()) => [
  `From: ${word(name)} <${from}>`, `To: <${to}>`, `Subject: ${word(subject)}`, `Date: ${now.toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${randomBytes(16).toString('hex')}@${from.split('@')[1]}>`,
  'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', 'Auto-Submitted: auto-generated', '', ...Buffer.from(text).toString('base64').match(/.{1,76}/g) ?? [''],
].join('\r\n');

/**
 * `{ host, port, user, password, from, name }`, as the email provider gives them. Port 465 begins encrypted, every other port changes
 * to it first (587). Gives a function that sends `{ to, subject, text }`. `ca` and `open` are for tests: `open` allows a server on
 * this same computer without encryption.
 */
export function mailer({ host, port = 465, user, password, from, name = 'Onewanko', ca, open = false, seconds = 8 }) {
  if (typeof host !== 'string' || !host || !MAILBOX.test(from ?? '')) throw new Error('mail.json needs "host", "port", "user", "password" and "from"');
  const plain = open && ['127.0.0.1', 'localhost'].includes(host);
  return ({ to, subject, text }) => new Promise((ok, no) => {
    if (!MAILBOX.test(to)) return no(new Error('this address can’t be used for email'));
    let socket, step = 'connecting', got = '', lines = [], waiting = null;
    const end = (error) => { clearTimeout(late); waiting = null; socket?.destroy(); if (error) no(error instanceof Error && error.ours ? error : new Error(`the email provider could not be used: ${step}${error?.code ? ` (${error.code})` : ''}`)); else ok(); };
    const late = setTimeout(() => end({ code: 'too slow' }), seconds * 1000);
    const listen = (s) => {
      socket = s;
      s.setEncoding('utf8');
      s.on('error', end); s.on('close', () => end({ code: 'closed' }));
      s.on('data', (d) => {
        got += d;
        if (got.length > 65536) return end({ code: 'too much' });
        for (let i; (i = got.indexOf('\n')) >= 0;) {
          const line = got.slice(0, i).trim();
          got = got.slice(i + 1);
          lines.push(line);
          if (/^\d{3}(?: |$)/.test(line)) { const all = lines, w = waiting; lines = []; waiting = null; w?.({ code: Number(line.slice(0, 3)), all }); }
        }
      });
    };
    const answer = () => new Promise((r) => { waiting = r; });
    /** One line to the provider, and its answer. Anything but the expected number ends it. */
    async function say(text, want, what) {
      step = what;
      const a = answer();
      if (text !== null) socket.write(text + '\r\n');
      const { code, all } = await a;
      if (!want.includes(code)) throw Object.assign(new Error(`the email provider said ${code} at: ${what}`), { ours: true });
      return all;
    }
    const secure = (s) => new Promise((yes, not) => { const t = tls.connect({ ...(s ? { socket: s } : { host, port }), servername: net.isIP(host) ? undefined : host, ca, minVersion: 'TLSv1.2' }, () => yes(t)); t.once('error', not); });
    const me = from.split('@')[1]; // never the name of this computer
    (async () => {
      const direct = port === 465;
      if (direct) listen(await secure());
      else { const s = net.connect(port, host); await new Promise((yes, not) => { s.once('connect', yes); s.once('error', not); }); listen(s); }
      await say(null, [220], 'saying hello');
      await say('EHLO ' + me, [250], 'saying hello');
      if (!direct && !plain) {
        await say('STARTTLS', [220], 'starting encryption');
        socket.removeAllListeners(); got = ''; lines = [];
        listen(await secure(socket));
        await say('EHLO ' + me, [250], 'saying hello');
      }
      if (user) await say('AUTH PLAIN ' + Buffer.from(`\0${user}\0${password}`).toString('base64'), [235], 'signing in');
      await say(`MAIL FROM:<${from}>`, [250], 'the sender');
      await say(`RCPT TO:<${to}>`, [250, 251], 'the receiver');
      await say('DATA', [354], 'the letter');
      await say(letter({ from, name, to, subject, text }) + '\r\n.', [250], 'the letter');
      socket.removeAllListeners('close');
      socket.write('QUIT\r\n');
      end();
    })().catch(end);
  });
}
