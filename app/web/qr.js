// A QR code (ISO/IEC 18004) for an address: bytes, error correction M, versions 1 to 15. `tests/qr.test.mjs` reads every one back
// with somebody else's reader. Nothing is asked from a server: the address in it is nobody else's business.

// For each version at level M: correction bytes in a block, and how many blocks.
const CORRECTION = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24], BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
const bit = (value, i) => ((value >>> i) & 1) === 1;

/** Where the small squares of a version have their middle. */
function spots(version) {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2, size = version * 4 + 17, step = Math.ceil((size - 13) / (n * 2 - 2)) * 2;
  return [6, ...Array.from({ length: n - 1 }, (_, i) => size - 7 - i * step).reverse()];
}
/** Room for data and correction together, in bits: everything that isn't a fixed mark. */
function room(version) {
  let n = (16 * version + 128) * version + 64;
  if (version >= 2) { const k = Math.floor(version / 7) + 2; n -= (25 * k - 10) * k - 55; }
  return version >= 7 ? n - 36 : n;
}

// --- correction bytes: arithmetic in the field of 256 with the polynomial 0x11D ---

function times(a, b) { let r = 0; for (let i = 7; i >= 0; i--) { r = (r << 1) ^ ((r >>> 7) * 0x11d); if (bit(b, i)) r ^= a; } return r; }
function correction(data, length) {
  const by = [...Array(length - 1).fill(0), 1];
  for (let i = 0, root = 1; i < length; i++, root = times(root, 2)) for (let j = 0; j < length; j++) by[j] = times(by[j], root) ^ (by[j + 1] ?? 0);
  const rest = Array(length).fill(0);
  for (const b of data) { const f = b ^ rest.shift(); rest.push(0); for (let i = 0; i < length; i++) rest[i] ^= times(by[i], f); }
  return rest;
}

/** The text as the bytes of the picture, with the blocks mixed as the standard wants. */
function bytesFor(text) {
  const data = [...new TextEncoder().encode(text)];
  for (let version = 1; version <= 15; version++) {
    const all = Math.floor(room(version) / 8), ec = CORRECTION[version - 1], blocks = BLOCKS[version - 1], space = all - ec * blocks, counter = version < 10 ? 8 : 16;
    if (4 + counter + data.length * 8 > space * 8) continue;
    const bits = [[4, 4], [data.length, counter], ...data.map((b) => [b, 8])].flatMap(([v, n]) => Array.from({ length: n }, (_, i) => Number(bit(v, n - 1 - i))));
    while (bits.length % 8 || (bits.length < space * 8 && bits.length < 4 + counter + data.length * 8 + 4)) bits.push(0);
    const words = Array.from({ length: bits.length / 8 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));
    for (let pad = 0xec; words.length < space; pad ^= 0xec ^ 0x11) words.push(pad);
    const short = Math.floor(space / blocks), long = space % blocks, parts = []; // the last blocks have one byte more
    for (let i = 0, at = 0; i < blocks; i++) { const n = short + (i >= blocks - long ? 1 : 0); parts.push(words.slice(at, (at += n))); }
    const ends = parts.map((p) => correction(p, ec)), mix = (lists, n) => Array.from({ length: n }, (_, i) => lists.map((l) => l[i])).flat().filter((v) => v !== undefined);
    return { version, bytes: [...mix(parts, short + 1), ...mix(ends, ec)] };
  }
  throw new Error('too long for a picture to scan');
}

const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

/** The picture as rows of true (dark) and false. */
export function squares(text) {
  const { version, bytes } = bytesFor(text), size = version * 4 + 17, rows = Array.from({ length: size }, () => Array(size).fill(false)), fixed = rows.map((r) => [...r]);
  const mark = (x, y, dark) => { if (x >= 0 && y >= 0 && x < size && y < size) { rows[y][x] = !!dark; fixed[y][x] = true; } };
  const around = (cx, cy, r, dark) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) mark(cx + x, cy + y, dark(Math.max(Math.abs(x), Math.abs(y)))); };
  for (let i = 0; i < size; i++) { mark(6, i, i % 2 === 0); mark(i, 6, i % 2 === 0); }
  const at = spots(version), last = at.length - 1;
  at.forEach((x, i) => at.forEach((y, j) => { if (!(i === 0 && j === 0) && !(i === 0 && j === last) && !(i === last && j === 0)) around(x, y, 2, (d) => d !== 1); }));
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) around(x, y, 4, (d) => d !== 2 && d !== 4);
  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    for (let i = 0, v = (version << 12) | rest; i < 18; i++) { const a = size - 11 + (i % 3), b = Math.floor(i / 3); mark(a, b, bit(v, i)); mark(b, a, bit(v, i)); }
  }
  const format = (mask) => { // level M is 00
    let rest = mask;
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
    const v = ((mask << 10) | rest) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      if (i < 8) mark(size - 1 - i, 8, bit(v, i)); else mark(8, size - 15 + i, bit(v, i));
      if (i < 6) mark(8, i, bit(v, i)); else if (i < 8) mark(8, i + 1, bit(v, i)); else if (i === 8) mark(7, 8, bit(v, i)); else mark(14 - i, 8, bit(v, i));
    }
    mark(8, size - 8, true);
  };
  format(0);
  let n = 0;
  for (let right = size - 1; right >= 1; right -= 2) { // two columns at a time, up and down
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) for (const x of [right, right - 1]) {
      const y = ((right + 1) & 2) === 0 ? size - 1 - i : i;
      if (!fixed[y][x] && n < bytes.length * 8) { rows[y][x] = bit(bytes[n >>> 3], 7 - (n & 7)); n++; }
    }
  }
  const turn = (mask) => rows.forEach((r, y) => r.forEach((_, x) => { if (!fixed[y][x] && MASKS[mask](x, y) === 0) r[x] = !r[x]; }));
  const marks = MASKS.map((_, mask) => { turn(mask); format(mask); const p = ugly(rows); turn(mask); return p; }), best = marks.indexOf(Math.min(...marks));
  turn(best);
  format(best);
  return rows;
}

/** How hard a picture is to read: long lines, blocks, shapes like a corner, and too much of one colour. */
function ugly(rows) {
  const size = rows.length, columns = rows.map((_, x) => rows.map((r) => r[x]));
  let n = 0, dark = 0;
  for (const line of [...rows, ...columns]) {
    const text = line.map(Number).join('');
    for (const run of text.match(/0{5,}|1{5,}/g) ?? []) n += run.length - 2;
    for (const shape of ['10111010000', '00001011101']) for (let i = text.indexOf(shape); i >= 0; i = text.indexOf(shape, i + 1)) n += 40;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (rows[y][x]) dark++;
    if (x && y && rows[y][x] === rows[y - 1][x] && rows[y][x] === rows[y][x - 1] && rows[y][x] === rows[y - 1][x - 1]) n += 3;
  }
  return n + Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
}

/** The squares as one path for an SVG, with the empty edge of four squares that a camera needs. */
export function drawing(text) {
  const rows = squares(text), line = (r, y) => { let d = ''; for (let x = 0, w; x < r.length; x += w) { w = 1; while (r[x + w] === r[x]) w++; if (r[x]) d += `M${x + 4} ${y + 4}h${w}v1H${x + 4}z`; } return d; };
  return { size: rows.length + 8, d: rows.map(line).join('') };
}
