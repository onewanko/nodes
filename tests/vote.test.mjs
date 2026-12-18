// The voting tool of the council (council/vote.mjs): the key stays secret, nothing is signed without a yes, and votes are checked.
import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRecord } from '../council/check.mjs';

const tool = fileURLToPath(new URL('../council/vote.mjs', import.meta.url));
const file = process.env.PROTOCOL ? process.env.PROTOCOL + '/examples/governance.json' : new URL('../../protocol/examples/governance.json', import.meta.url);
const ready = existsSync(file);
const test = ready ? nodeTest : (name) => nodeTest(name, { skip: 'needs the examples of the protocol: put the protocol folder next to this one, or set PROTOCOL to it' }, () => {});
const run = (dir, args, input = '') => { try { return execFileSync(process.execPath, [tool, ...args], { cwd: dir, input, encoding: 'utf8' }); } catch (e) { return e.stdout + e.stderr; } };

function place() {
  const dir = mkdtempSync(join(tmpdir(), 'vote-')), g = JSON.parse(readFileSync(file, 'utf8'));
  mkdirSync(join(dir, 'records'));
  for (const [name, r] of Object.entries(g.records)) writeFileSync(join(dir, 'records', `${name}.json`), JSON.stringify(r));
  return dir;
}

test('a new key is written once, and its secret is never shown', () => {
  const dir = place();
  try {
    const said = run(dir, ['key', 'me.json']), key = JSON.parse(readFileSync(join(dir, 'me.json'), 'utf8'));
    assert.equal(key.format, 'onewanko.council-key.v1');
    assert.ok(said.includes(key.key) && !said.includes(key.secret));
    assert.ok(!run(dir, ['me', 'me.json']).includes(key.secret));
    assert.match(run(dir, ['key', 'me.json']), /never overwritten/);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'me.json'), 'utf8')), key);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('nothing is signed without a yes, and a yes gives a vote that the checker accepts', async () => {
  const dir = place();
  try {
    run(dir, ['key', 'me.json']);
    assert.match(run(dir, ['sign', 'me.json', 'records/release.json', 'v.json'], 'no\n'), /Not signed/);
    assert.ok(!existsSync(join(dir, 'v.json')));
    const shown = run(dir, ['sign', 'me.json', 'records/release.json', 'v.json'], 'yes\n');
    assert.match(shown, /A new edition of the rules/);
    const v = JSON.parse(readFileSync(join(dir, 'v.json'), 'utf8')), key = JSON.parse(readFileSync(join(dir, 'me.json'), 'utf8'));
    assert.deepEqual(Object.keys(v).sort(), ['id', 'key', 'signature']);
    assert.ok(!readFileSync(join(dir, 'v.json'), 'utf8').includes(key.secret));
    assert.match(run(dir, ['add', 'records/release.json', 'v.json', 'v.json']), /already signed/);
    assert.match(run(dir, ['add', 'records/handover.json', 'v.json']), /another proposal/);
    const record = await readRecord(readFileSync(join(dir, 'records/release.json'), 'utf8'));
    assert.ok(record.votes.has(key.key));
    writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...v, signature: v.signature.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) }));
    assert.match(run(dir, ['add', 'records/release.json', 'bad.json']), /isn't right/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the public page has the votes and the checker, and no signing page', () => {
  const dir = place();
  try {
    run(dir, ['publish', 'records', 'out']);
    for (const f of ['index.html', 'page.js', 'show.js', 'style.css', 'records.json', 'council/check.mjs', 'council/words.mjs', 'shared/text.mjs', 'shared/strict.mjs', 'app/web/parts.js']) assert.ok(existsSync(join(dir, 'out', f)), f);
    assert.ok(!existsSync(join(dir, 'out', 'sign.html')) && !existsSync(join(dir, 'out', 'sign.js')));
    assert.equal(JSON.parse(readFileSync(join(dir, 'out', 'records.json'), 'utf8')).length, 7);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
