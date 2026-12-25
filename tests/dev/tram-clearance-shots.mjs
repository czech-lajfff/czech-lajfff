// Snímky míst, kde dřív stály značky, semafory, lampy a přístřešky v průjezdu tramvaje (tramClearance.ts), z místa řidiče
// nebo z chodníku, a kontrola jízdy: tramvaj projede dotčený úsek a chodecké semafory svítí jen na sloupcích.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/tram-clearance-shots.mjs [výstup] [--quality=medium|ultra]
//   [--states=den,noc] [--jen=prechod-1,jecna] [--jizda]
import { shootViews, pos, arg } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

/** název: [bod na koleji nebo u zastávky (x, z), směr pohledu (dx, dz), odstup oka, výška oka] */
const SPOTS = {
  'prechod-1': [-2692.6, -593.0, 1, 0.01, 15, 2.3],
  'prechod-2': [-4075.4, 413.4, 0.974, -0.225, 15, 2.3],
  semafor: [-2639.6, 135.0, 0.045, -0.999, 15, 2.3],
  jecna: [250.4, 1321.4, -1, -0.031, 24, 2.3],
  seifertova: [1970.2, 321.9, -0.982, -0.191, 24, 2.3],
  // zastávky, kde přístřešek stál v kolejích: Jana Želivského a Vršovická (z chodníku)
  'zastavka-1': [3388.8, -158.9, -0.306, -0.952, 22, 2.3],
  'zastavka-2': [2359.7, 2370.2, 0.98, -0.18, 22, 2.3],
};
const only = arg('jen')?.split(','), names = Object.keys(SPOTS).filter((n) => !only || only.includes(n));
const STATES = { den: { label: 'den', date: '2027-05-12', hour: 12 }, noc: { label: 'noc', date: '2027-05-12', hour: 23 } };
let ride = process.argv.includes('--jizda');
await shootViews({
  out: pos[0] ?? 'test-results/tram-clearance',
  states: arg('states', 'den').split(',').map((s) => STATES[s]),
  views: names.map((name) => {
    const [x, z, dx, dz, back] = SPOTS[name];
    return [name, ...toLatLon(x - dx * back, z - dz * back), ...toLatLon(x, z), 0.06, 0.4];
  }),
  prepareView: async (page, name) => {
    if (arg('quality') === 'ultra') await page.evaluate(async () => { const { ultraMode } = await import('/src/render/ultraMode.ts'); await ultraMode.settled(); });
    if (ride) { ride = false; await rideThrough(page); }
    await page.evaluate(([x, z, dx, dz, back, eye]) => {
      const g = window.game, ex = x - dx * back, ez = z - dz * back;
      g.rig.update = () => {
        const y = g.collision.groundAt(ex, ez, 1e9).y + eye;
        g.camera.position.set(ex, y, ez);
        g.camera.lookAt(x, y - 0.9, z);
      };
      // vozy by zakryly výhled
      g.transitSys.enabled = false;
    }, SPOTS[name]);
  },
});

/** Nastoupí do nejbližší tramvaje, 40 s jede a hledá prvky v průjezdu; pak porovná světla chodeckých semaforů se sloupky. */
async function rideThrough(page) {
  const r = await page.evaluate(async () => {
    const g = window.game, t = g.transitSys;
    g.time.paused = false;
    const p = g.player.pos, d = (c) => Math.hypot(c.mesh.position.x - p.x, c.mesh.position.z - p.z);
    for (let i = 0; i < 40 && !t.cars.some((c) => c.kind === 'tram' && c.mesh.visible && d(c) < 400); i++) await g.waitSim(1);
    const car = t.cars.filter((c) => c.kind === 'tram' && c.mesh.visible).sort((a, b) => d(a) - d(b))[0];
    if (!car) return { linka: null };
    const lamps = () => { const v = g.roads.traffic.view.peds, posts = g.signs.near(g.player.pos.x, g.player.pos.z, 200).filter((s) => s.kind === 'pedSignal');
      return { lamps: v.length, loose: v.filter((q) => !posts.some((s) => Math.hypot(s.x - q.x, s.z - q.z) < 0.1)).length }; };
    t.board(car);
    let way = 0, hits = 0, lamp = 0, loose = 0, last = car.mesh.position.clone();
    for (let i = 0; i < 40; i++) {
      await g.waitSim(1);
      const q = car.mesh.position; way += q.distanceTo(last); last = q.clone();
      const h = car.mesh.rotation.y;
      // sloupky značek do 1,2 m od osy vozu
      hits += g.signs.near(q.x, q.z, 16).filter((s) => { const dx = s.x - q.x, dz = s.z - q.z; return Math.abs(dx * Math.cos(h) - dz * Math.sin(h)) < 1.2 && Math.abs(dx * Math.sin(h) + dz * Math.cos(h)) < 7; }).length;
      const l = lamps(); lamp = Math.max(lamp, l.lamps); loose = Math.max(loose, l.loose);
    }
    const riding = t.riding === car, route = car.line.route.short;
    t.exit(car);
    return { linka: route, jel: riding, metru: Math.round(way), 'v průjezdu': hits, světel: lamp, 'bez sloupku': loose };
  });
  console.log('jízda tramvají:', JSON.stringify(r));
}
