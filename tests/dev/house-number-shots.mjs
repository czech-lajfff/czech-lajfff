// Po přestavbě dat: GAME_URL=… PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/house-number-shots.mjs
// Main bez tabulek: stejný příkaz s --baseline. První argument určuje výstupní adresář.
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const views = [
  ['stare-mesto', 50.08601484, 14.42104416, 50.08603864, 14.42103676, 0, 0],
  ['vinohrady', 50.07785463, 14.44842610, 50.07783043, 14.44842897, 0, 0],
  ['karlin', 50.09315324, 14.45943904, 50.09317503, 14.45945567, 0, 0],
];
const labels = {
  'stare-mesto': ['475', '1'],
  vinohrady: ['1552', '94'],
  karlin: ['526', '4'],
};
const baseline = process.argv.includes('--baseline');

await shootViews({
  views,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }, { label: 'noc', date: '2026-06-15', hour: 23 }],
  out: pos[0] ?? 'test-results/cisla-domu',
  only: arg('only')?.split(','),
  async prepareView(page, name) {
    const [, lat, lon, tLat, tLon] = views.find(v => v[0] === name);
    await page.evaluate(({ at, to }) => {
      const g = window.game;
      g.rig.update = () => {
        const y = g.collision.groundAt(...at).y + 1.94;
        g.camera.position.set(at[0], y, at[1]);
        g.camera.lookAt(to[0], y + 0.06, to[1]);
      };
    }, { at: toLocal(lat, lon), to: toLocal(tLat, tLon) });
    if (baseline) return;
    await page.waitForFunction(({ pair, to }) => {
      const s = window.game.shopSigns;
      const plates = s.activeNumbers?.filter(p => Math.hypot(p.x - to[0], p.z - to[1]) < 4) ?? [];
      return s.mesh.visible && !s.mesh.castShadow && !Array.isArray(s.mesh.material)
        && pair.every((text, i) => plates.some(p => p.text === text && p.blue === Boolean(i)))
        && s.activeNumbers.every(p => window.game.camera.position.distanceToSquared(p) < 37 ** 2);
    }, { pair: labels[name], to: toLocal(tLat, tLon) }, { timeout: 15_000 });
  },
});
