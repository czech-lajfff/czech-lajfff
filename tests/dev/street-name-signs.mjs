// Tři pevné pohledy na nároží ve dne a v noci; --baseline jen pro referenční main bez tabulí.
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { checkRenderer } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const only = arg('only', '');
const baseline = process.argv.includes('--baseline');
const coexist = process.argv.includes('--coexist'); // zkušební sloučení s #516
const views = [
  ['stare-mesto', 50.08610956, 14.41623099, 50.08609294, 14.41617909, -0.37, 0.05],
  ['vinohrady', 50.07817532, 14.43615058, 50.07821004, 14.43617173, -0.37, 0.05],
  ['karlin', 50.09270378, 14.45232236, 50.09267306, 14.45235524, -0.37, 0.05],
];
let rendererChecked = false;
const expected = {
  'stare-mesto': ['Liliová', ...toLocal(50.08609294, 14.41617909)],
  vinohrady: ['Vinohradská', ...toLocal(50.07821004, 14.43617173)],
  karlin: ['Křižíkova', ...toLocal(50.09267306, 14.45235524)],
};

await shootViews({
  views,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }, { label: 'noc', date: '2026-06-15', hour: 23 }],
  out: pos[0] ?? 'test-results/street-name-signs',
  only: only ? only.split(',') : null,
  prepareView: async (page, name, state) => {
    if (!rendererChecked) { await checkRenderer(page); rendererChecked = true; }
    if (baseline) return;
    await page.waitForFunction(([street, x, z]) => {
      const n = window.game.furniture.streetNames;
      return n?.mesh.visible && n.drawn.some((p) => p.name === street && Math.hypot(p.x - x, p.z - z) < 1.5);
    }, expected[name], { timeout: 30000 }).catch(async (err) => {
      console.log(await page.evaluate(() => window.game.furniture.streetNames?.drawn));
      throw err;
    });
    await page.waitForFunction((night) => {
      const { defines } = window.game.furniture.streetNames.mesh.material;
      return ('NIGHT_ON' in defines) === night;
    }, state.label === 'noc');
    const good = await page.evaluate(async () => {
      const { plaqueHitsAddress, plaqueHitsShop, plaquesOverlap } = await import('/src/roads/streetNameLayout.ts');
      const g = window.game, n = g.furniture.streetNames;
      const mesh = n.mesh, r = g.renderer;
      const tiles = g.world.tilesNear(g.camera.position.x, g.camera.position.z, 170);
      if (mesh.castShadow || mesh.geometry.index.count !== n.drawn.length * 6
        || !n.drawn.every((p, i) => Math.hypot(p.x - g.camera.position.x, p.y - g.camera.position.y, p.z - g.camera.position.z) <= 42.1
          && !n.drawn.slice(0, i).some((q) => plaquesOverlap(p, q))
          && !tiles.some((t) => t.signs?.some((q) => plaqueHitsShop(p, q)) || t.houseNumbers?.some((q) => plaqueHitsAddress(p, q))))) return false;
      const before = mesh.onBeforeRender, after = mesh.onAfterRender, auto = r.shadowMap.autoUpdate;
      let start = 0, calls = 0;
      try {
        r.shadowMap.autoUpdate = false;
        mesh.onBeforeRender = () => { start = r.info.render.calls; };
        mesh.onAfterRender = () => { calls += r.info.render.calls - start; };
        r.render(g.scene, g.camera);
        return calls === 1;
      } finally {
        r.shadowMap.autoUpdate = auto;
        mesh.onBeforeRender = before;
        mesh.onAfterRender = after;
      }
    });
    if (!good) throw new Error('Dávka má překryv, překročila dosah/počet trojúhelníků, vrhá stín nebo se nekreslí jedním voláním.');
    if (coexist && name === 'stare-mesto' && state.label === 'den') {
      const result = await page.evaluate(async ([street, x, z]) => {
        const { plaqueHitsAddress } = await import('/src/roads/streetNameLayout.ts');
        const g = window.game, n = g.furniture.streetNames;
        if (!Array.isArray(g.shopSigns.activeNumbers)) throw new Error('Režim --coexist potřebuje větev #516.');
        const p = n.drawn.find((s) => s.name === street && Math.hypot(s.x - x, s.z - z) < 1.5);
        const tile = [...n.cells.values()].find((c) => c.signs.some((s) => s.label === p.label && s.x === p.x && s.z === p.z)).buildings[0];
        const old = tile.houseNumbers;
        // Dvě čísla na stejném nároží jako už osazená uliční tabule. Na plochém parteru
        // nepřekážejí; při zmenšení výškového odstupu (např. ve svahu) mají čísla přednost.
        const number = { x: p.x, z: p.z, nx: p.nx, nz: p.nz, y: p.y - 0.25, blue: false, text: '148' };
        const blue = { ...number, y: number.y - 0.27, blue: true, text: '12a' };
        const update = () => { g.world.version++; n.setGraph(n.graph); };
        try {
          tile.houseNumbers = [...(old ?? []), { ...number, y: p.y - 1.65 }, { ...blue, y: p.y - 1.92 }];
          update();
          await g.waitSim(0.65);
          if (!n.drawn.some((q) => q.label === p.label && q.x === p.x && q.z === p.z)
            || !g.shopSigns.activeNumbers.includes(tile.houseNumbers.at(-1))) return false;
          tile.houseNumbers = [...(old ?? []), number, blue];
          update();
          await g.waitSim(0.65);
          return g.shopSigns.activeNumbers.includes(number) && g.shopSigns.activeNumbers.includes(blue)
            && n.drawn.every((q) => !plaqueHitsAddress(q, number) && !plaqueHitsAddress(q, blue));
        } finally {
          tile.houseNumbers = old;
          update();
        }
      }, expected[name]);
      if (!result) throw new Error('Uliční tabule a červené/modré číslo na nároží se nepodařilo osadit bez překryvu.');
      console.log('✓ Souběh s #516: běžná výška zachová obě vrstvy, při kolizi mají domovní čísla přednost.');
    }
  },
});
