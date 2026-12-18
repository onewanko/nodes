// The locked box with the game's page, and the messages with that page (chapter 09 "The game page", and SEC-33).
import { BIGGEST, Credits, MAX_BYTES, isObject } from './strict.mjs';
import { now } from './clock.js';
import { openBox, openPage, tellPage } from './sent.js';

const BOX = 'allow-scripts allow-same-origin allow-forms allow-pointer-lock';
const OFF = ['gamepad', 'microphone', 'camera', 'geolocation', 'payment', 'clipboard-read', 'display-capture', 'fullscreen', 'midi', 'usb', 'serial', 'hid', 'bluetooth', 'screen-wake-lock', 'publickey-credentials-get', 'publickey-credentials-create', 'identity-credentials-get'];

export class Frame {
  /** `tell` gets `ready`, `loaded`, `left`, `offer`, `finished`, `ask`, `shown`, `fresh` and `broke`. */
  constructor(origin, { address = origin + '/', talks = true, tell }) {
    this.origin = origin;
    this.address = address;
    this.talks = talks; // a plain link gets no greeting (MSG-58)
    this.tell = tell;
    this.credits = new Credits(now());
    this.openedAt = now();
    this.newPage();
    this.outer = document.createElement('iframe');
    this.outer.title = 'World';
    this.outer.allow = 'autoplay';
    this.outer.onload = () => {
      if (this.window) return;
      this.window = this.outer.contentWindow;
      this.window.addEventListener('message', (e) => this.receive(e));
      // Until the next picture after arriving, a click can still land on this page. The keyboard belongs to the game then.
      this.window.addEventListener('pointerdown', () => setTimeout(() => { if (!this.hidden && !this.outer.closest('[inert]')) { this.game?.blur(); this.game?.focus(); } }));
      // From here on this box opens nothing but this one world, also when the world itself tries to go somewhere else (SEC-33).
      const rule = this.window.document.createElement('meta');
      rule.httpEquiv = 'Content-Security-Policy';
      rule.content = 'frame-src ' + new URL(address).origin;
      this.window.document.head.append(rule);
      this.openGame();
    };
    openBox(this.outer);
    document.getElementById('worlds').append(this.outer);
  }

  openGame() {
    this.openedAt = now();
    const game = (this.game = this.window.document.createElement('iframe'));
    game.setAttribute('sandbox', BOX);
    game.allow = OFF.map((f) => `${f} 'none'`).join('; ') + `; autoplay ${this.origin}`;
    game.referrerPolicy = 'no-referrer';
    game.onload = () => { if (this.game === game) this.pageShown(); };
    openPage(game, this.address);
    this.window.document.body.append(game);
  }

  newPage() { this.greeted = this.settled = this.again = this.isLoaded = false; this.lastAsk = 0; this.openAsk = null; }

  /** A page was shown. When another one was greeted before, this is a new page: it starts from the beginning. */
  pageShown() {
    if (this.greeted && this.settled) {
      const ready = this.again;
      this.newPage();
      this.settled = true;
      this.tell.fresh?.();
      if (ready) this.greet();
    } else this.settled = true;
    this.tell.shown?.();
  }
  greet() { this.greeted = true; this.tell.ready?.(); }

  receive(e) {
    if (!this.game || e.source !== this.game.contentWindow) return;
    if (!this.credits.take(now()) || !fits(e.data)) return this.tell.broke?.();
    const m = e.data;
    if (e.origin !== this.origin || e.ports.length || !this.talks || !isObject(m) || m.onewanko !== 1 || typeof m.type !== 'string') return;
    if (m.type === 'ready') { if (this.greeted) this.again = true; else this.greet(); return; }
    if (!this.greeted) return;
    if (m.type === 'loaded') { this.isLoaded = true; this.tell.loaded?.(); }
    if (m.type === 'left' && typeof m.message === 'string') this.tell.left?.(m.message);
    if (m.type === 'finished' && typeof m.message === 'string') this.tell.finished?.(m.message);
    if (m.type === 'open-bridge') this.tell.offer?.(m.to);
    if (m.type === 'ask' && Number.isInteger(m.id) && m.id > this.lastAsk && m.id <= BIGGEST && typeof m.permission === 'string' && !this.openAsk) {
      this.lastAsk = m.id;
      this.openAsk = { id: m.id, permission: m.permission };
      this.tell.ask?.(m.permission);
    }
  }
  send(type, more = {}) { tellPage(this.window, { onewanko: 1, type, ...more }, this.origin); }
  decide(allowed) { const a = this.openAsk; this.openAsk = null; if (a) this.send('answer', { ...a, allowed }); }

  /** Only a frame that isn't shown lets go of the mouse. One moment is enough. */
  async releasePointer() {
    this.outer.style.display = 'none';
    await new Promise((done) => setTimeout(done, 60));
    this.outer.style.display = '';
  }
  /** A page that isn't shown keeps its size and its normal timers, so that it can save at full speed. It gets no input. */
  show(yes) {
    if (this.hidden === !yes) return;
    this.hidden = !yes;
    this.outer.inert = !yes;
    this.outer.style.opacity = yes ? '' : '0';
    this.outer.style.zIndex = yes ? '' : '-1';
    if (!yes) this.releasePointer();
  }
  focus() { this.outer.focus(); this.game?.focus(); }
  close() { this.tell = {}; this.outer.remove(); this.game = null; }
}

/** Only plain data, and not more than 8,192 bytes. It stops looking as soon as it is too much (MSG-60). */
function fits(data) {
  let left = MAX_BYTES;
  const walk = (v, depth) => {
    if (--left < 0 || depth > 32) return false;
    if (v === null || typeof v === 'boolean') return true;
    if (typeof v === 'number') return Number.isFinite(v);
    if (typeof v === 'string') return (left -= v.length) >= 0;
    if (Array.isArray(v)) return v.length <= left && v.every((x) => walk(x, depth + 1));
    if (Object.prototype.toString.call(v) !== '[object Object]') return false;
    for (const k in v) { left -= k.length; if (left < 0 || !walk(v[k], depth + 1)) return false; }
    return true;
  };
  return walk(data, 0) && new TextEncoder().encode(JSON.stringify(data)).length <= MAX_BYTES;
}
