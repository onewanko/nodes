// Makes the cover pictures of the two worlds again, from the worlds themselves: `node tests/covers.mjs` while the network runs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { Browser, sleep } from './steer.mjs';
import { PORTS } from '../setup.mjs';

const b = await Browser.start(PORTS.app + 19), out = new URL('../world/covers/', import.meta.url);
mkdirSync(out, { recursive: true });
try {
  for (const [file, port] of [['lantern', PORTS.worlds[0]], ['cloud-sea', PORTS.worlds[1]]]) {
    const page = await b.page(`http://localhost:${PORTS.app}/`), world = `http://127.0.0.1:${port}`;
    await page.type(world); await page.press('go'); await page.inWorld(world);
    if (file === 'lantern') await page.inFrame(world, 'Promise.all([...Array(24).keys()].map((i) => window.meadow.light(i)))');
    await sleep(5000);
    await page.eval(`for (const id of ['say', 'news']) document.getElementById(id).style.visibility = 'hidden'`);
    const { data } = await b.call('Page.captureScreenshot', { format: 'jpeg', quality: 82, clip: { x: 60, y: 130, width: 900, height: 450, scale: 0.568 } }, page.session);
    writeFileSync(new URL(file + '.jpg', out), Buffer.from(data, 'base64'));
    console.log(file, Math.round(data.length * 0.75 / 1024) + ' KB');
  }
} finally { await b.kill(); }
