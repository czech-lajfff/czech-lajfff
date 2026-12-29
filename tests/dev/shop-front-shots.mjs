// Parter (#209): kamery 01 a 07 z auditu III (#521), stejný čas i počasí.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal, BBOX } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

// ID, poloha očí (lat/lon), azimut od severu (°), sklon dolů (°), výška nad terénem (m).
const views = [
  ['01-dlouha', 50.09057, 14.42576, 254, -7, 1.7],
  ['07-krymska', 50.070778, 14.450722, 340, -5, 1.7],
];
const args = process.argv.slice(2);
const baseline = args.includes('--baseline');
const out = args.find(a => !a.startsWith('--')) ?? 'test-results/shop-front-shots';

// Konce stěn z dlaždic 0,-1 a 4,3 (aby se test nevázal na dynamické postavy/značky ani na barvu obrazu).
const edges = {
  '01-dlouha': [
    [[318, -349.6, 338.2, -357.9], 1], // 2319986: provozovna u nároží v záběru
    [[332.3, -335.5, 354.6, -343.1], 2], // 36988729: sousední průčelí, dvě provozovny
  ],
  '07-krymska': [
    [[2115.5, 1835.5, 2122.5, 1825.5], 1], // 49724013: potvrzený komerční bok
    [[2128.9, 1844.6, 2115.5, 1835.5], 0], // totéž nároží, neověřená strana
  ],
};
mkdirSync(out, { recursive: true });

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Datum auditu (11. 12. 2026), fixováno na 12:00 SEČ nezávisle na hodinách hostitele.
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+01:00'));
  const url = gameUrl({ title: true });
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  if (await page.locator('#title-modes').isHidden()) await page.click('[aria-controls="title-modes"]');
  await page.click('[data-mode="real-life"]');
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.city.weather.force('clear', 999, true);
    g.city.weather.snowCover = g.city.weather.wet = 0;
  });

  for (const [id, lat, lon, azimuth, pitch, height] of views) {
    if (lat < BBOX.south || lat > BBOX.north || lon < BBOX.west || lon > BBOX.east) {
      throw new Error(`${id}: stanoviště mimo výřez Prahy`);
    }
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
    await waitForSim(page, 8, Math.max(30_000, (8) * 6000));
    if (!baseline) await page.evaluate(async (edges) => {
      const { SHOP_PACK_TAG, SHOP_PACK_MIN } = await import('/src/world/shopFrontPlan.ts');
      for (const [[ax, az, bx, bz], doors] of edges) {
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), matches = new Set();
        window.game.scene.getObjectByName('buildings').traverse(({ geometry }) => {
          const g = geometry?.attributes;
          if (!g?.aFac) return;
          for (let i = 0; i < g.position.count; i++) {
            const x = g.position.getX(i) - ax, z = g.position.getZ(i) - az;
            const along = (x * dx + z * dz) / len;
            if (along < -0.02 || along > len + 0.02 || Math.abs(x * dz - z * dx) / len > 0.02) continue;
            const nx = g.normal.getX(i), nz = g.normal.getZ(i);
            if (Math.abs(nx * dz - nz * dx) < len * 0.999 || g.aFac.getY(i) > 0) continue;
            matches.add(g.aFac.getZ(i));
          }
        });
        if (!matches.size) throw new Error('Kontrolní fasáda chybí.');
        const actual = [...matches].filter(f => f >= SHOP_PACK_MIN);
        if (!doors && actual.length) throw new Error('Výloha na nedoložené straně nároží.');
        if (!doors) continue;
        if (actual.length !== 1) throw new Error('Na hraně chybí jednoznačný plán parteru.');
        let mask = (new Uint32Array(new Float32Array(actual).buffer)[0] - SHOP_PACK_TAG) >>> 12;
        const cells = [];
        for (; mask; mask >>>= 2) cells.push(mask & 3);
        if (cells.filter(c => c === 2).length !== doors || !cells.includes(1) ||
            !cells.some(c => c === 0 || c === 3)) {
          throw new Error('Plán nemá očekávané vstupy, výlohy a předěl: ' + cells.join(','));
        }
      }
    }, edges[id]);
    await page.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg', quality: 87 });
    const sample = await page.evaluate(() => {
      const g = window.game, r = g.renderer, auto = r.shadowMap.autoUpdate;
      const { live, today, hour } = g.time;
      if (!live || today.y !== 2026 || today.m !== 12 || today.d !== 11 || hour !== 12) {
        throw new Error('Herní hodiny nejsou v živém režimu dne auditu.');
      }
      r.shadowMap.autoUpdate = false;
      r.info.autoReset = true;
      r.render(g.scene, g.camera);
      const { calls, triangles } = r.info.render;
      r.shadowMap.autoUpdate = auto;
      return { calls, triangles, fogFar: Math.round(g.scene.fog.far), eyeY: g.camera.position.y.toFixed(1) };
    });
    console.log(id, sample);
  }
  if (errors.length) throw new Error(`Chyby v konzoli:\n${errors.join('\n')}`);
  console.log('✓ Bez chyb v konzoli.');
} finally {
  await browser.close();
}
