// GAME_URL=http://localhost:5173/ node tests/dev/bridge-markings.mjs [výstup]
// Stejné kamery před změnou a po ní. Průjezd pod Mánesovým mostem měříme od povrchu cesty.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/bridge-markings';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300000 });
  await startGame(page);
  await checkRenderer(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.paused = true;
    g.time.seconds = 12.5 * 3600;
    g.city.weather.force('clear', 48, true);
    g.city.weather.snowCover = g.city.weather.wet = 0;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  for (const [name, x, z, tx, tz, eye] of [
    ['nuselsky', 644, 2307, 645.6, 2367, 2.5],
    ['nuselsky-shora', 650, 2390, 651, 2428, 24],
    ['cisarska-louka', -704, 3999, -697.1, 3973.7, 2.2],
    ['trojsky', 1084.5, -2700, 1055, -2801, 3.5],
    ['manesuv-tram', -634, -232.8, -574, -215.3, 2],
    ['manesuv-cyklostezka', -696.9, -262.2, -705.2, -243, 1.55],
  ]) {
    await page.evaluate(({ x, z }) => window.game.player.spawn(x, z, 0), { x, z });
    await page.waitForFunction(({ x, z }) => {
      const g = window.game;
      g.city.lamps.pump(Infinity);
      return !g.world.missingAround(x, z).missing && !g.world.lodPending && !g.terrain.uploading && !g.city.lamps.pending;
    }, { x, z }, { timeout: 180000 });
    await page.evaluate(({ name, x, z, tx, tz, eye }) => {
      const g = window.game, path = name.endsWith('cyklostezka');
      const base = path ? g.collision.streetAt(x, z).y : g.bridges.deckAt(x, z);
      if (base === null) throw Error(name + ' mimo mostovku');
      g.rig.update = () => {
        g.camera.position.set(x, base + eye, z);
        g.camera.lookAt(tx, base + (path ? eye : 0), tz);
        g.player.avatar.root.visible = false;
      };
    }, { name, x, z, tx, tz, eye });
    await page.evaluate(() => window.game.waitSim(1.5));
    await page.screenshot({ path: out + '/' + name + '.jpg', quality: 92 });
    console.log(name, await page.evaluate(() => ({ camera: window.game.camera.position.toArray(), lampsPending: window.game.city.lamps.pending })));
  }
  const samples = await page.evaluate(async () => {
    const { Raycaster, Vector3 } = await import('/node_modules/.vite/deps/three.js');
    const g = window.game, br = g.bridges, ray = new Raycaster(), up = new Vector3(0, 1, 0);
    const path = g.world.roads.find(r => r.id === 1150751902);
    if (!path || path.p.length !== 4) throw Error('Chybí osa 1150751902');
    const [ax, az, bx, bz] = path.p, len = Math.hypot(bx - ax, bz - az);
    const samples = [];
    br.updateVisibility(g.camera.position);
    for (let i = 0; i <= Math.ceil(len * 4); i++) {
      const t = i / Math.ceil(len * 4), x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const street = g.collision.streetTerrain(x, z), deck = br.deckAt(x, z);
      // Odspodu zachytíme i opěru začínající pod terénem.
      ray.set(new Vector3(x, -10, z), up);
      const hit = ray.intersectObject(br.group, true)[0];
      if (hit) samples.push({ x, z, street, deck, bottom: hit.point.y, clearance: Math.max(0, hit.point.y - street) });
    }
    return samples;
  });
  writeFileSync(out + '/manes.json', JSON.stringify(samples, null, 2));
  if (!samples.length) throw Error('Chybí průsečíky s mostem');
  const min = Math.min(...samples.map(s => s.clearance));
  console.log('Mánesův most', samples.length, 'bodů, minimum', min, 'm, pod 2,2 m', samples.filter(s => s.clearance < 2.2).length);
  if (errors.length) throw Error(errors.join('\n'));
} finally {
  await browser.close();
}
