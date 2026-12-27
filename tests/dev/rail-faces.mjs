// GAME_URL=http://localhost:5173/ node tests/dev/rail-faces.mjs test-results/koleje
import { toLatLon } from '../../tools/lib/proj.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/koleje';
// Začátky obou náspů, zhlaví stanice, Bubny a tři nejhustší dlaždice.
// Výška kamery je relativní vůči terénu, na mostě pevná.
const shots = [
  ['smichov', -920, 2438, -867, 2380, 23],
  ['smichov-nizko', -910, 2423, -876, 2386, 3],
  ['vyton', -102, 2225, -167, 2201, 21],
  ['vyton-nizko', -121, 2216, -159, 2204, 3],
  ['hlavni', 1326, 53, 1277, 93, 30],
  ['bubny', 1241, -1791, 1228, -1809, 21],
  ['liben', 3278, -602, 3314, -620, 35],
  ['liben-nizko', 3278, -598, 3314, -620, 3],
  ['vysocany', 4233, -1798, 4214, -2074, 35],
  ['vysocany-nizko', 4228, -1798, 4214, -2074, 3],
  ['vysocany-sever', 4211, -2204, 4214, -2227, 35],
  ['vysocany-sever-nizko', 4206, -2204, 4214, -2227, 3],
  ['pod-mostem', -481, 2335, -565, 2287, 6],
];
const warnings = [];
// page.evaluate čekající na waitSim nemá vlastní časový limit.
// Hlídáme i případ, že se po přesunu zastaví simulace nebo vykreslování.
let deadline;
function watch(name) {
  clearTimeout(deadline);
  deadline = setTimeout(() => {
    console.error('Časový limit při snímání kolejí', name);
    process.exit(1);
  }, 180_000);
  deadline.unref();
}
await shootViews({
  out, cols: 3, only: pos[1]?.split(','), quality: 'medium',
  metricsPath: out + '/mereni.json', diagnosticsPath: out + '/konzole.json',
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  views: shots.map(([name, x, z, tx, tz]) => {
    // Hráč stojí na náplavce. Nad vodu se přesune jen kamera.
    const start = name === 'pod-mostem' ? toLatLon(-469, 2272) : toLatLon(x, z);
    return [name, ...start, ...toLatLon(tx, tz), 0.3, 0];
  }),
  setupPage: async page => page.on('console', m => {
    if (m.type() === 'warning') { warnings.push(m.text()); console.warn(m.text()); }
  }),
  prepareView: (page, name) => {
    watch(name);
    return page.evaluate(([key, x, z, tx, tz, height]) => {
      const g = window.game, river = key === 'pod-mostem';
      const y = river ? height : g.terrain.heightAt(x, z) + height;
      const target = river ? 12 : g.terrain.heightAt(tx, tz);
      g.rig.update = () => {
        g.camera.position.set(x, y, z);
        g.camera.lookAt(tx, target, tz);
      };
    }, shots.find(s => s[0] === name));
  },
});
clearTimeout(deadline);
if (warnings.length) throw Error('Varování v konzoli: ' + warnings.length);
