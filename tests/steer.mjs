// One hidden, silent browser with an app in it. Steered with real mouse and key events.
import { spawn, execFile as start } from 'node:child_process';
import { promisify } from 'node:util';
import { rm } from 'node:fs/promises';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import readPicture from 'jsqr';
import { WebSocket } from 'ws';

const EDGE = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const execFile = promisify(start);

export class Browser {
  static async start(port, extra = []) {
    for (let i = 0; i < 3; i++) { const b = await Browser.once(port, extra); if (b) return b; }
    throw new Error('the browser doesn\'t start');
  }
  static async once(port, extra) {
    const b = new Browser();
    b.folder = mkdtempSync(join(tmpdir(), 'nodes-test-'));
    spawn(EDGE, ['--headless=new', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', `--remote-debugging-port=${port}`, '--window-size=1100,750', `--user-data-dir=${b.folder}`, ...extra, 'about:blank'], { stdio: 'ignore' });
    let address;
    for (let i = 0; i < 130 && !address; i++) { await sleep(150); address = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()).then((v) => v.webSocketDebuggerUrl, () => null); }
    if (!address) {
      // Close only what was just started: it has this folder in its command.
      const mine = b.folder.split(/[\\/]/).at(-1);
      await execFile('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -match '${mine}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`]).catch(() => {});
      return null;
    }
    b.socket = new WebSocket(address, { perMessageDeflate: false, maxPayload: 1 << 28 });
    await new Promise((ok) => b.socket.on('open', ok));
    b.id = 0; b.calls = new Map(); b.sessions = new Map();
    b.socket.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.id) { const c = b.calls.get(m.id); b.calls.delete(m.id); if (!c) return; m.error ? c.no(new Error(m.error.message)) : c.ok(m.result); }
      else if (m.method === 'Target.attachedToTarget') {
        const s = m.params.sessionId;
        b.sessions.set(s, { ...m.params.targetInfo, parent: m.sessionId });
        b.call('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, s).catch(() => {});
      } else if (m.method === 'Target.detachedFromTarget') {
        b.sessions.delete(m.params.sessionId);
        for (const [id, c] of b.calls) if (c.sessionId === m.params.sessionId) { b.calls.delete(id); c.no(new Error('the page is gone')); }
      }
      else if (m.method === 'Target.targetInfoChanged') {
        for (const s of b.sessions.values()) if (s.targetId === m.params.targetInfo.targetId) s.url = m.params.targetInfo.url;
      }
    });
    b.socket.on('close', () => { for (const c of b.calls.values()) c.no(new Error('the browser is gone')); });
    await b.call('Target.setDiscoverTargets', { discover: true });
    // The program that was started may hand over to another one. This is the real one.
    b.pid = (await b.call('SystemInfo.getProcessInfo')).processInfo.find((p) => p.type === 'browser').id;
    return b;
  }
  /** Rejects when the page goes away, or when the browser says nothing for 15 seconds. */
  call(method, params = {}, sessionId) {
    return new Promise((ok, no) => {
      const id = ++this.id, late = setTimeout(() => { this.calls.delete(id); no(new Error(`no answer to ${method} ${JSON.stringify(params).slice(0, 160)}`)); }, 15000);
      this.calls.set(id, { sessionId, ok: (v) => { clearTimeout(late); ok(v); }, no: (e) => { clearTimeout(late); no(e); } });
      this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  /** A new tab. Without `context` it is a new person on a new device. `ready` is what has to be true on the page. */
  async page(url, { context, ready = '!!document.body.dataset.state' } = {}) {
    const browserContextId = context ?? (await this.call('Target.createBrowserContext')).browserContextId;
    const { targetId } = await this.call('Target.createTarget', { url, browserContextId });
    const { sessionId } = await this.call('Target.attachToTarget', { targetId, flatten: true });
    await sleep(50);
    const p = new Page(this, sessionId, targetId);
    p.context = browserContextId;
    await p.until(() => p.eval('document.readyState === "complete" && ' + ready), 8000, 'the app opens');
    return p;
  }
  /** Nothing here may hold up the tester: its relays carry the messages of the other tests that run at the same time. */
  async kill() {
    await execFile('taskkill', ['/pid', String(this.pid), '/t', '/f']).catch(() => {});
    await sleep(800);
    await rm(this.folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
}

/** The points of a picture that the browser made: a PNG with 8 bits for each colour. */
function points(png) {
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20), n = png[25] === 6 ? 4 : 3, parts = [], out = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  const raw = inflateSync(Buffer.concat(parts));
  for (let y = 0, above = Buffer.alloc(w * n); y < h; y++) {
    const start = y * (w * n + 1), row = raw.subarray(start + 1, start + 1 + w * n), how = raw[start];
    for (let i = 0; i < row.length; i++) {
      const a = i < n ? 0 : row[i - n], b = above[i], c = i < n ? 0 : above[i - n], p = a + b - c, near = [a, b, c].reduce((x, v) => (Math.abs(p - v) < Math.abs(p - x) ? v : x));
      row[i] += [0, a, b, (a + b) >> 1, near][how];
      if (i % n < 3) out[(y * w + Math.floor(i / n)) * 4 + (i % n)] = row[i];
    }
    above = row;
  }
  return [out, w, h];
}

export class Page {
  constructor(browser, session, target) { Object.assign(this, { browser, session, target }); }
  async eval(code, session = this.session) {
    const r = await this.browser.call('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true }, session);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  /** Looks again and again until it is so. Gives the time that it took. */
  async until(test, most, what) {
    const start = performance.now();
    for (;;) {
      const v = await test();
      if (v) return performance.now() - start;
      if (performance.now() - start > most) throw new Error(`not within ${most / 1000} s: ${what}` + (this.about ? ' (' + (await this.about()) + ')' : ''));
      await sleep(40);
    }
  }

  // --- the app ---
  state() { return this.eval('document.body.dataset.state'); }
  world() { return this.eval('document.body.dataset.world'); }
  home() { return this.eval('document.body.dataset.home'); }
  text() { return this.eval('document.body.innerText'); }
  says() { return this.eval(`[...document.querySelectorAll('[data-say]')].filter((e) => e.checkVisibility()).map((e) => e.innerText).join(' | ')`); }
  async about() { return `${await this.state()}, in "${await this.world()}", says "${await this.says()}"`; }
  has(what) { return this.eval(`!!document.querySelector('[data-do=${what}]')?.checkVisibility()`); }
  is(state, most = 5000) { return this.until(async () => (await this.state()) === state, most, 'state ' + state); }
  async inWorld(origin, most = 25000) {
    return this.until(async () => {
      if ((await this.state()) === 'asking') await this.press('yes', 560).catch(() => {});
      return (await this.state()) === 'in' && (await this.world()) === origin;
    }, most, 'in ' + origin);
  }
  /** The browser sometimes never confirms a mouse event when the page under the mouse has just closed. The event itself still arrives. */
  mouse(type, x, y) {
    const done = this.browser.call('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }, this.session);
    return Promise.race([done.catch(() => {}), sleep(type === 'mouseMoved' ? 400 : 1000)]);
  }
  async clickAt(x, y) { await this.mouse('mouseMoved', x, y); await this.mouse('mousePressed', x, y); await this.mouse('mouseReleased', x, y); }
  async press(what, wait = 0) {
    if (wait) await sleep(wait);
    const at = await this.eval(`(() => { const e = document.querySelector('[data-do=${what}]'); if (!e?.checkVisibility()) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (!at) throw new Error(`no button "${what}" (${await this.about()})`);
    await this.clickAt(...at);
  }
  key(type, key, more = {}) { return this.browser.call('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: { Enter: 13, Tab: 9, w: 87 }[key], text: type === 'keyDown' && key === 'Enter' ? '\r' : undefined, ...more }, this.session); }
  async type(address) {
    const field = `document.querySelector('[data-do=address]')`;
    for (let i = 0; i < 3; i++) {
      await this.press('address');
      await this.eval(`${field}.focus(); ${field}.select()`);
      await this.browser.call('Input.insertText', { text: address }, this.session);
      if ((await this.eval(`${field}.value`)) === address) return;
      await sleep(200);
    }
    throw new Error(`the address can't be typed (${await this.eval(`${field}.value`)})`);
  }
  async visit(address, most) { await this.type(address); await this.press('go'); return this.inWorld(new URL(address).origin, most); }

  // --- a world's page in the app ---
  frame(origin) {
    for (const [id, s] of this.browser.sessions) {
      if (s.type !== 'iframe' || !s.url.startsWith(origin + '/')) continue;
      for (let up = s.parent; up; up = this.browser.sessions.get(up)?.parent) if (up === this.session) return id;
    }
    return null;
  }
  async frames() { return (await this.browser.call('Target.getTargets', { filter: [{ type: 'iframe', exclude: false }] })).targetInfos.map((t) => t.url); }
  async inFrame(origin, code) {
    await this.until(() => this.frame(origin), 5000, 'a page of ' + origin);
    return this.eval(code, this.frame(origin));
  }
  // --- passkeys, as a device with a fingerprint reader would have them ---
  async reader(credential) {
    const call = (m, p) => this.browser.call('WebAuthn.' + m, p, this.session);
    await call('enable', {});
    const { authenticatorId } = await call('addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    if (credential) await call('addCredential', { authenticatorId, credential });
    this.passkeys = async () => (await call('getCredentials', { authenticatorId })).credentials;
  }
  async picture(file) { await this.browser.call('Page.captureScreenshot', { format: 'png' }, this.session).then(({ data }) => writeFileSync(file, Buffer.from(data, 'base64'))).catch(() => {}); }
  /** Reads the picture to scan from the screen, as the camera of another device would. */
  async scan() {
    await this.until(() => this.has('scan'), 8000, 'a picture to scan');
    const clip = await this.eval(`(() => { const e = document.querySelector('[data-do=scan]'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 2 }; })()`);
    const { data } = await this.browser.call('Page.captureScreenshot', { format: 'png', clip }, this.session);
    return readPicture(...points(Buffer.from(data, 'base64')))?.data ?? null;
  }
  /** Notes what the browser itself sees leaving this page. */
  async listen() {
    this.left = [];
    const sockets = new Map();
    this.browser.socket.on('message', (d) => {
      const { method, params: p, sessionId } = JSON.parse(d);
      if (sessionId !== this.session) return;
      if (method === 'Network.requestWillBeSent') this.left.push({ how: p.request.method, address: p.request.url, text: p.request.postData ?? '' });
      if (method === 'Network.webSocketCreated') { sockets.set(p.requestId, p.url); this.left.push({ how: 'connection', address: p.url, text: '' }); }
      if (method === 'Network.webSocketFrameSent' && p.response.opcode === 1) this.left.push({ how: 'message', address: sockets.get(p.requestId), text: p.response.payloadData });
    });
    await this.browser.call('Network.enable', {}, this.session);
  }
  /** As when the player looks at this tab again: it is drawn at full speed, and presses land on what is on top. */
  async front() { await this.browser.call('Page.bringToFront', {}, this.session); await sleep(1000); }
  /** Types into any field of the page. */
  async fill(what, text) {
    await this.until(() => this.has(what), 8000, 'the field ' + what);
    await this.eval(`(() => { const e = document.querySelector('[data-do=${what}]'); e.scrollIntoView({ block: 'center' }); e.focus(); e.select(); })()`);
    await this.browser.call('Input.insertText', { text }, this.session);
  }
  async click(what, most = 8000) { await this.until(() => this.eval(`(() => { const e = document.querySelector('[data-do=${what}]'); return !!e?.checkVisibility() && !e.disabled; })()`), most, 'the button ' + what); await this.press(what); }
  async shows(words, most = 8000) { return this.until(async () => words.test(await this.text()), most, 'the words ' + words); }

  post(origin, message) { return this.inFrame(origin, `parent.postMessage(${JSON.stringify({ onewanko: 1, ...message })}, '*')`); }
  async bridge(from, to) { await this.post(from, { type: 'open-bridge', to }); await this.is('asking'); await this.press('yes', 560); }
  async cross(from, to, most) { await this.bridge(from, to); return this.inWorld(to, most); }
}
