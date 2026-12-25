// Sv. Voršila na Národní: stejná poloha a směr jako fotografický záběr ŠJů (Wikimedia Commons).
// MAIN_REF=1 pořizuje srovnatelný snímek OSM bloku z mainu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/vorsila';
const reference = process.env.MAIN_REF === '1';
const captureSet = process.env.VORSILA_SHOTS === '1';
mkdirSync(out, { recursive: true });

// Commons uvádí polohu 50.081750, 14.416389 a směr 230°. Svislé zorné pole odpovídá
// širokoúhlému objektivu fotografie; výška oka je herní standard chodce.
const [eyeX, eyeZ] = toLocal(50.08175, 14.416389);
const azimuth = (230 * Math.PI) / 180;
const distance = 42;
const targetX = eyeX + Math.sin(azimuth) * distance;
const targetZ = eyeZ - Math.cos(azimuth) * distance;

// Vlastní rámec kostela (osa x je po délce, západ → východ; průčelí míří k −z).
// Fotopohled používá zveřejněné souřadnice ŠJů, ostatní tři kamery jsou pevně ve stejném rámci.
const center = [-386.1898, 683.6333];
const siteAngle = -0.233735;
const localToWorld = (x, z) => [
  center[0] + x * Math.cos(siteAngle) - z * Math.sin(siteAngle),
  center[1] + x * Math.sin(siteAngle) + z * Math.cos(siteAngle),
];
const localView = (name, eye, target) => {
  const [x, z] = localToWorld(eye[0], eye[1]);
  const [tx, tz] = localToWorld(target[0], target[1]);
  return { name, eyeX: x, eyeZ: z, targetX: tx, targetZ: tz };
};
const views = [
  { name: 'sjů', eyeX, eyeZ, targetX, targetZ },
  localView('vorsilska-vychod', [34, -22], [0, -8.7]),
  localView('narodni-divadlo-zapad', [-38, -22], [-1, -8.8]),
  localView('naproti-kolmo', [-2.5, -32], [-2.5, -9.8]),
];

const url = gameUrl();
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page, { buttonTimeout: 60000 * T });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 * T });
  await page.evaluate(({ eyeX, eyeZ, targetX, targetZ }) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 15 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(eyeX, eyeZ, 0);
    g.player.avatar.root.visible = false;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
    window.__vorsilaView = { eyeX, eyeZ, targetX, targetZ };
    window.__vorsilaSetTimeAndView = (view, hour) => {
      g.time.seconds = hour * 3600;
      window.__vorsilaView = view;
    };
    g.rig.update = () => {
      const view = window.__vorsilaView;
      const floor = g.terrain.heightAt(view.eyeX, view.eyeZ);
      const lookFloor = g.terrain.heightAt(view.targetX, view.targetZ);
      g.camera.position.set(view.eyeX, floor + 2.4, view.eyeZ);
      g.camera.lookAt(view.targetX, lookFloor + 8, view.targetZ);
      g.camera.fov = 43;
      g.camera.updateProjectionMatrix();
      g.camera.updateMatrixWorld();
    };
    g.renderer.setAnimationLoop((t) => g.frame(t));
  }, { eyeX, eyeZ, targetX, targetZ });

  await page.waitForFunction(({ eyeX, eyeZ, reference }) => {
    const g = window.game;
    const loaded = g.world.isAreaLoaded(eyeX, eyeZ, 500) && !g.world.lodPending && !g.terrain.uploading;
    if (!loaded) return false;
    if (reference) return true;
    return g.landmarks.sites.some((s) => s.name === 'Kostel sv. Voršily' && s.placed === true);
  }, { eyeX, eyeZ, reference }, { timeout: 120000 * T });

  if (reference) {
    assert.equal(await page.evaluate(() => window.game.landmarks.sites.some((s) => s.name === 'Kostel sv. Voršily')),
      false, 'hlavní větev má pouze obecnou hmotu OSM');
  } else {
    await page.waitForFunction(() => {
      const g = window.game;
      const site = g.landmarks.sites.find((s) => s.name === 'Kostel sv. Voršily');
      const exact = site && g.landmarks.batches.withLod.find((e) =>
        Math.abs(e.matrix.elements[12] - site.x) < 0.01 && Math.abs(e.matrix.elements[14] - site.z) < 0.01);
      return g.landmarks.farProxies.get('stUrsula')?.hidden && exact && !exact.hidden && !exact.handoff;
    }, null, { timeout: 30000 * T });
    const lod = await page.evaluate(() => {
      const g = window.game;
      const site = g.landmarks.sites.find((s) => s.name === 'Kostel sv. Voršily');
      const entry = g.landmarks.batches.withLod.find((e) =>
        Math.abs(e.matrix.elements[12] - site.x) < 0.01 && Math.abs(e.matrix.elements[14] - site.z) < 0.01);
      if (!entry) return null;
      const levels = [];
      for (const level of [0, 1, 2]) {
        g.landmarks.forceLod = level;
        g.landmarks.updateLod(g.camera.position, 1);
        levels.push(entry.level);
      }
      g.landmarks.forceLod = null;
      g.landmarks.updateLod(g.camera.position, 1);
      return { levels, count: entry.levels, placed: site.placed };
    });
    assert.deepEqual(lod, { levels: [0, 1, 2], count: 3, placed: true }, 'vlastní model používá tři úrovně LOD');
  }

  const capture = async (view, hour, path) => {
    await page.evaluate(({ view, hour }) => window.__vorsilaSetTimeAndView(view, hour), { view, hour });
    await page.waitForTimeout(650 * T);
    const metrics = await page.evaluate(() => {
      const g = window.game;
      g.rig.update();
      g.camera.updateProjectionMatrix();
      g.camera.updateMatrixWorld();
      g.renderer.shadowMap.autoUpdate = false;
      g.renderer.info.autoReset = true;
      g.renderer.render(g.scene, g.camera);
      const result = { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
      g.renderer.shadowMap.autoUpdate = true;
      return result;
    });
    if (!reference) {
      assert.ok(metrics.calls <= 150, `${view.name}: ${metrics.calls} draw callů > 150`);
      assert.ok(metrics.triangles <= 400000, `${view.name}: ${metrics.triangles} trojúhelníků > 400 000`);
    }
    await page.screenshot({ path, type: 'jpeg', quality: 92 });
    return metrics;
  };

  let metrics;
  if (captureSet) {
    for (const view of views) {
      for (const [label, hour] of [['den', 15], ['noc', 23]]) {
        const path = `${out}/${view.name}-${label}.jpg`;
        metrics = await capture(view, hour, path);
        console.log(`${view.name} · ${label}: ${metrics.calls} draw, ${metrics.triangles} tris.`);
      }
    }
  } else {
    metrics = await capture(views[0], 15, `${out}/pruceli-den.jpg`);
  }
  assert.deepEqual(errors, [], 'bez chyb v konzoli');
  console.log(`${reference ? 'Main / OSM' : 'Vlastní model'}: ${metrics.calls} draw, ${metrics.triangles} tris; bez chyb v konzoli.`);
} finally {
  await browser.close();
}
