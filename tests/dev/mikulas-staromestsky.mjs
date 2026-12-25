// Stejné kamery na main (--baseline) a na větvi. Datum i počasí nastavuje fixed-views.
import { toLatLon } from '../../tools/lib/proj.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';

const baseline = process.argv.includes('--baseline');
const views = [
  ['namesti', ...toLatLon(0, 0), ...toLatLon(-99.81, -44.75), -0.215, 0.1],
  ['pruceli', ...toLatLon(-90, -7), ...toLatLon(-101, -45), -0.54, 0.1],
  ['parizska', ...toLatLon(-57, -42), ...toLatLon(-99.81, -44.75), -0.43, 0.1],
  ['letna', ...toLatLon(-259, -785), ...toLatLon(-99.81, -44.75), 0.035, 0.1, 68],
  ['hrad', ...toLatLon(-1610, -315), ...toLatLon(-99.81, -44.75), 0.035, 0.1, 110],
];

await shootViews({
  views, out: pos[0] ?? 'test-results/mikulas-staromestsky', only: pos.slice(1).length ? pos.slice(1) : undefined,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  async prepareView(page, name) {
    // Čelní záběr z místa předlohy je blízko, proto širší objektiv, shodně v obou revizích.
    await page.evaluate((name) => {
      const g = window.game;
      g.settings.fov = name === 'pruceli' ? 72 : name === 'hrad' ? 40 : 62;
      g.camera.fov = g.settings.fov;
      g.camera.updateProjectionMatrix();
    }, name);
    if (baseline) return;
    await page.waitForFunction(() => {
      const l = window.game.landmarks;
      return Number.isFinite(l.towerOrigin('mikulasOldTown')) && l.farProxies.get('mikulasOldTown')?.hidden;
    }, null, { timeout: 60_000 });
    if (name === 'namesti') {
      const routes = await page.evaluate(() => {
        const c = window.game.collision;
        const segment = (x, z, tx, tz) => {
          const y = c.groundAt(x, z).y + 1.4;
          return c.rayDistance(x, z, tx, tz, y) - Math.hypot(tx - x, tz - z);
        };
        return {
          parizska: segment(-74, -28, -74, -76),
          uRadnice: segment(-132, -25, -104, -25),
          portal: segment(-99, -18, -99, -43),
        };
      });
      if (routes.parizska < -0.05 || routes.uRadnice < -0.05 || routes.portal > -1) {
        throw new Error(`Kolize okolí kostela: ${JSON.stringify(routes)}`);
      }
      console.log('Pařížská a U Radnice průchozí, portál zastaví paprsek');
    }
    const check = await page.evaluate((name) => {
      const g = window.game, l = g.landmarks;
      const t = l.sites.find((s) => s.name === 'Svatý Mikuláš na Starém Městě');
      const e = l.batches.withLod.find(({ matrix }) => matrix.elements[12] === t.x && matrix.elements[14] === t.z);
      if (!t.placed || e?.level !== (name === 'hrad' ? 2 : name === 'letna' ? 1 : 0)) return null;
      // Výřez kolem věží a tamburu. Projekce sama nestačí: dům nebo strom by je mohl zakrývat.
      const peak = e.center.clone().set(t.x, l.towerOrigin('mikulasOldTown') + 35, t.z).project(g.camera);
      const r = g.renderer, gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const x = Math.round((peak.x / 2 + 0.5) * w), y = Math.round((peak.y / 2 + 0.5) * h);
      const rx = e.level > 0 ? 42 : 180, ry = e.level > 0 ? 35 : 140;
      const x0 = Math.max(0, x - rx), y0 = Math.max(0, y - ry);
      const width = Math.min(w, x + rx) - x0, height = Math.min(h, y + ry) - y0;
      if (width <= 0 || height <= 0 || peak.z >= 1) return null;
      const sample = () => {
        const pixels = new Uint8Array(width * height * 4);
        r.render(g.scene, g.camera);
        const { calls, triangles } = r.info.render;
        gl.readPixels(x0, y0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return { calls, triangles, pixels };
      };
      const on = sample();
      l.batches.setVisible(e, false);
      try {
        const off = sample();
        let pixels = 0;
        for (let i = 0; i < on.pixels.length; i += 4) {
          if (Math.abs(on.pixels[i] - off.pixels[i]) + Math.abs(on.pixels[i + 1] - off.pixels[i + 1])
            + Math.abs(on.pixels[i + 2] - off.pixels[i + 2]) > 40) pixels++;
        }
        return { pixels, calls: on.calls - off.calls, tris: on.triangles - off.triangles };
      } finally {
        l.batches.setVisible(e, true);
      }
    }, name);
    if (!check || check.pixels < (name === 'letna' || name === 'hrad' ? 80 : 300)) {
      throw new Error(`${name}: kostel není v záběru v očekávaném LOD (${JSON.stringify(check)})`);
    }
    if (check.calls !== 0 || check.tris <= 0 || check.tris > 4000) {
      throw new Error(`${name}: model překročil rozpočet (${JSON.stringify(check)})`);
    }
    console.log(`${name}: ${check.pixels} px modelu, +${check.calls} draw callů a +${check.tris} trojúhelníků ve stejném snímku`);
  },
});
