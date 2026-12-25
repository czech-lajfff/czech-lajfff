// Browser test for continuous commercial frontages by day and after dark. Fixed cameras are reused for before/after shots.
// Usage: GAME_URL=http://localhost:5173/ node tests/dev/commercial-frontage.mjs [output directory]
//   PW_GL=mesa xvfb-run -a -s '-screen 0 1400x900x24' node tests/dev/commercial-frontage.mjs
import { pos, shootViews } from './lib/fixed-views.mjs';

const diagnostic = process.argv.includes('--diagnostic');
const audited = new Set(['prikope', 'vaclavske', 'narodni', 'andel', 'vinohradska', 'dejvicka', 'korunni']);
const SHOP_FULL_FRONT_FLAG = 0x10000000;

await shootViews({
  out: pos[0] ?? 'test-results/commercial-frontage',
  only: pos[1]?.split(','),
  metricsPath: `${pos[0] ?? 'test-results/commercial-frontage'}/metrics.json`,
  diagnosticsPath: `${pos[0] ?? 'test-results/commercial-frontage'}/diagnostics.json`,
  cols: 2,
  moving: false,
  settle: 1,
  states: [
    { label: 'den', date: '2026-10-10', hour: 13 },
    { label: 'noc', date: '2026-10-10', hour: 20 },
  ],
  prepareView: async (page, name, state) => {
    const result = await page.evaluate(async (SHOP_FULL_FRONT_FLAG) => {
      const { SHOP_ENTRANCE, SHOP_MAX_BAYS, SHOP_PACK_MIN, SHOP_PACK_TAG } = await import('/src/world/shopFrontPlan.ts');
      const { bayCount } = await import('/src/world/facade.ts');
      const g = window.game, center = g.player.pos, plans = new Map(), radius2 = 75 * 75;
      const floats = new Float32Array(1), bits = new Uint32Array(floats.buffer);
      const planKinds = (packed) => {
        floats[0] = packed;
        const data = bits[0] - SHOP_PACK_TAG, length = (data & 0xfff) * 0.05;
        const count = Math.min(SHOP_MAX_BAYS, bayCount(length));
        return Array.from({ length: count }, (_, i) => (data >>> (12 + 2 * i)) & 3);
      };
      for (const tile of g.buildings.tiles.values()) for (const mesh of tile.meshes) {
        const geo = mesh.geometry, pos = geo.attributes.position?.array, fac = geo.attributes.aFac?.array;
        if (!pos || !fac) continue;
        for (let i = 0; i < pos.length / 3; i++) {
          const x = pos[i * 3], z = pos[i * 3 + 2], packed = fac[i * 4 + 2];
          if (packed < SHOP_PACK_MIN || (x - center.x) ** 2 + (z - center.z) ** 2 > radius2) continue;
          const key = Math.round(packed), prior = plans.get(key);
          if (!prior) {
            floats[0] = packed;
            const data = bits[0] - SHOP_PACK_TAG;
            plans.set(key, { kinds: planKinds(packed), full: !!(data & SHOP_FULL_FRONT_FLAG) });
          }
        }
      }
      let full = 0, shops = 0;
      for (const plan of plans.values()) {
        const { kinds } = plan;
        const doors = kinds.filter((kind) => kind === SHOP_ENTRANCE).length;
        shops += doors > 0 ? 1 : 0;
        if (plan.full) full++;
      }
      return { plans: plans.size, shops, full };
    }, SHOP_FULL_FRONT_FLAG);
    console.log(`${name} ${state.label}: ${result.full} full frontages / ${result.plans} shop plans`);
    if (!diagnostic && audited.has(name) && result.full === 0)
      throw new Error(`${name}: no continuous shop frontage was built near the camera.`);
  },
  views: [
    ['prikope', 50.084751, 14.424170, 50.084948, 14.424607, 0.02, 0.08],
    ['vaclavske', 50.083826, 14.423800, 50.084086, 14.423598, 0.02, 0.08],
    ['narodni', 50.082006, 14.417374, 50.082087, 14.418000, 0.02, 0.08],
    ['andel', 50.071200, 14.404304, 50.070793, 14.404388, 0.02, 0.08],
    ['vinohradska', 50.077739, 14.459305, 50.077699, 14.459934, 0.02, 0.08],
    ['manesova', 50.077882, 14.446174, 50.077840, 14.446809, 0.02, 0.08],
    ['dejvicka', 50.099858, 14.396855, 50.099652, 14.397122, 0.02, 0.08],
    ['delnicka', 50.103298, 14.448488, 50.103235, 14.449119, 0.02, 0.08],
    ['krizikova', 50.093149, 14.453765, 50.093213, 14.454395, 0.02, 0.08],
    ['korunni', 50.075422, 14.443461, 50.075353, 14.444091, 0.02, 0.08],
  ],
});
