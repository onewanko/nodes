// The pictures of the app: the ones to scan, read back by a reader that somebody else made (jsQR, only for tests), and the seals of keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import read from 'jsqr';
import { drawing, squares } from '../app/web/qr.js';
import { sealOf, short } from '../app/web/parts.js';
import { fingerprint } from '../shared/text.mjs';

/** Paints squares as a camera would see them, `scale` points for each and an empty edge of four squares. */
function paint(rows, scale = 4, edge = 4) {
  const size = (rows.length + edge * 2) * scale, data = new Uint8ClampedArray(size * size * 4).fill(255);
  rows.forEach((r, y) => r.forEach((dark, x) => { if (dark) for (let j = 0; j < scale; j++) for (let i = 0; i < scale; i++) data.fill(0, (((y + edge) * scale + j) * size + (x + edge) * scale + i) * 4, (((y + edge) * scale + j) * size + (x + edge) * scale + i) * 4 + 3); }));
  return [data, size, size];
}
const seen = (rows) => read(...paint(rows))?.data ?? null;
// What fits at level M, from the tables of the standard.
const FITS = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412];

test('every version from 1 to 15 is read back, when it is full and when it has room', () => {
  FITS.forEach((most, i) => {
    for (const n of [most, (FITS[i - 1] ?? 0) + 1]) {
      const text = Array.from({ length: n }, (_, k) => String.fromCharCode(33 + ((k * 31 + n) % 90))).join(''), rows = squares(text);
      assert.equal(rows.length, (i + 1) * 4 + 17, `${n} bytes fit in version ${i + 1}`);
      assert.equal(seen(rows), text, `version ${i + 1} with ${n} bytes`);
    }
  });
  assert.throws(() => squares('x'.repeat(FITS.at(-1) + 1)), /too long/);
});

test('addresses, and letters from every language', () => {
  for (const text of ['https://accounts.example/job/' + 'aZ09-_'.repeat(7) + 'x#K7MQ-2XPD', 'http://localhost:4700/#add=' + 'q'.repeat(43), 'Ünïcødé 漢字 🦊', 'a', '\n']) assert.equal(seen(squares(text)), text);
});

test('a picture with a stain is still read: the correction bytes are right', () => {
  const text = 'https://accounts.example/job/' + 'abcdefg'.repeat(6) + 'x#K7MQ-2XPD', rows = squares(text), n = rows.length;
  for (let y = 12; y < 18; y++) for (let x = 14; x < 20; x++) rows[y][x] = !rows[y][x];
  assert.equal(seen(rows), text);
  for (let y = 9; y < n - 9; y++) for (let x = 9; x < n - 9; x++) rows[y][x] = !rows[y][x];
  assert.notEqual(seen(rows), text, 'too much damage is not read, so the test above means something');
});

test('the drawing shows the same squares, with an empty edge', () => {
  const rows = squares('https://accounts.example/'), { size, d } = drawing('https://accounts.example/'), found = rows.map((r) => r.map(() => false));
  for (const [, x, y, w] of d.matchAll(/M(\d+) (\d+)h(\d+)v1H\1z/g)) for (let i = 0; i < Number(w); i++) found[y - 4][x - 4 + i] = true;
  assert.deepEqual(found, rows);
  assert.equal(size, rows.length + 8);
  assert.match(d, /^(M\d+ \d+h\d+v1H\d+z)+$/);
});

test('a key always has the same seal and letters, and other keys have others', async () => {
  const prints = await Promise.all(Array.from({ length: 400 }, (_, i) => fingerprint('key ' + i))), looks = prints.map((f) => JSON.stringify(sealOf(f)));
  assert.equal(JSON.stringify(sealOf(prints[7])), looks[7]);
  assert.equal(new Set(looks).size, 400);
  assert.equal(new Set(prints.map(short)).size, 400);
  // Never in the form of a code to type (ACC-18).
  for (const f of prints) assert.match(short(f), /^[a-hjkmnp-z2-9]{4}( [a-hjkmnp-z2-9]{4}){2}$/);
  for (const f of prints) { const s = sealOf(f); assert.ok(s.leaf !== s.heart && s.leaves >= 3 && s.leaves <= 8 && [s.ground, s.leaf, s.heart].every(Boolean)); }
});
