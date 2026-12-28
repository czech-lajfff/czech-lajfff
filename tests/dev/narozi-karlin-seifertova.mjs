// Kamery 02/05 z denního auditu #492: stejný bod a azimut, sklon nahoru pro celou střechu.
// npm run verify:browser -- narozi-karlin-seifertova
// CORNER_BASELINE=1: pouze A/B snímky na main.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';

const views = [
  ['02-seifertova', 50.08478, 14.44749, 50.08471, 14.44758, 30386870, '3,0', 20, 24, 1888.35, 318.85],
  ['05-karlinske', 50.09198, 14.44857, 50.09211, 14.44878, 42148562, '3,-2', 21, 23, 1965.45, -512.85],
];
const baseline = process.env.CORNER_BASELINE === '1';
const out = process.env.CORNER_OUT ?? 'test-results/narozi-karlin-seifertova';
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
  await installIprLodProbe(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+01:00'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('mode', 'real-life');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 * T });
  const usualFov = await page.evaluate(() => {
    const g = window.game;
    g.city.weather.force('clear', 24);
    g.city.weather.snowCover = 0;
    g.city.weather.wet = 0;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.player.avatar.root.visible = false;
    return g.settings.fov;
  });
  const flag = baseline ? 8192 : await page.evaluate(async () =>
    (await import('/src/world/modernFacadeProfile.ts')).PROFILE_FLAG);
  for (const [name, lat, lon, targetLat, targetLon, id, key, facadeCode, roofCode, cx, cz] of views) {
    const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(targetLat, targetLon);
    await page.evaluate(({ x, z, tx, tz, usualFov }) => {
      const g = window.game;
      g.settings.fov = usualFov;
      g.player.spawn(x, z, Math.atan2(tx - x, tz - z));
      g.rig.update = () => {
        const y = g.collision.groundAt(x, z).y + 1.65;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(tx, y + 0.33 * Math.hypot(tx - x, tz - z), tz);
      };
    }, { x, z, tx, tz, usualFov });
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 &&
        g.world.pendingApply === 0 && !g.terrain.uploading;
    }, null, { timeout: 60000 * T });
    const check = { id, key, cx, cz, facadeCode, roofCode, flag };
    const near = await page.evaluate(async ({ id, key, cx, cz, facadeCode, roofCode, flag, baseline }) => {
      const g = window.game, w = g.city.weather;
      await g.waitSim(2);
      if (!g.time.live || g.time.format() !== '12:00' || g.time.today.m !== 12 || g.time.today.d !== 11 ||
          w.kind !== 'clear' || w.snowCover > 0.001 || w.wet > 0.001) throw new Error('Změna času nebo počasí.');
      const tile = g.world.tiles.get(key);
      const info = tile?.infos.find(b => b.rec.id === id);
      if (!info) throw new Error('Chybí očekávaný obrys ' + id);
      const meshes = g.buildings.group.children.filter(m => m.visible && m.name.startsWith('btile:' + key + ':'));
      let facade = 0, roof = 0, peak = -Infinity;
      const edges = new Map();
      for (const m of meshes) {
        const p = m.geometry.getAttribute('position'), a = m.geometry.getAttribute('aFac');
        for (let j = 0; j < p.count; j++) {
          const code = Math.floor(a.getZ(j) / flag);
          const x = p.getX(j), y = p.getY(j), z = p.getZ(j);
          if (code === facadeCode || (facadeCode === 21 && code === 22)) {
            facade++;
            const u = a.getX(j), len = a.getZ(j) % flag;
            if (a.getY(j) <= 0) {
              const k = [x, z, u, a.getZ(j)].join(',');
              edges.set(k, { x, z, u, len, nx: m.geometry.attributes.normal.getX(j), nz: m.geometry.attributes.normal.getZ(j) });
            }
          }
          if (code === roofCode) roof++;
          if (Math.hypot(x - cx, z - cz) < 3.4) peak = Math.max(peak, y);
        }
      }
      const rays = [];
      if (!baseline) for (const a of edges.values()) {
        if (a.u !== 0) continue;
        // Test středu každého vysokého oblouku a středu zavřeného čela, ve výšce hráče.
        const b = [...edges.values()].find(b => Math.abs(b.u - a.len) < 0.035 && Math.abs(b.nx - a.nx) < 0.001 &&
          Math.abs(b.nz - a.nz) < 0.001 && Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - a.len) < 0.035);
        if (!b) continue;
        const bays = facadeCode === 21 ? Math.max(1, Math.round(a.len / 4)) : 1;
        for (let i = 0; i < bays; i++) {
          const t = (i + 0.5) / bays, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          const sx = x + a.nx * 0.75, sz = z + a.nz * 0.75;
          const y = g.collision.groundAt(sx, sz).y + 1.15;
          rays.push(g.collision.rayDistance(sx, sz, x - a.nx * 0.75, z - a.nz * 0.75, y));
        }
      }
      const sign = (tile.signs ?? []).some(s => Math.hypot(s.x - cx, s.z - cz) < 3.1);
      return { facade, roof, peak, rays, sign, base: info.base };
    }, { ...check, baseline });
    if (!baseline) {
      assert.equal(near.facade, facadeCode === 21 ? 16 : 4, name + ': rozsah profilu uličních hran');
      assert.ok(near.roof >= 4, name + ': nový detail není ve viditelné dávce LOD0');
      assert.equal(near.sign, false, name + ': štít z odvozené výlohy');
      assert.equal(near.rays.length, facadeCode === 21 ? 16 : 1);
      assert.ok(near.rays.every(d => Math.abs(d - 0.75) < 0.02), name + ': nečekaně průchozí otvor');
    }
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 91 });

    const farPeaks = [];
    for (const [lv, distance] of [[1, 1180], [2, 2550]]) {
      await page.evaluate(({ x, z, cx, cz, base, distance }) => {
        const g = window.game;
        const dx = x - cx, dz = z - cz, r = distance / Math.hypot(dx, dz);
        g.settings.fov = 4 * 1180 / distance;
        g.rig.update = () => {
          g.camera.position.set(cx + dx * r, base + 405 * distance / 1180, cz + dz * r);
          g.camera.lookAt(cx, base + 16, cz);
        };
      }, { x, z, cx, cz, base: near.base, distance });
      await page.waitForFunction(({ key, lv }) => {
        const g = window.game, row = g.buildings.lodTiles.find(t => t.key === key);
        return row?.ids[lv - 1] >= 0 &&
          row.ids.every((id, i) => id < 0 || g.buildings.lod[i].getVisibleAt(id) === (i === lv - 1)) &&
          !g.buildings.group.children.some(m => m.visible && m.name.startsWith('btile:' + key + ':'));
      }, { key, lv }, { timeout: 20000 * T });
      const farPeak = await page.evaluate(({ key, cx, cz, lv }) => {
        const g = window.game, tile = g.buildings.lodTiles.find(t => t.key === key);
        const mesh = g.buildings.lod[lv - 1], p = window.iprLodView(mesh.geometry.attributes.position);
        const r = mesh.getGeometryRangeAt(mesh.getGeometryIdAt(tile.ids[lv - 1]));
        let axis = -Infinity;
        for (let i = r.vertexStart; i < r.vertexStart + r.vertexCount; i++) {
          // Hrot v ose nástavce nebo bubnu. Nestačí stejně vysoká běžná plochá střecha vedle něj.
          if (Math.hypot(p.getX(i) - cx, p.getZ(i) - cz) < 0.18) axis = Math.max(axis, p.getY(i));
        }
        return axis;
      }, { key, cx, cz, lv });
      if (!baseline) assert.ok(Math.abs(near.peak - farPeak) < 1.6,
        `${name}: chybí nárožní zakončení v ose nebo skáče při LOD0 → LOD${lv} (${near.peak} → ${farPeak})`);
      farPeaks.push(farPeak.toFixed(2));
      await page.screenshot({ path: `${out}/${name}-lod${lv === 2 ? '2' : ''}.jpg`, type: 'jpeg', quality: 91 });
    }
    console.log(name, 'LOD0/LOD1/LOD2:', near.peak.toFixed(2), ...farPeaks, 'm;', near.rays.length, 'blokovaných paprsků');
  }
  assert.deepEqual(errors, []);
  console.log('Bez chyb v konzoli.');
} finally {
  await browser.close();
}
