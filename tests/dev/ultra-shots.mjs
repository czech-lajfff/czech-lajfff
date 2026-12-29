// Úroveň Ultra (docs/ULTRA.md): stejné kamery ve dne, za soumraku, v noci a v dešti ve dne i v noci.
// Pevná kamera a datum, simulace stojí; počty draw callů a trojúhelníků jsou z hlavního průchodu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-shots.mjs [výstupní složka] [filtr míst]
//   [--show-ao=1 = jen zastínění koutů] [--quality=ultra] [--date=2026-10-10] [--states=rano,den,vecer,soumrak,noc,dest,noc-dest,po-desti]; bez GPU PW_GL=mesa pod xvfb-run
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const date = arg('date', '2026-10-10'), out = pos[0] ?? `test-results/ultra/${arg('quality', 'ultra')}`;
const states = [
  { label: 'rano', date, hour: 8.6 },
  { label: 'den', date, hour: 13 },
  { label: 'vecer', date, hour: 17.4 },
  { label: 'soumrak', date, hour: 18.1 },
  { label: 'noc', date, hour: 20.5 },
  { label: 'dest', date, hour: 15, weather: 'rain', wet: 1 },
  { label: 'po-desti', date, hour: 20.5, weather: 'clear', wet: 0.75 },
  { label: 'noc-dest', date, hour: 20.5, weather: 'rain', wet: 1 },
];
const wanted = arg('states', states.map((s) => s.label).join(',')).split(',');
await shootViews({
  prepareView: async (page) => {
    if (arg('show-ao')) await page.evaluate(() => { window.game.view.pipeline.tuning.showAo = true; });
    // projíždějící vůz by kameru přitáhl k postavě nebo zakryl záběr, úrovně by se nedaly srovnat
    await page.evaluate(() => { const g = window.game, t = g.roads.traffic;
      window.clearNear ??= setInterval(() => { for (let i = t.cars.length - 1; i >= 0; i--) if (Math.hypot(t.cars[i].x - g.player.pos.x, t.cars[i].z - g.player.pos.z) < 16) t.removeCar(i); }, 30); });
    // mapa světla lamp se po skoku kamery nebo času dopočítává po částech
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
    await page.waitForFunction(() => { const l = window.game.city.lamps; return !(l.on.value > 0.02) || l.unlit?.length === 0; }, null, { timeout: 600000 });
  },
  out, only: pos[1]?.split(','), moving: true, settle: 6,
  metricsPath: `${out}/mereni.json`, diagnosticsPath: `${out}/chyby.json`,
  states: states.filter((s) => wanted.includes(s.label)),
  views: [
    ['manesova', 50.07777, 14.442, 50.0783316, 14.4381353, 0.02, 6],
    ['vaclavske', 50.0821, 14.42625, 50.079, 14.4309, 0.02, 6],
    ['staromestske', 50.08725, 14.42075, 50.0876, 14.4226, 0, 6],
    ['karlovo', 50.07487, 14.41975, 50.0777, 14.42065, -0.1, 6],
    ['nabrezi', 50.0841, 14.4133, 50.0905, 14.4, -0.04, 6],
    // proti nízkému Slunci: ráno Václavské náměstí, večer jihozápad přes řeku
    ['nabrezi-jz', 50.0841, 14.4133, 50.08, 14.4, -0.02, 6],
    ['hradcany-petrin', 50.0858, 14.3962, 50.0905, 14.4, 0.3, 60],
  ],
});
