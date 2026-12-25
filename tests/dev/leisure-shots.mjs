// Pevné pohledy na Grébovku, Žluté lázně a tržnici (#1123), hlavně pro Ultra: bez GPU trvá snímek minuty,
// průchozí scénář leisure.mjs se tam proto nedá použít. Použití: node tests/dev/leisure-shots.mjs [výstup] --set=leto|snih|trh --quality=ultra
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { toLatLon, toLocal } from '../../tools/lib/proj.mjs';

// [název, oko, cíl]; výška je nad terénem u altánu, resp. na břehu
// Osy lázní jako v src/attractions/riverBeachSite.ts: u proti proudu, v od řeky.
const beach = (u, v, y) => [-532.4 - 0.335 * u + 0.942 * v, y, 4197.6 + 0.942 * u + 0.335 * v];
const SETS = {
  leto: { state: { label: 'leto', date: '2026-07-15', hour: 15 }, views: [
    ['grebovka-altan', [1628, 1.5, 2116], [1648, 4, 2096], [1648.42, 2095.75]],
    ['vinice-zdalky', [1600, 14, 2160], [1650, -2, 2085], [1648.42, 2095.75]],
    ['grebovka-jeskyne', [1594, 2.6, 1968], [1583, 4, 1950], [1590, 1966]],
    ['lazne-lehatka', [-556, 5.2, 4222], [-548, 3.8, 4214]],
    ['lazne-hriste', beach(200, 24, 7), beach(219, 9, 3.6)],
    ['lazne-molo', beach(128, -2, 5.2), beach(141, -16, 3)],
    ['lazne-prehled', beach(70, 32, 17), beach(150, 0, 3)],
  ] },
  snih: { state: { label: 'snih', date: '2026-01-15', hour: 12, snow: 0.9 }, views: [
    ['vinice', [1628, 1.5, 2116], [1648, 4, 2096], [1648.42, 2095.75]],
    ['vinice-zdalky', [1600, 14, 2160], [1650, -2, 2085], [1648.42, 2095.75]],
  ] },
  trh: { state: { label: 'trh', date: '2026-07-15', hour: 11 }, views: [['trznice', [0, 1.75, 24], [0, 1.6, -4], 'market-hall', toLocal(50.10014, 14.44556)]] },
};
const set = SETS[arg('set', 'leto')], byName = new Map(set.views.map(v => [v[0], v]));

await shootViews({
  views: set.views.map(([name, eye, aim, hall, door]) => {
    const [a, b] = hall === 'market-hall' ? [door, [door[0], door[1] - 5]] : [[eye[0], eye[2]], [aim[0], aim[2]]];
    return [name, ...toLatLon(a[0], a[1]), ...toLatLon(b[0], b[1]), 0.1, 4];
  }),
  states: [set.state],
  out: pos[0] ?? 'test-results/volny-cas',
  settle: 1.5,
  only: arg('only')?.split(','),
  prepareView: async (page, name, state) => {
    const [, eye, aim, base] = byName.get(name);
    if (base === 'market-hall') {
      await page.evaluate(() => { const g = window.game; g.interiors.enter('market-hall', 'Hala 22', g.player.pos.x, g.player.pos.z, 22); });
      await page.waitForFunction(() => window.game.interiors.current?.type === 'market-hall' && !window.game.fading, null, { timeout: 900_000 });
    }
    await page.evaluate(([eye, aim, base, hot]) => {
      const g = window.game, y = Array.isArray(base) ? g.terrain.heightAt(...base) : 0;
      // teplotu počasí průběžně přepočítává; v létě ji podržet na koupání, ať je na lehátkách plno
      Object.defineProperty(g.city.weather, 'temp', { configurable: true, get: () => hot ? 28 : -3, set: () => {} });
      // hráč stojí za kamerou
      if (base !== 'market-hall') { g.player.pos.x = eye[0] - (aim[0] - eye[0]) * 0.15; g.player.pos.z = eye[2] - (aim[2] - eye[2]) * 0.15; g.player.sync(); }
      g.player.avatar.root.visible = false;
      g.rig.update = () => { g.camera.position.set(eye[0], y + eye[1], eye[2]); g.camera.lookAt(aim[0], y + aim[1], aim[2]); };
    }, [eye, aim, base, state.date.slice(5, 7) === '07']);
  },
});
