// Looks at this network as a visitor does: does the public address answer, and how long is its certificate good? And is the clock right?
import tls from 'node:tls';
import { request } from '../shared/net.mjs';

/** `{ ok, left, life }`: how many seconds the certificate still lasts, and for how long it was made. */
export function door(address, { port = 443, host, ca, seconds = 10 } = {}) {
  return new Promise((done) => {
    const name = new URL(address).hostname, s = tls.connect({ host: host ?? name, port, servername: name, ca, rejectUnauthorized: false, ALPNProtocols: ['http/1.1'] });
    const end = (r) => { clearTimeout(late); s.destroy(); done(r); }, late = setTimeout(() => end({ ok: false }), seconds * 1000);
    s.on('error', () => end({ ok: false }));
    s.on('secureConnect', () => {
      const c = s.getPeerCertificate(), from = Date.parse(c.valid_from), to = Date.parse(c.valid_to);
      end(Number.isFinite(to) ? { ok: s.authorized || s.authorizationError === 'CERT_HAS_EXPIRED', left: Math.floor((to - Date.now()) / 1000), life: Math.floor((to - from) / 1000) } : { ok: false });
    });
  });
}
/** Our web server asks for a new certificate when a third is left. Below a fifth that has gone wrong for days. */
export const endsSoon = (d) => Number.isFinite(d.left) && d.left < Math.max(2 * 86400, d.life / 5);

/** Our web server already talks to this address for its certificates. Every answer of a web server has the time in it. */
export const CLOCK = 'https://acme-v02.api.letsencrypt.org/directory';
/** How many seconds this server's clock is ahead, or null when nobody could be asked. */
export async function offBy(address = CLOCK, options = {}) {
  try {
    const before = Date.now(), { date } = await request(address, { seconds: 8, ...options }), there = Date.parse(date);
    return Number.isFinite(there) ? Math.round((before + Date.now()) / 2000 - there / 1000) : null;
  } catch { return null; }
}
