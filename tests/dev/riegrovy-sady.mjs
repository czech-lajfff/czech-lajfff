// Stanoviště 12 převzaté z tests/dev/audit-3.mjs (PR #521) a boční kontrola průhledu.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

// ID, poloha očí (lat/lon), azimut od severu (°), sklon dolů (°), výška nad terénem (m).
const views = [
  ['12-riegrovy', 50.079714, 14.440258, 292.5, 2, 1.7],
  ['jihozapad', 50.079681, 14.440006, 297.5265, 2, 1.7], // foto ESC0601
  ['severovychod', 50.079805, 14.440225, 292.5, 2, 1.7],
];
const out = process.env.RIEG_SHOTS ?? 'test-results/riegrovy-sady';
const baseline = process.env.RIEG_BASELINE === '1';
const [sampleX, sampleZ] = toLocal(50.079780, 14.439738);
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Datum auditu (11. 12. 2026), fixováno na 12:00 SEČ nezávisle na hodinách hostitele.
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+01:00'));
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.time.paused = true;
    const r = g.renderer, sm = r.shadowMap, render = sm.render.bind(sm);
    sm.render = (...args) => {
      const { calls, triangles } = r.info.render;
      render(...args);
      window.riegShadow = { calls: r.info.render.calls - calls, triangles: r.info.render.triangles - triangles };
    };
  });

  const states = [
    ['prosinec', [2026, 12, 11], views.slice(0, 1)],
    ['cerven', [2026, 6, 15], views],
  ];
  for (const [season, date, cameras] of states) {
    await page.evaluate(date => {
      const g = window.game, w = g.city.weather;
      g.time.setDate(...date);
      g.time.seconds = 12 * 3600;
      w.force('clear', 999, true);
      w.snowCover = w.wet = 0;
    }, date);
    for (const [id, lat, lon, azimuth, pitch, height] of cameras) {
      await page.evaluate(([x, z, azimuth, pitch, height]) => {
        const g = window.game;
        const yaw = (180 - azimuth) * Math.PI / 180;
        g.player.spawn(x, z, yaw);
        g.player.avatar.root.visible = false;
        g.rig.yaw = yaw;
        g.rig.update = () => {
          const eyeY = g.terrain.heightAt(x, z) + height;
          g.camera.position.set(x, eyeY, z);
          g.camera.lookAt(x + Math.sin(yaw) * 10, eyeY - Math.tan(pitch * Math.PI / 180) * 10, z + Math.cos(yaw) * 10);
        };
      }, [...toLocal(lat, lon), azimuth, pitch, height]);
      await page.waitForFunction(() => {
        const g = window.game, p = g.camera.position;
        const { missing, total } = g.world.missingAround(p.x, p.z);
        return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy;
      }, null, { timeout: 60000 * T });
      await waitForSim(page, 0.7, Math.max(30_000, (0.7) * 6000));
      const sample = await page.evaluate(({ sampleX, sampleZ, baseline }) => {
        const g = window.game, r = g.renderer, p = g.camera.position;
        const dir = g.camera.getWorldDirection(p.clone());
        const frontY = g.terrain.heightAt(p.x + dir.x * 40, p.z + dir.z * 40);
        if (p.y - frontY < 6) throw new Error('Kamera nestojí nad svahem louky.');
        const tile = g.treeTiles.get('2,1')?.children[0];
        if (!tile?.userData.total) throw new Error('Dlaždice s parkovou výsadbou není načtená.');
        const a = tile.instanceMatrix.array;
        let newGrowth = 0;
        // Nezávislý vzorek uvnitř koridoru; pevné stromy a živé ploty jsou před indexem fixed.
        for (let i = tile.userData.fixed; i < tile.userData.total; i++) {
          if (Math.abs(a[16 * i + 12] - sampleX) < 5 && Math.abs(a[16 * i + 14] - sampleZ) < 5) newGrowth++;
        }
        if (baseline && !newGrowth) throw new Error('V kontrolním vzorku main chybí procedurální strom.');
        if (!baseline && newGrowth) throw new Error(`Procedurální výsadba ve vzorku průhledu: ${newGrowth}`);

        // Samostatná čísla stromů: provoz a chodci mezi běhy kolísají i při stejném herním čase.
        const treeMain = { calls: 0, triangles: 0 }, treeShadow = { calls: 0, triangles: 0 };
        const hooks = [];
        const watch = (mesh, before, after, acc) => {
          const prevBefore = mesh[before], prevAfter = mesh[after];
          let c = 0, t = 0;
          mesh[before] = (...args) => {
            prevBefore.apply(mesh, args);
            ({ calls: c, triangles: t } = r.info.render);
          };
          mesh[after] = (...args) => {
            acc.calls += r.info.render.calls - c;
            acc.triangles += r.info.render.triangles - t;
            prevAfter.apply(mesh, args);
          };
          hooks.push(() => { mesh[before] = prevBefore; mesh[after] = prevAfter; });
        };
        const trees = [...g.treeRings.rings, ...g.trees.children.map(group => group.children[0])];
        for (const mesh of trees) {
          watch(mesh, 'onBeforeRender', 'onAfterRender', treeMain);
          watch(mesh, 'onBeforeShadow', 'onAfterShadow', treeShadow);
        }
        r.render(g.scene, g.camera);
        hooks.forEach(restore => restore());
        const { calls, triangles } = r.info.render;
        return { main: { calls, triangles }, shadow: window.riegShadow, treeMain, treeShadow, newGrowth,
          eyeY: p.y.toFixed(1), frontY: frontY.toFixed(1) };
      }, { sampleX, sampleZ, baseline });
      await page.screenshot({ path: `${out}/${id}-${season}.jpg`, type: 'jpeg', quality: 87 });
      console.log(id, season, JSON.stringify(sample));
    }
  }
  if (errors.length) throw new Error(`Chyby v konzoli:\n${errors.join('\n')}`);
  console.log('✓ Bez chyb v konzoli.');
} finally {
  await browser.close();
}
