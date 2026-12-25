// Vltava a nábřeží (#212): Karlův most, Smetanovo nábřeží, Rašínovo nábřeží, Novotného lávka, řeka z výšky
// 600 m a Hrad ze Smetanova nábřeží v noci. Pevná kamera, 15. 9. 2026, ve 14 h a ve 21 h, jasno, kvalita medium.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/river-shots.mjs [výstupní složka] [filtr míst]
//   [--date=2026-09-15] [--quality=medium]; PW_GL=mesa → Mesa pod xvfb-run (cloud, CI)
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

let banksChecked = false;
let bridgeApproachChecked = false;
const baseline = process.argv.includes('--baseline'); // main-fotky: očekávaný obraz před opravou smí projít
async function checkBankPaint(page) {
  if (banksChecked) return;
  const result = await page.evaluate(async () => {
    const { paintGround } = await import('/src/world/groundPaint.ts');
    const c = new OffscreenCanvas(200, 100), g = c.getContext('2d', { willReadFrequently: true });
    const area = (id, k, p) => ({ id, k, p: new Float32Array(p) });
    paintGround(g, { minX: 0, minZ: 0, maxX: 20, maxZ: 10 }, 200, {
      areas: [area(1, 'grass', [0, 0, 20, 0, 20, 10, 0, 10]), area(2, 'water', [2, 0, 18, 0, 18, 10, 2, 10])],
      roads: [], rails: [], buildings: [], heightAt: x => x < 7 ? -1 : x < 10 ? 0.4 : 2, waterLevelAt: () => 0,
    });
    const px = x => [...g.getImageData(x * 10, 50, 1, 1).data];
    return { water: px(3), wet: px(8), land: px(12) };
  });
  const lum = ([r, g, b]) => r * 0.2126 + g * 0.7152 + b * 0.0722;
  if (!(result.water[2] > result.water[1] && result.land[1] > result.land[2] && lum(result.wet) < lum(result.land) * 0.8)) {
    throw new Error(`Břeh se nemaluje podle hladiny: ${JSON.stringify(result)}`);
  }
  banksChecked = true;
}
async function checkTrojaApproach(page) {
  if (bridgeApproachChecked) return;
  const result = await page.evaluate(() => {
    const g = window.game, t = g.terrain, bridges = g.collision.bridges;
    const x = 246.2, z = -2840.5, water = t.waterLevelAt(x, z), deck = bridges.deckAt(x, z);
    const lx = 251.4624, lz = -2859.7953, landing = bridges.deckAt(lx, lz), ground = t.heightAt(lx, lz);
    return { water, deck, landing, ground };
  });
  if (result.deck === null || Math.abs(result.deck - result.water - 7.15) > 0.5 ||
      result.landing === null || Math.abs(result.landing - result.ground) > 1.0) {
    throw new Error(`Trojská lávka nemá hladinový profil a nájezd: ${JSON.stringify(result)}`);
  }
  bridgeApproachChecked = true;
}

// --state=noc|den zkrátí cílené srovnání; P2 má při něm v obou verzích stejnou polohu a rychlost.
await shootViews({
  prepareView: async (page, name, state) => {
    if (!baseline) { await checkBankPaint(page); await checkTrojaApproach(page); }
    if (name.startsWith('odraz-') && state.label === 'noc') {
      await page.evaluate(async () => {
        const g = window.game;
        await g.waitSim(0.8);
        const lights = g.water.lights;
        if (!lights) return; // stejné kamery i na referenčním main bez atlasu
        const data = lights.texture.image.data;
        if (![0, 1].every(c => data.some((v, i) => (i % 2 === c) && v > 0)))
          throw Error('V atlasu chybí lampy nebo nasvícené památky');
      });
    }
    if (name === 'odraz-hrad' && state.label === 'noc' && await page.evaluate(() => !!window.game.water.lights)) {
      const frozen = await page.evaluate(() => {
        const g = window.game;
        g.photoMode.open();
        return [g.water.uniforms.uTime.value, JSON.stringify(g.water.wakes.ferry.points)];
      });
      try {
        const slider = (id, value) => page.locator('#studio-' + id).evaluate((el, v) => {
          el.value = v; el.dispatchEvent(new Event('input'));
        }, value);
        await slider('time', '720');
        await page.waitForFunction(() => window.game.water.uniforms.uRiverLamp.value === 0);
        await slider('x', '12');
        await slider('time', '0');
        await page.waitForFunction(() => {
          const g = window.game;
          return g.water.uniforms.uRiverLamp.value > 0.9 && g.water.lights.eye.distanceTo(g.photoMode.camera.position) < 1;
        });
        if (!await page.evaluate(([t, v]) => {
          const w = window.game.water;
          return w.uniforms.uTime.value === t && JSON.stringify(w.wakes.ferry.points) === v;
        }, frozen)) throw Error('Voda nebo brázda se při fotografování pohybuje');
      } finally { await page.evaluate(() => window.game.photoMode.close()); }
    }
    if (name !== 'brazda-p2') return;
    await page.evaluate(async () => {
      const g = window.game, f = g.transitSys.cars.find(c => c.kind === 'ferry' && c.line.route.short === 'P2');
      f.s = 80; f.next = 1; f.dwell = 0; f.stoppedAt = -1; f.speed = 2.5;
      await g.waitSim(6.2);
      if (f.s < 92 || !f.mesh.visible) throw Error('Přívoz P2 neproplul záběrem');
      if (g.water.wakes.ferry.points.filter(p => p.w > 0 && p.z < 6).length < 3) throw Error('Chybí brázda pohybujícího se přívozu');
    });
  },
  out: pos[0] ?? 'test-results/river', only: pos[1]?.split(','), cols: 2, moving: true,
  states: [{ label: 'den', date: arg('date', '2026-09-15'), hour: 14 }, { label: 'noc', date: arg('date', '2026-09-15'), hour: 21 }].filter(s => !arg('state') || s.label === arg('state')),
  views: [
    // Stejné břehy v Praze před a po opravě #212; souřadnice kamer zůstávají pevné.
    ['troja-breh', 50.113086, 14.424486, 50.112988, 14.425212, 0.08, 22],
    ['cisarsky-ostrov', 50.114435, 14.405175, 50.114363, 14.405929, 0.08, 22],
    ['kampa-breh', 50.085684, 14.409143, 50.085684, 14.410121, 0.08, 24],
    ['smichov-breh', 50.075021, 14.409674, 50.075021, 14.410680, 0.08, 24],
    ['podoli-breh', 50.055530, 14.417388, 50.055584, 14.418505, 0.08, 24],
    ['stvanice-breh', 50.096472, 14.433317, 50.096131, 14.434155, 0.08, 24],
    ['holesovice-breh', 50.097695, 14.438180, 50.097695, 14.439186, 0.08, 24],
    ['odraz-hrad', 50.08657, 14.41140, 50.0900, 14.4010, 0.075, 0, 14],
    ['odraz-divadlo', 50.08004, 14.41165, 50.08085, 14.41355, 0.055, 0, 15],
    ['brazda-p2', 50.122742, 14.396498, 50.122526, 14.396847, 0.26, 0, 6],
    ['karluv-most', 50.08647, 14.4114, 50.0800, 14.4135, 0.2, 14],
    ['smetanovo', 50.0840, 14.4132, 50.08975, 14.4003, 0.06, 7],
    ['rasinovo', 50.0715, 14.41445, 50.0720, 14.4060, 0.2, 16],
    ['lavka', 50.08543, 14.41234, 50.0866, 14.4112, 0.12, 10],
    ['jez', 50.08530, 14.41275, 50.08493, 14.41110, 0.13, 0, 9],
    ['sitkovsky-jez', 50.076806, 14.409472, 50.07600, 14.41130, 0.13, 0, 8],
    ['pod-mostem', 50.08634, 14.41140, 50.08659, 14.41164, 0.10, 0, 3.2],
    ['reka-600', 50.0905, 14.4128, 50.0760, 14.4130, 0.95, 720],
  ],
});
