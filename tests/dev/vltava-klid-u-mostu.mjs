// D07 (denní audit), Mánesův most od hladiny a výšky 150/250 m. Spusť proti oběma verzím se
// stejnými argumenty. Výchozí jasno, 15. 6. 2026, 13 h, medium; --weather=rain,fog,snow,
// --date=RRRR-MM-DD, --hour=13, --wind=2,14 a --only=<předpony kamer> vyberou další scénu.
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer } from '../lib/browser.mjs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const bridge = [50.089514, 14.412860];
const eye = [50.090035, 14.412776];
const weathers = arg('weather', 'clear').split(',');
const date = arg('date', '2026-06-15');
const hour = Number(arg('hour', 13));
const winds = arg('wind', '2,14').split(',').map(Number);
assert.ok(winds.every(ms => Number.isFinite(ms) && ms >= 0 && ms <= 16), 'Zadej vítr od 0 do 16 m/s');
let rendererChecked = false;
await shootViews({
  views: [
    ['d07-letna', 50.093508, 14.412539, 50.088, 14.413, 0.10, 0.08, 68],
    ['manesuv-od-hladiny', ...eye, ...bridge, 0.035, 0, 3.2],
    ['nad-rekou-150', 50.093508, 14.412539, 50.088, 14.413, 0.34, 0, 150],
    ['nad-rekou-250', 50.093508, 14.412539, 50.088, 14.413, 0.50, 0, 250],
  ],
  states: weathers.flatMap(weather => winds.map(ms => ({
    label: `${weathers.length > 1 ? weather + '-' : ''}vitr-${ms}`, date, hour, ms, weather,
    snow: weather === 'snow' ? 0.8 : 0, wet: weather === 'rain' ? 0.8 : 0,
  }))),
  out: pos[0] ?? 'test-results/vltava-klid-u-mostu',
  only: arg('only')?.split(','),
  prepareView: async (page, name, { ms, weather }) => {
    const [x, z] = toLocal(...bridge), [ex, ez] = toLocal(...eye);
    if (!rendererChecked) { await checkRenderer(page); rendererChecked = true; }
    const result = await page.evaluate(async ({ fov, ms, weather, x, z, ex, ez }) => {
      const g = window.game, u = g.water.uniforms;
      g.city.weather.force(weather, 999, true);
      g.settings.fov = fov;
      g.camera.fov = fov;
      g.camera.updateProjectionMatrix();
      if (!g.__originalLighting) g.__originalLighting = g.applyViewLighting.bind(g);
      // Každý snímek dostane stejnou fázi a směr, mění se jen amplituda a bílé čepičky.
      const wave = 0.26 + ms * 0.03, caps = Math.max(0, (ms - 8) / 9);
      g.applyViewLighting = (...a) => {
        g.__originalLighting(...a);
        u.uTime.value = 42;
        u.uWave.value.set(0, 0, wave, caps);
        u.uWaveDir.value.set(0.6, 0.8);
      };
      await g.waitSim(0.25);
      const { width, height, data } = u.uDetail.value.image;
      const b = u.uAtlas.value;
      const texel = (col, row) => data[(row * width + col) * 2 + 1];
      const green = (px, pz) => {
        const u = (px - b.x) * b.z * width - 0.5, v = (pz - b.y) * b.w * height - 0.5;
        const col = Math.floor(u), row = Math.floor(v), fx = u - col, fy = v - row;
        const top = texel(col, row) * (1 - fx) + texel(col + 1, row) * fx;
        const bottom = texel(col, row + 1) * (1 - fx) + texel(col + 1, row + 1) * fx;
        return top * (1 - fy) + bottom * fy;
      };
      // Řez od otevřené vody pod most; filtrovaný G kanál stejně jako v materiálu.
      const scan = Array.from({ length: 121 }, (_, i) => green(ex + (x - ex) * i * 0.01, ez + (z - ez) * i * 0.01));
      return { applied: u.uWave.value.z === wave && u.uWave.value.w === caps, scan, weather: g.city.weather.type };
    }, { fov: name === 'd07-letna' ? 29 : name.startsWith('nad-rekou') ? 40 : 50, ms, weather, x, z, ex, ez });
    assert.ok(result.applied, 'Vynucený vítr se nepředal vodnímu shaderu');
    assert.equal(result.weather, weather, 'Vynucené počasí se nepoužilo');
    assert.ok(result.scan.slice(0, 25).every(g => g === 0), 'Otevřený proud nemá být v masce mostu');
    const edge = result.scan.findIndex(g => g >= 126);
    assert.ok(edge > 0, `Maska nezasahuje pod Mánesův most (max. ${Math.max(...result.scan)})`);
    assert.ok(result.scan.slice(0, edge).filter(g => g > 0).length >= 3, 'Přechod masky musí mít penumbru');
  },
});
