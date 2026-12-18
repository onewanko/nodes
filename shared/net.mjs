// One server asking another (LST-5): only public addresses, no redirects, limits on size and time. `local` also allows this computer.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { BlockList, isIP } from 'node:net';

const closed = new BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) closed.addSubnet(a, n, 'ipv4');
const open6 = new BlockList();
open6.addSubnet('2000::', 3, 'ipv6');
for (const [a, n] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) closed.addSubnet(a, n, 'ipv6');

export function isPublic(ip) {
  const four = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip;
  const kind = isIP(four);
  return kind === 4 ? !closed.check(four) : kind === 6 ? open6.check(four, 'ipv6') && !closed.check(four, 'ipv6') : false;
}
const isHere = (ip) => /^(::ffff:)?127\./i.test(ip) || ip === '::1';

/**
 * `{ status, text, bytes, type, date }`. Throws when the address isn't allowed, or when it takes too long or is too much.
 * `inside`: parts of our own network on this same server, `{ 'https://list.example.com': 'http://127.0.0.1:4707' }`. They are reached
 * without the way around over the internet. It is never given along with an address that a stranger sent.
 */
export function request(url, { method = 'GET', body, headers = {}, max = 524288, seconds = 10, local = false, inside = null } = {}) {
  return new Promise((ok, no) => {
    const asked = new URL(url), near = inside && Object.hasOwn(inside, asked.origin) && !asked.username && !asked.password ? inside[asked.origin] : null;
    const u = near ? new URL(asked.pathname + asked.search, near) : asked, name = u.hostname.replace(/^\[|\]$/g, '');
    const plain = u.protocol === 'http:' && (local || !!near) && ['localhost', '127.0.0.1', '::1'].includes(name);
    if ((u.protocol !== 'https:' && !plain) || u.username || u.password) return no(new Error('this address is not allowed'));
    const may = (ip) => (plain ? isHere(ip) : isPublic(ip));
    if (isIP(name) && !may(name)) return no(new Error('this address is not public'));
    const lookup = (host, options, done) => dns.lookup(host, { ...options, all: true }, (error, all) => {
      if (error) return done(error);
      if (!all.length || !all.every((a) => may(a.address))) return done(new Error('this address is not public'));
      if (options.all) done(null, all); else done(null, all[0].address, all[0].family);
    });
    const data = body === undefined ? null : Buffer.from(body);
    const req = (plain ? http : https).request(u, { method, lookup, agent: false, headers: { ...(near ? { host: asked.host } : {}), ...headers, ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}) } });
    const late = setTimeout(() => req.destroy(new Error('too slow')), seconds * 1000);
    const fail = (e) => { clearTimeout(late); no(e); };
    req.on('error', fail);
    req.on('socket', (s) => s.once('connect', () => { if (!may(s.remoteAddress)) req.destroy(new Error('this address is not public')); }));
    req.on('response', (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) return req.destroy(new Error('it points somewhere else'));
      const parts = [];
      let size = 0;
      res.on('data', (d) => { size += d.length; if (size > max) req.destroy(new Error('too big')); else parts.push(d); });
      res.on('error', fail);
      res.on('aborted', () => fail(new Error('it stopped halfway')));
      res.on('end', () => {
        clearTimeout(late);
        const bytes = Buffer.concat(parts);
        let text = null;
        try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch {}
        ok({ status: res.statusCode, text, bytes, type: res.headers['content-type'] ?? '', date: res.headers.date ?? null });
      });
    });
    req.end(data);
  });
}

/** Sends JSON to another node and gives its answer. Throws when that node says no. */
export async function ask(url, value, { local = false, inside = null, fine = [200] } = {}) {
  const { status, text } = await request(url, { method: 'POST', body: JSON.stringify(value), local, inside, max: 64 << 20 });
  if (!fine.includes(status)) throw Object.assign(new Error(`${new URL(url).pathname} says ${status}`), { status });
  return JSON.parse(text);
}
