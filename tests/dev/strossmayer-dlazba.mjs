// D12 z denního auditu #416 a kolmý pohled přes masku, šev a tramvajovou trať.
// GAME_URL=… node tests/dev/strossmayer-dlazba.mjs [výstup] [--baseline]
import assert from 'node:assert/strict';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { checkRenderer, T } from '../lib/browser.mjs';
import { shootViews } from './lib/fixed-views.mjs';

const baseline = process.argv.includes('--baseline');
const out = process.argv.slice(2).find((s) => !s.startsWith('--')) ?? 'test-results/strossmayer-dlazba';
const top = toLatLon(940, -1254);
const down = Math.PI / 2 - 0.0001;
const views = [
  ['d12', 50.098722, 14.434556, 50.09889, 14.43305, -0.055, 0.08],
  ['kolmo', ...top, ...toLatLon(940, -1260), down, 0.08, 46],
  ...[150, 250, 600].flatMap((height) => [0, 0.37].map((dx, i) =>
    [`let-${height}-${i + 1}`, ...toLatLon(940 + dx, -1248), ...toLatLon(940 + dx, -1260), down, 0.08, height])),
];

// Tentýž snímek dvakrát, s vypnutou silniční dávkou nebo detailem země.
function pixelDifference(page, mode, points) {
  return page.evaluate(({ mode, points }) => {
    const g = window.game, r = g.renderer, gl = r.getContext();
    const roads = g.roads.meshes.group, detail = g.terrain.uniforms.uDetailOn;
    const auto = r.shadowMap.autoUpdate, detailOn = detail.value, visible = roads.visible;
    if (mode === 'detail') {
      const box = g.terrain.detail?.rect;
      if (!detailOn || !box || points.some(([x, z]) => x <= box.minX || x >= box.maxX || z <= box.minZ || z >= box.maxZ)) {
        throw new Error('Zkouška průletu vyžaduje načtený detail předpolí');
      }
    }
    const pixels = points.map(([x, z]) => {
      const p = g.camera.position.clone().set(x, g.terrain.heightAt(x, z), z).project(g.camera);
      const px = Math.floor((p.x + 1) * gl.drawingBufferWidth / 2), py = Math.floor((p.y + 1) * gl.drawingBufferHeight / 2);
      if (px < 0 || px >= gl.drawingBufferWidth || py < 0 || py >= gl.drawingBufferHeight) throw new Error('Vzorek mimo obraz');
      return [px, py];
    });
    const sample = () => {
      r.render(g.scene, g.camera);
      return pixels.map(([x, y]) => {
        const rgba = new Uint8Array(4);
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        return [...rgba.slice(0, 3)];
      });
    };
    r.shadowMap.autoUpdate = false;
    try {
      const shown = sample();
      if (mode === 'detail') detail.value = 0; else roads.visible = false;
      const hidden = sample();
      return shown.map((a, i) => Math.max(...a.map((v, j) => Math.abs(v - hidden[i][j]))));
    } finally {
      detail.value = detailOn;
      roads.visible = visible;
      r.shadowMap.autoUpdate = auto;
    }
  }, { mode, points });
}

await shootViews({
  views, states: [{ label: 'den', date: '2026-06-15', hour: 13 }], out, cols: 2,
  async prepareView(page, name) {
    await page.evaluate(() => { window.game.settings.fov = 62; });
    if (name.startsWith('let-')) {
      const [, height, shot] = name.split('-').map(Number);
      await page.evaluate(([height, dx]) => {
        const g = window.game, x = 940 + dx, z = -1248;
        const y = g.terrain.heightAt(x, z) + height;
        g.rig.update = () => {
          g.camera.position.set(x, y, z);
          g.camera.lookAt(x, y - 100, z - 0.01);
        };
      }, [height, shot === 1 ? 0 : 0.37]);
      if (!baseline) {
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const delta = Math.max(...await pixelDifference(page, 'detail',
          [[937, -1252], [938, -1250], [939, -1248], [940, -1246], [941, -1252]]));
        assert.ok(delta <= 3, `Let ${height} m, záběr ${shot}: odchylka od přehledového tónu ${delta}/255`);
        console.log(`✓ let ${height} m, záběr ${shot}: odchylka od přehledového tónu ${delta}/255`);
      }
      return;
    }
    if (name === 'kolmo' && !baseline) {
      // Nasnímat skutečný výstup shaderu s geometrií silnic a bez ní. Vnitřkem masky
      // vedou tři pěšiny; jejich vypnutí už nesmí změnit žádný z těchto vzorků.
      await page.waitForFunction(() => window.game.camera.position.y === 46);
      const delta = await pixelDifference(page, 'roads', [
        [938.7, -1253.5], [940, -1249.5], [941.6, -1245], [942.9, -1242], [940.3, -1247.2], [944.5, -1245.4],
        [936.25, -1262.25], [936.25, -1241.75],
      ]);
      const inside = Math.max(...delta.slice(0, -2)), outside = Math.max(...delta.slice(-2));
      assert.ok(inside <= 3 && outside >= 5, `Překryv silniční dávky v masce ${inside}/255, mimo masku ${outside}/255`);
      console.log('✓ pěšiny nepřekrývají rastr, silniční dávka mimo masku se kreslí');
    }
    if (name !== 'd12') return;
    await checkRenderer(page);
    await page.waitForFunction(() => window.game.world.isAreaLoaded(940, -1254, 100), null, { timeout: 60_000 * T });
    const rgb = await page.evaluate(async () => {
      const w = window.game.world;
      // Výřezy téže světové plochy: společná hustota 2 px/m, různý počátek, levý končí na x=940.
      const paint = async (minX, px) => {
        const { tex } = await w.paintDetail({ minX, minZ: -1280, maxX: minX + px / 2, maxZ: -1280 + px / 2 }, px);
        if (!tex) throw new Error('Worker nevrátil texturu země');
        tex.map.close();
        const data = new Uint8Array(tex.rgba);
        return (x, z) => {
          const i = 4 * (Math.floor((z + 1280) * 2) * px + Math.floor((x - minX) * 2));
          return Array.from(data.subarray(i, i + 3));
        };
      };
      const full = await paint(908, 128), left = await paint(876, 128), right = await paint(940, 128);
      const seam = [];
      for (let z = -1253.75; z <= -1242.25; z += 0.5) {
        seam.push([full(939.75, z), left(939.75, z)], [full(940.25, z), right(940.25, z)]);
      }
      const raster = [];
      for (let x = 935.25; x < 943; x += 0.5) raster.push(full(x, -1250.75)[0]);
      return { seam, raster, rail: full(936.25, -1262.25), road: full(936.25, -1241.75), bed: full(958.25, -1245.25) };
    });
    // Canvas na hraně plátna kvantuje krytí trochu jinak než uprostřed. Změna fáze by
    // zde naopak vyrobila rozdíl srovnatelný s kontrastem celého pásku.
    const deltas = rgb.seam.flatMap(([a, b]) => a.map((v, i) => Math.abs(v - b[i])));
    const delta = Math.max(...deltas), mean = deltas.reduce((a, b) => a + b, 0) / deltas.length;
    assert.ok(delta <= 20 && mean <= 5, `Šev textur: největší rozdíl ${delta}/255, průměr ${mean.toFixed(1)}/255`);
    assert.deepEqual(rgb.rail, [106, 101, 96], 'Barva tramvajového pásu');
    assert.deepEqual(rgb.road, [107, 106, 104], 'Barva vozovky');
    assert.deepEqual(rgb.bed, [168, 80, 110], 'Barva záhonu');
    if (!baseline) {
      const hi = Math.max(...rgb.raster), lo = Math.min(...rgb.raster);
      assert.ok(hi >= 200 && hi - lo >= 25, `Rastr obsahuje světlé pole a tmavé pásky (${lo}–${hi})`);
    }
    console.log('✓ šev výřezů, tramvajový pás, vozovka a záhon' + (baseline ? '' : ', kontrast rastru'));
  },
});
