// Kamery 03, 04 a kontrolní 01 převzaté beze změny z denního auditu #492.
// npm run verify:browser -- moderni-fasady-husinecka-krizikova
// FACADE_BASELINE=1 vypne kontrolu nových kódů pro snímky z main.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';

const views = [
  ['03-husinecka', 50.08492, 14.44509, 50.08494, 14.44577, 1036009616, 1],
  ['04-krizikova', 50.09250, 14.45078, 50.09224, 14.45069, 49340948, 2],
  ['01-manesova', 50.07868, 14.43703, 50.07812, 14.43960, 32524249, 0],
];
const baseline = process.env.FACADE_BASELINE === '1';
const out = process.env.FACADE_OUT ?? 'test-results/moderni-fasady-husinecka-krizikova';
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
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
  await page.evaluate(() => {
    const g = window.game;
    g.city.weather.force('clear', 24);
    g.city.weather.snowCover = 0;
    g.city.weather.wet = 0;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.player.avatar.root.visible = false;
  });
  const flag = baseline ? Infinity : await page.evaluate(async () =>
    (await import('/src/world/modernFacadeProfile.ts')).PROFILE_FLAG);
  for (const [name, lat, lon, targetLat, targetLon, id, code] of views) {
    console.log('Kamera:', name);
    const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(targetLat, targetLon);
    await page.evaluate(([x, z, tx, tz]) => {
      const g = window.game;
      g.player.spawn(x, z, Math.atan2(tx - x, tz - z));
      g.rig.update = () => {
        const y = g.collision.groundAt(x, z).y + 1.65;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(tx, y, tz);
      };
    }, [x, z, tx, tz]);
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 &&
        g.world.pendingApply === 0 && !g.terrain.uploading;
    }, null, { timeout: 60000 * T });
    const stats = await page.evaluate(async ({ id, flag, code, baseline }) => {
      const g = window.game, w = g.city.weather;
      await g.waitSim(2);
      if (!g.time.live || g.time.format() !== '12:00' || g.time.today.y !== 2026 || g.time.today.m !== 12 || g.time.today.d !== 11 ||
          w.kind !== 'clear' || w.snowCover > 0.001 || w.wet > 0.001) throw new Error('Jiný čas, počasí nebo stav povrchů.');
      const tile = [...g.world.tiles.values()].find(t => t.infos.some(b => b.rec.id === id));
      if (!tile) throw new Error('Chybí očekávaný obrys ' + id);
      const { rec: { p }, top } = tile.infos.find(b => b.rec.id === id);
      // Zkontrolovat přenesené vrcholy skutečného meshe z workeru, ne opětovné volání klasifikátoru.
      const meshes = g.buildings.group.children.filter(m => m.visible && m.name.startsWith('btile:' + tile.key + ':'));
      let walls = 0, short = 0;
      for (const m of meshes) {
        const pos = m.geometry.getAttribute('position'), fac = m.geometry.getAttribute('aFac');
        for (let j = 0; j < pos.count; j++) {
          const y = fac.getY(j), len = fac.getZ(j);
          if (y <= 0 || len < 0 || Math.floor(len / flag) !== (baseline ? 0 : code)) continue;
          if (code === 0) {
            const packed = fac.getW(j);
            const style = Math.floor((packed < 0 ? (-packed % 160000) / 20 : packed) / 800);
            if (style < 1 || style > 6) continue;
          }
          if (!baseline && code && Math.abs(pos.getY(j) - top) > 0.01) continue;
          for (let i = 0; i < p.length; i += 2) {
            if (Math.abs(pos.getX(j) - p[i]) > 0.002 || Math.abs(pos.getZ(j) - p[i + 1]) > 0.002) continue;
            walls++;
            if (!baseline && code && len % flag < 5) short++;
            break;
          }
        }
      }
      const { calls, triangles } = g.renderer.info.render;
      return { calls, triangles, walls, short };
    }, { id, flag, code, baseline });
    assert.ok(stats.walls > 0, `Chybí vrcholy očekávaného pláště (${name}).`);
    if (!baseline && code === 2) assert.ok(stats.short > 0, 'Krátká hrana ztratila profil.');
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 90 });
    console.log(name, stats);
  }
  assert.deepEqual(errors, []);
  console.log('Bez chyb v konzoli.');
} finally {
  await browser.close();
}
