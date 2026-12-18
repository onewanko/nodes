// Small parts of a page, for the app and for the website of the account service.
/** Everything is text. Nothing that came from outside is ever read as markup (MSG-60). */
export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k === 'do') e.dataset.do = v; else if (k in e) e[k] = v; else e.setAttribute(k, v);
  e.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}
export const p = (textContent, className = '') => el('p', { textContent, className });
export const button = (textContent, what, onclick, className = '', more = {}) => el('button', { type: 'button', textContent, do: what, className, onclick, ...more });
export const link = (textContent, href, what, className = 'button') => el('a', { textContent, href, target: '_blank', rel: 'noopener noreferrer', do: what, className });
export const day = (t) => new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export const clean = (s) => s.replace(/[\p{Cc}؜‎‏‪-‮⁦-⁩]/gu, '');
export function svg(tag, props = {}, ...children) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

// --- the seal of a key: the same key always gives the same small picture and the same twelve letters ---

const COLOURS = ['#ffb46b', '#7fd1ae', '#8fb8ff', '#f58fa8', '#d9b3ff', '#ffe08a', '#6fd3e0', '#f3f0ff'], GROUNDS = ['#4a2545', '#1f3f5b', '#23513f', '#5a2f1e', '#3b2f73', '#6a2238', '#2c4a1f', '#33343f'];
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const bytes = (print) => Uint8Array.from(atob(print.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

/** Twelve letters of a fingerprint, easy to compare. Small ones, so that nobody takes them for a code to type (ACC-18). */
export function short(print) { const b = bytes(print); return [0, 4, 8].map((i) => [0, 1, 2, 3].map((k) => LETTERS[b[i + k] % LETTERS.length]).join('')).join(' '); }

/** What the seal looks like, from a fingerprint in base64url. */
export function sealOf(print) {
  const b = bytes(print).slice(12), colour = b[1] % 8;
  return { ground: GROUNDS[b[0] % 8], leaf: COLOURS[colour], heart: COLOURS[(colour + 1 + (b[2] % 7)) % 8], leaves: 3 + (b[3] % 6), shape: b[4] % 4, centre: b[5] % 3, dots: Array.from({ length: 12 }, (_, i) => ((b[6 + (i >> 3)] >> (i & 7)) & 1) === 1) };
}
export function seal(print, size = 72) {
  const s = sealOf(print), ring = (n, draw) => Array.from({ length: n }, (_, i) => draw(i, `rotate(${(360 / n) * i} 50 50)`));
  const leaf = [{ d: 'M50 46C40 36 42 22 50 16C58 22 60 36 50 46z' }, { d: 'M50 46L41 28L50 17L59 28z' }, { d: 'M50 45a9 13 0 1 1 .01 0z' }, { d: 'M50 46C46 34 38 30 40 20L50 25L60 20C62 30 54 34 50 46z' }][s.shape];
  return svg('svg', { viewBox: '0 0 100 100', width: size, height: size, role: 'img', 'aria-label': `The seal ${short(print)}`, class: 'seal' },
    svg('circle', { cx: 50, cy: 50, r: 49, fill: s.ground }), svg('circle', { cx: 50, cy: 50, r: 47, fill: 'none', stroke: s.leaf, 'stroke-width': 1.5, opacity: 0.6 }),
    ...ring(12, (i, transform) => svg('circle', { cx: 50, cy: 10, r: s.dots[i] ? 2.8 : 1, fill: s.heart, transform })),
    ...ring(s.leaves, (_, transform) => svg('path', { ...leaf, fill: s.leaf, transform })),
    s.centre === 0 ? svg('circle', { cx: 50, cy: 50, r: 8, fill: s.heart }) : s.centre === 1 ? svg('rect', { x: 43, y: 43, width: 14, height: 14, rx: 2, fill: s.heart, transform: 'rotate(45 50 50)' }) : svg('circle', { cx: 50, cy: 50, r: 7, fill: s.ground, stroke: s.heart, 'stroke-width': 4 }));
}
