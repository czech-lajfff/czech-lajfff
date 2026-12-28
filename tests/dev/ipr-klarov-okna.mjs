// Pevný řez štítem čp. 610/14. --bez-strech je výchozí geometrie v A/B.
import { startGame } from '../lib/start-game.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { iprRidges } from '../lib/ipr-ridges.mjs';

const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/ipr-klarov-okna';
const key = '-2,-1';
const withRoofs = !process.argv.includes('--bez-strech') &&
  (process.argv.includes('--strechy') || Object.hasOwn(iprRidges, key));
const ridges = [[-744, 29.6, -395.2], [-755.97, 29.5, -410.59]];
const samples = { tmavé: [570, 280], zeď: [628, 280], světlé: [945, 273] };

mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await installIprLodProbe(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(-762, -399, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.rig.update = () => {
      g.camera.position.set(-771, 27.4, -431.8);
      g.camera.lookAt(-763.5, 23.5, -421.4);
    };
    g.player.avatar.root.visible = false;
    g.time.paused = true;
  });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60_000 * T });
  await until(key => {
    const { world, terrain, buildings } = window.game;
    return world.isAreaLoaded(-762, -399, 600) && world.lodDone && !world.pendingApply && !terrain.uploading &&
      buildings.tiles.has(key) && buildings.lodTiles.some(t => t.key === key);
  }, key);
  const fitted = await page.evaluate(({ key, ridges }) => {
    const b = window.game.buildings;
    const { mesh: block, range } = window.iprLodBlock(key);
    function has(raw, start, count, [x, y, z]) {
      const p = window.iprLodView(raw);
      for (let i = start; i < start + count; i++) {
        if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) < .18 && Math.abs(p.getY(i) - y) < .08) return true;
      }
      return false;
    }
    return ridges.map(ridge => ({
      near: b.tiles.get(key).meshes.some(m => has(m.geometry.attributes.position, 0, m.geometry.attributes.position.count, ridge)),
      far: has(block.geometry.attributes.position, range.vertexStart, range.vertexCount, ridge),
    }));
  }, { key, ridges });
  assert.deepEqual(fitted, ridges.map(() => ({ near: withRoofs, far: withRoofs })));

  for (const [light, hour] of [['den', 13], ['noc', 22]]) {
    await page.evaluate(hour => { window.game.time.seconds = hour * 3600; }, hour);
    await until(night => night ? window.game.buildings.night.value > .7 : window.game.buildings.night.value < .05, light === 'noc');
    for (const mode of ['lod0', 'lod1', 'prolnuti']) {
      const shot = await page.evaluate(({ key, mode, samples }) => {
        const g = window.game, b = g.buildings, c = g.camera, r = g.renderer;
        c.position.set(-771, 27.4, -431.8);
        c.lookAt(-763.5, 23.5, -421.4);
        c.updateMatrixWorld(true);
        const tile = b.tiles.get(key);
        const { rect } = g.world.tiles.get(key);
        const lodCamera = c.position.clone();
        if (mode === 'lod1') lodCamera.y = b.doorEnd + 100;
        if (mode === 'prolnuti') lodCamera.set(rect.minX - b.doorEnd + 14, 32, (rect.minZ + rect.maxZ) / 2);
        b.updateLod(lodCamera, 1800, b.doorEnd);
        const near = tile.meshes.some(m => m.visible), far = window.iprLodBlock(key).visible;
        const blend = b.activeDoors.find(d => d.key === key)?.steps ?? null;
        if (near !== (mode !== 'lod1') || far !== (mode !== 'lod0') ||
            (mode === 'prolnuti' && (blend === null || blend <= 0 || blend >= 16))) {
          throw new Error(JSON.stringify({ mode, near, far, blend }));
        }
        r.render(g.scene, c);
        const canvas = r.domElement;
        const gl = r.getContext();
        const pixels = new Uint8Array(8);
        const rgb = Object.fromEntries(Object.entries(samples).map(([label, [x, y]]) => {
          // Dva sousední pixely zachytí obě úrovně v rastru prolnutí.
          gl.readPixels(x, canvas.height - 1 - y, 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          return [label, [[...pixels.slice(0, 3)], [...pixels.slice(4, 7)]]];
        }));
        return { png: canvas.toDataURL('image/png').split(',')[1], near, far, blend, night: b.night.value, rgb };
      }, { key, mode, samples });
      const { png, ...observation } = shot;
      writeFileSync(join(out, `${light}-${mode}.png`), Buffer.from(png, 'base64'));
      console.log(light, mode, JSON.stringify(observation));
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
