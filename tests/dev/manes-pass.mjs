// GAME_URL=http://localhost:5173/ node tests/dev/manes-pass.mjs [výstup] – obě ústí, klenba a protější břeh.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/manes-pass';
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
    ['sever', -695.8, -265.6, -705.2, -243, 1.55],
    ['jih', -706.6, -239, -696.9, -262.2, 1.55],
    ['uvnitr', -701.05, -252.6, -705.2, -243, 1.55],
    ['breh', -546, -126, -701, -252.6, 11],
  ]) {
    await page.evaluate(({ x, z }) => window.game.player.spawn(x, z, 0), { x, z });
    await page.waitForFunction(({ x, z }) => {
      const g = window.game;
      return !g.world.missingAround(x, z).missing && !g.world.lodPending && !g.terrain.uploading;
    }, { x, z }, { timeout: 180000 });
    await page.evaluate(({ name, x, z, tx, tz, eye }) => {
      const g = window.game;
      const base = name === 'breh' ? 0 : g.terrain.heightAt(x,z);
      if (!Number.isFinite(base)) throw Error(name + ' bez výšky terénu');
      g.rig.update = () => {
        g.camera.position.set(x, base + eye, z);
        g.camera.lookAt(tx, name === 'breh' ? 3 : base + eye, tz);
        g.camera.updateMatrixWorld();
        g.player.avatar.root.visible = false;
      };
    }, { name, x, z, tx, tz, eye });
    await page.evaluate(() => window.game.waitSim(1.5));
    await page.screenshot({ path: out + '/' + name + '.jpg', quality: 92 });
    console.log(name, await page.evaluate(() => window.game.camera.position.toArray()));
  }
  await page.evaluate(() => window.game.player.spawn(-696.9,-262.2,0));
  await page.waitForFunction(() => window.game.world.roads.some(r => r.id === 1150751902));
  const samples = await page.evaluate(async () => {
    const { Raycaster, Vector3 } = await import('/node_modules/.vite/deps/three.js');
    const g = window.game, br = g.bridges, ray = new Raycaster(), up = new Vector3(0, 1, 0);
    const path = g.world.roads.find(r => r.id === 1150751902);
    if (!path || path.p.length !== 4) throw Error('Chybí osa 1150751902');
    const [ax, az, bx, bz] = path.p, len = Math.hypot(bx - ax, bz - az);
    const samples = [];
    br.updateVisibility(new Vector3(ax, 2, az));
    for (let i = 0; i <= Math.ceil(len * 4); i++) {
      const t = i / Math.ceil(len * 4), x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const street = g.terrain.heightAt(x, z) + 0.035, deck = br.deckAt(x, z);
      const ground = g.collision.groundAt(x, z, street);
      const blocked = ground.bridge || ground.water || g.collision.resolve(x, z, 0.3, ground.y, 1.8).hit;
      // Odspodu zachytíme i opěru začínající pod terénem.
      ray.set(new Vector3(x, -10, z), up);
      const hit = ray.intersectObject(br.group, true)[0];
      if (hit) samples.push({ x, z, street, deck, blocked, y: ground.y, bottom: hit.point.y, clearance: Math.max(0, hit.point.y - street) });
    }
    return samples;
  });
  writeFileSync(out + '/manes.json', JSON.stringify(samples, null, 2));
  if (!samples.length) throw Error('Chybí průsečíky s mostem');
  const min = Math.min(...samples.map(s => s.clearance));
  console.log('Kolize', samples.filter(s => s.blocked).length);
  console.log('Mánesův most', samples.length, 'bodů, minimum', min, 'm, pod 2,2 m', samples.filter(s => s.clearance < 2.2).length);
  if (errors.length) throw Error(errors.join('\n'));
} finally {
  await browser.close();
}
