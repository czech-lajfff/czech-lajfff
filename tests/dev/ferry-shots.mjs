// Jedna pevná kamera v Podbabě: stejný trajekt, stejná poloha, původní AI a hráčská směna s cestujícími.
import { toLatLon } from '../../tools/lib/proj.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';

const baseline = process.argv.includes('--baseline');
const [x, z] = [-1847, -3915.4], h = Math.atan2(165.4, 31.6);
const bx = x + 2 * Math.sin(h), bz = z + 2 * Math.cos(h);
const view = ['podbaba', ...toLatLon(bx - 3.8, bz - 8.5), ...toLatLon(bx, bz), 0.13, 0, -6.9];
await shootViews({
  views: [view], out: pos[0] ?? 'test-results/prevoznik', states: [{ label: 'den', date: '2026-06-15', hour: 12 }],
  settle: 1.5,
  prepareView: (page) => page.evaluate(async ({ baseline, x, z, h }) => {
    const g = window.game, sys = g.transitSys;
    const line = sys.lines.find(l => l.route.short === 'P2' && l.route.mode === 'ferry' && l.variant.dir === 0);
    const car = sys.cars.find(c => c.kind === 'ferry' && c.line.route === line.route);
    if (baseline) {
      car.line = line; car.s = 4; car.speed = 0; car.stoppedAt = -1; car.dwell = 60;
    } else {
      const r = g.ferryDriver.routes.find(r => r.line === line);
      const shore = g.collision.freeSpot(x, z, 0.5, 28);
      g.player.spawn(shore.x, shore.z, h);
      await g.waitSim(0.1);
      const dep = line.variant.deps.find(t => t >= g.time.seconds);
      g.ferryDriver.start(r, 0, dep);
      if (!g.ferryDriver.active) throw Error('Směnu pro snímek nelze převzít');
      // Čtyři sekundy simulace do usednutí cestujících, hodiny i kamera zůstávají pevné.
      for (let i = 0; i < 115; i++) g.ferryDriver.update(0.05);
    }
  }, { baseline, x, z, h }),
});
