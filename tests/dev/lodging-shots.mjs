// Pevný čas, kamera i počasí pro A/B; main používá původní obecný hotel namísto nových pokojů.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.env.LODGING_SHOTS ?? 'test-results/lodging-2';
const mode = process.argv.includes('--main') ? 'main' : 'v2';
const browser = await launchBrowser();
mkdirSync(out, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 680 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 });
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 16 * 3600;
    g.time.paused = true;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.hud.notify = () => {};
  });
  const capture = async (name, meshName) => {
    await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
    const stats = await page.evaluate(meshName => {
      const g = window.game, r = g.renderer, auto = r.shadowMap.autoUpdate, scene = g.interiors.scene ?? g.scene;
      r.shadowMap.autoUpdate = false;
      r.render(scene, g.camera);
      const { calls, triangles } = r.info.render;
      const meshes = scene.children.filter(o => o.isMesh && o.visible && (o.name === meshName ||
        (meshName === 'interior:furniture' && o.material.type === 'MeshBasicMaterial')));
      const staticTris = meshes.reduce((n, o) => n + (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3, 0);
      r.shadowMap.autoUpdate = auto;
      return { calls, triangles, staticCalls: meshes.length, staticTris };
    }, meshName);
    if (name !== 'camp') assert.ok(stats.staticCalls > 0, 'V záběru musí být pokoj');
    console.log(`${name} ${mode}: ${JSON.stringify(stats)}`);
    await page.screenshot({ path: `${out}/${name}-${mode}.jpg`, type: 'jpeg', quality: 91 });
  };
  for (const kind of ['hostel', 'guest_house', 'botel', 'apartment']) {
    await page.evaluate(({ kind, mode }) => {
      const g = window.game;
      const { y, m, d } = g.time.today;
      g.lodging.load({ v: 2, id: -1, kind, day: Date.UTC(y, m - 1, d) / 86400000, nights: 1, paid: true });
      g.interiors.enter(mode === 'main' ? 'hotel' : `lodging:${kind}`, '', g.player.pos.x, g.player.pos.z, 42);
    }, { kind, mode });
    await page.waitForFunction(() => window.game.interiors.scene && !window.game.fading);
    await page.evaluate(kind => {
      const g = window.game;
      g.player.avatar.root.visible = false;
      g.rig.update = () => {
        g.camera.position.set(.56, 1.78, 2.26);
        g.camera.lookAt(kind === 'apartment' ? .92 : -.15, .81, -2.35);
      };
    }, kind);
    // Na větvi by neplatný klíč hráče vyvedl z demonstračního interiéru.
    await capture(kind, mode === 'main' ? 'interior:furniture' : 'lodging:room');
    await page.evaluate(() => window.game.interiors.exit());
  }
  await page.evaluate(async () => {
    const g = window.game, { toLocal } = await import('/src/geo/proj.ts');
    const [px, pz] = toLocal(50.1171782, 14.4271570);
    const x = px + 6, z = pz + 12;
    g.player.spawn(x + 2.1, z + 4.7);
    g.rig.update = () => {
      const y = g.terrain.heightAt(x + 2.1, z + 4.7);
      g.camera.position.set(x + 2.1, y + 1.82, z + 4.7);
      g.camera.lookAt(x, g.terrain.heightAt(x, z - 1.65) + .75, z - 1.65);
    };
  });
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return g.world.isAreaLoaded(p.x, p.z, 500) && g.world.pendingApply === 0;
  }, null, { timeout: 60_000 * T });
  if (mode === 'v2') await page.waitForFunction(() => window.game.scene.getObjectByName('lodging:tent')?.visible);
  await capture('camp', 'lodging:tent');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
