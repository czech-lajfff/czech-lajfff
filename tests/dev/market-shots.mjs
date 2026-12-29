// Vánoční trh na Staroměstském náměstí (city/ultra): stejné kamery ve dne, za soumraku a v noci.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/market-shots.mjs [výstupní složka] [filtr míst]
//   [--quality=ultra|high] [--states=den,soumrak,noc,snih-den,snih-soumrak] [--snow=0.8 pokrývka] [--klid=4 simulované vteřiny před snímkem]
//   [--obsluha=0,6,10: prodavači v těchto vteřinách obsluhy]; bez GPU PW_GL=mesa pod xvfb-run
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const date = arg('date', '2026-12-22'), out = pos[0] ?? `test-results/trh/${arg('quality', 'ultra')}`;
const states = [{ label: 'den', date, hour: 12.5 }, { label: 'soumrak', date, hour: 16.3 }, { label: 'noc', date, hour: 19 },
  ...[['snih-den', 12.5], ['snih-soumrak', 16.3]].map(([label, hour]) => ({ label, date, hour, weather: 'snow', snow: Number(arg('snow', '0.8')) }))];
const wanted = arg('states', 'den,soumrak,noc').split(','), beats = arg('obsluha', '').split(',').filter(Boolean).map(Number);
// strom stojí na 50.08752, 14.42112, stánky na elipse 26–32 m kolem něj
const TREE = [50.08752, 14.42112];
/**
 * Oko a cíl v metrech: u `tree` vůči patě stromu [východ, výška, jih], u `stall` vůči stánku [vpravo, výška, před pult].
 * Kamera nezávisí na hráči ani na jeho kolizi.
 */
const CAMERAS = {
  namesti: { eye: [-41, 1.7, 21], target: [0, 8, 0] },
  strom: { eye: [7.5, 1.7, -8.5], target: [0, 5.2, 0] },
  vetve: { eye: [4.2, 1.8, 5.6], target: [1.5, 2.9, 1.8] },
  'stanek-a': { stall: 1, eye: [1.1, 1.65, 3.6], target: [-0.1, 1.55, 0.6] },
  'stanek-b': { stall: 2, eye: [-1.1, 1.65, 3.6], target: [0.1, 1.55, 0.6] },
  'stanek-c': { stall: 3, eye: [0.9, 1.65, 3.2], target: [0, 1.55, 0.6] },
  pult: { stall: 4, eye: [0.5, 1.6, 2.3], target: [-0.3, 1.2, 0.9] },
  // zpoza zákazníka stranou: ruce prodavače, podávané zboží a pult
  obsluha: { stall: 4, eye: [1.55, 1.62, 1.35], target: [-0.35, 1.15, 0.55] },
  rada: { stall: 5, eye: [4.5, 1.7, 5], target: [-3, 1.7, 0] },
  // uličky (city/ultra/marketLayout.ts)
  ulicka: { eye: [39.5, 2.15, 19.7], target: [23.2, 2.3, 27.4] },
  // střed trhu (city/ultra/marketSquare.ts), jen v Ultra
  stred: { eye: [-13, 1.7, 24], target: [2, 2.6, 6] },
  obcerstveni: { eye: [-9.5, 1.65, 18.5], target: [-4, 1.9, 12.8] },
  betlem: { eye: [3.6, 1.6, 12], target: [7.6, 1.05, 10.4] },
  podium: { eye: [-3.5, 1.7, -34.5], target: [3, 2.9, -47] },
  podoby: { stall: 6, eye: [3.6, 1.7, 4.6], target: [-0.8, 2, 0] },
  // nejbližší lavička za stánky: oko a cíl vůči ní [vpravo, výška, před sedák]
  lavicka: { bench: true, eye: [1.3, 1.45, 2.1], target: [-0.1, 0.45, 0] },
  prichod: { eye: [-34, 1.7, -6], target: [-6, 3.2, 0] },
  nadhled: { eye: [-26, 34, 62], target: [2, 0, 2] },
};
await shootViews({
  quality: 'ultra',
  prepareView: async (page, name, state) => {
    page.setDefaultTimeout(240000); // snímek celé scény Ultra trvá bez GPU i přes půl minuty
    // softwarové kreslení: lidé u pultů se scházejí po dvou za snímek, simulace proto běží v malém okně
    await page.setViewportSize({ width: 320, height: 180 });
    await page.evaluate(([c, tree]) => {
      const g = window.game, near = [];
      if (c.bench) g.furniture.forEachNear(tree.x, tree.z, 90, (kind, x, z, heading, y) => { if (kind === 'bench') near.push({ x, z, heading, y, d: Math.hypot(x - tree.x, z - tree.z) }); });
      const s = c.bench ? near.sort((a, b) => a.d - b.d)[0] : c.stall === undefined ? null : g.landmarks.cameraStalls()[c.stall];
      const place = ([a, h, b]) => {
        if (!s) { const x = tree.x + a, z = tree.z + b; return [x, g.collision.groundAt(tree.x, tree.z).y + h, z]; }
        const sn = Math.sin(s.heading), cs = Math.cos(s.heading);
        return [s.x + cs * a + sn * b, s.y + h, s.z - sn * a + cs * b];
      };
      const eye = place(c.eye), target = place(c.target);
      g.player.pos.set(eye[0], eye[1] - 1.7, eye[2]);
      g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...target); };
      g.player.avatar.root.visible = false;
    }, [CAMERAS[name], await page.evaluate(async ([lat, lon]) => { const { toLocal } = await import('/src/geo/proj.ts'); const [x, z] = toLocal(lat, lon); return { x, z }; }, TREE)]);
    await page.evaluate(async () => { const { ultraMode } = await import('/src/render/ultraMode.ts'); await ultraMode.settled(); });
    // trh se v Ultra skládá po krocích, do té doby stojí běžný
    await page.waitForFunction(() => window.game.settings.quality !== 'ultra' || window.game.scene.getObjectByName('ultra-market'), null, { timeout: 180_000 });
    // skok hodin mezi stavy nechá sníh podle teploty odtát, pokrývka se proto nastaví až po něm
    await waitForSim(page, 0.1, 30_000);
    await page.evaluate((snow) => { if (snow) window.game.city.weather.snowCover = snow; }, state.snow ?? 0);
    await waitForSim(page, Number(arg('klid', '4')), 60_000);
    // vějíře paprsků lamp hra počítá po snímcích
    await page.evaluate(() => { const g = window.game; for (let i = 0; i < 2; i++) g.city.lamps.updateLight(g.renderer, g.camera.position, true, 1e9); });
    if (state.beat !== undefined) {
      const works = () => [...window.game.people.crowd?.people.values() ?? []].map((p) => p.work).filter(Boolean);
      await page.waitForFunction(`(${works})().length > 0`, null, { timeout: 240000 });
      // vteřina obsluhy v okamžiku snímku: po ní se ještě 0,6 s (u prvního stavu 0,1 s) čeká
      await page.evaluate(`(${works})().forEach((w) => { w.serving = w.spot.serve = true; w.t = ${(state.beat + 19 - (state.first ? 0.1 : 0.6)) % 19}; })`);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
  },
  out, only: pos[1]?.split(','), moving: true, settle: 0.1,
  metricsPath: `${out}/mereni.json`, diagnosticsPath: `${out}/chyby.json`,
  states: states.filter((s) => wanted.includes(s.label)).flatMap((s) => (beats.length ? beats.map((beat) => ({ ...s, label: `${s.label}-${beat}`, beat })) : [s])).map((s, i) => ({ ...s, first: i === 0 })),
  views: Object.keys(CAMERAS).map((name) => [name, ...TREE, TREE[0] + 0.001, TREE[1], 0, 0.5]),
});
