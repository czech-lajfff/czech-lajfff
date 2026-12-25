// npm run verify:browser -- nova-scena-plast
// NOVA_SCENA_BASELINE=1: srovnávací snímky z revize před zavedením pláště Nové scény.
import assert from 'node:assert/strict';
import { checkRenderer, T } from '../lib/browser.mjs';
import { shootViews } from './lib/fixed-views.mjs';

const baseline = process.env.NOVA_SCENA_BASELINE === '1';
const views = [
  // D05 z denního auditu a stejné stanoviště jako v nd-galerie.mjs.
  ['d05', 50.0813416, 14.4140339, 50.0806044, 14.4137824, -.13, .08],
  ['piazzetta', 50.08089, 14.41434, 50.08120, 14.41435, -.32, .08],
  ['sikmo-od-zastavky', 50.08138, 14.41389, 50.08119, 14.41443, -.29, .08],
];

await shootViews({
  views,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: process.env.NOVA_SCENA_OUT ?? 'test-results/nova-scena-plast',
  prepareView: async (page, name) => {
    if (name === 'd05') await checkRenderer(page);
    await page.evaluate(() => { window.game.settings.fov = 62; });
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 &&
        g.world.pendingApply === 0 && !g.terrain.uploading;
    }, null, { timeout: 60000 * T });
    if (baseline) return;
    const walls = await page.evaluate(async () => {
      const { PROFILE_FLAG } = await import('/src/world/modernFacadeProfile.ts');
      const { NOVA_SCENA_FACADE } = await import('/src/world/novaScenaFacade.ts');
      // Čteme atribut skutečně vygenerovaných kvadrantů, ne jen výsledek lookupu.
      const walls = {};
      for (const mesh of window.game.buildings.group.children) {
        if (!mesh.visible || !mesh.name.startsWith('btile:')) continue;
        const values = mesh.geometry.getAttribute('aFac').array;
        let n = 0;
        for (let i = 2; i < values.length; i += 4) {
          if (Math.floor(values[i] / PROFILE_FLAG) === NOVA_SCENA_FACADE.code) n++;
        }
        const tile = mesh.name.split(':')[1];
        if (n > 0) walls[tile] = (walls[tile] ?? 0) + n / 4;
      }
      return walls;
    });
    assert.deepEqual(walls, { '-2,1': 16, '-1,1': 46 }, `Jiný rozsah profilovaných stěn (${name})`);
    console.log(`${name}: 62 stěn se společným kódem pláště`);
  },
});
