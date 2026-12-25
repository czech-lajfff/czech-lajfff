// Fixed eye-height audit of plaza/sidewalk materials in daylight, moonlight and rain.
// Usage: GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a -s '-screen 0 1400x900x24' node tests/dev/ground-surfaces.mjs <output>
import assert from 'node:assert/strict';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const taggedPlaces = new Map([
  ['na-prikope', [927243539, 'sett', 'mosaic']],
  ['letna', [1423061297, 'sett', 'sett']],
  ['andel', [899864603, 'paving_stones', 'paving']],
  ['dejvice', [790975034, 'paving_stones', 'paving']],
  ['narodni', [27804723, 'paving_stones', 'paving']],
  ['karlovo', [30986196, 'sett', 'sett']],
  ['nam-republiky', [179172289, 'paving_stones', 'paving']],
  ['hastalske', [1367828717, 'sett', 'mosaic']],
]);

const only = pos[1]?.split(',');
const stateFilter = arg('state', null);
const walk = arg('walk', '0') === '1';
const out = pos[0] ?? 'test-results/ground-surfaces';
const checked = new Set();
const failures = [];
await shootViews({
  out,
  only,
  cols: 3,
  prepareView: async (page, name, state) => {
    await page.evaluate(() => {
      window.game.rig.firstPerson = true;
      window.game.player.avatar.root.visible = false;
    });
    if (walk && name === 'hastalske-foto' && state.label === 'den') {
      const start = await page.evaluate(() => {
        const g = window.game;
        return [g.player.pos.x, g.player.pos.z];
      });
      try {
        for (let frame = 0; frame < 7; frame++) {
          if (frame) await page.evaluate(async () => {
            const g = window.game;
            g.input.setVirtual('KeyA', 1);
            await g.waitSim(0.5);
            g.input.setVirtual('KeyA', 0);
          });
          await page.screenshot({ path: `${out}/hastalske-chuze-${frame}.jpg`, type: 'jpeg', quality: 95 });
        }
      } finally {
        await page.evaluate(() => window.game.input.setVirtual('KeyA', 0));
      }
      const distance = await page.evaluate(([x, z]) => {
        const p = window.game.player.pos;
        return Math.hypot(p.x - x, p.z - z);
      }, start);
      assert.ok(distance >= 2, `chůze přes hranu dala jen ${distance.toFixed(2)} m`);
      console.log(`Haštalské náměstí: sedm snímků chůze, ${distance.toFixed(2)} m`);
    }
    if (state.label !== 'den' || !taggedPlaces.has(name) || checked.has(name)) return;
    const [id, surface, style] = taggedPlaces.get(name);
    const result = await page.evaluate(async () => {
      const { groundSurfaceStyle, groundSurfaceTag } = await import('/src/world/groundSurface.ts');
      const g = window.game, p = g.player.pos;
      const areas = g.world.tilesNear(p.x, p.z, 1).flatMap(t => t.data.areas);
      return areas.map(a => ({ id: a.id, k: a.k, surface: groundSurfaceTag(a.id), style: groundSurfaceStyle(a) }));
    });
    if (result.some(a => a.k === 'plaza' && !a.style)) failures.push(`${name}: plocha náměstí nemá podkladový povrch`);
    const area = result.find(a => a.id === id);
    if (!area) failures.push(`${name}: plocha OSM ${id} se nenačetla`);
    else {
      if (area.surface !== surface) failures.push(`${name}: povrch ${area.surface} místo ${surface}`);
      if (area.style !== style) failures.push(`${name}: styl ${area.style} místo ${style}`);
    }
    checked.add(name);
  },
  states: [
    { label: 'den', date: '2026-06-15', hour: 13, weather: 'clear', wet: 0 },
    { label: 'noc', date: '2026-06-15', hour: 22, weather: 'clear', wet: 0 },
    { label: 'dest', date: '2026-06-15', hour: 13, weather: 'rain', wet: 0.9 },
  ].filter(state => !stateFilter || state.label === stateFilter),
  views: [
    ['na-prikope', 50.087035, 14.427960, 50.086905, 14.427820, 0.16, 0.5],
    ['vaclavske', 50.08425, 14.42340, 50.08378, 14.42408, 0.17, 0.5],
    ['letna', 50.09217, 14.41174, 50.09222, 14.4118, 0.31, 0.5],
    ['andel', 50.06984, 14.40092, 50.0699, 14.401, 0.31, 0.5],
    ['dejvice', 50.09706, 14.39966, 50.0971, 14.39972, 0.31, 0.5],
    ['narodni', 50.08101, 14.41432, 50.08106, 14.41438, 0.31, 0.5],
    ['karlovo', 50.07842, 14.42114, 50.07847, 14.4212, 0.31, 0.5],
    ['nam-republiky', 50.08923, 14.42916, 50.08957, 14.42896, 0.18, 0.5],
    ['hastalske', 50.09051, 14.42277, 50.09056, 14.42283, 0.31, 0.5],
    ['hastalske-foto', 50.091389, 14.424639, 50.091331, 14.424691, 0.26, 0.5],
    ['u-obecniho-dvora', 50.09055, 14.4235, 50.0906, 14.42356, 0.31, 0.5],
  ],
});
const expected = !stateFilter || stateFilter === 'den'
  ? [...taggedPlaces.keys()].filter(name => !only || only.some(prefix => name.startsWith(prefix))).length : 0;
assert.equal(checked.size, expected, 'načetly se všechny očekávané OSM plochy');
assert.deepEqual(failures, [], failures.join('\n'));
