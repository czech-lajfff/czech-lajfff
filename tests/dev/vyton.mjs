// GAME_URL=http://localhost:5173/ node tests/dev/vyton.mjs test-results/vyton
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { checkQuality, clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/vyton';
const views = [
  ['rasin', -525, 6, 2272, -565, 11, 2287],
  ['naplavka', -469, 5.7, 2272, -471, 7, 2240],
  ['smichov', -676, 10, 2255, -549, 11, 2283],
  ['vysehrad', -303, 52, 2557, -550, 10, 2283],
  ['lavka', -500, 13.9, 2264.1, -580, 13.4, 2284.7],
  ['shora', -550, 167, 2297, -550, 6, 2283],
  ['predmosti', -442, 9.2, 2286, -444, 10, 2255],
  ['strakonicka', -755, 9, 2360, -755, 10, 2333],
  ['vyton-celek', -498, 6, 2390, -543, 10, 2284],
  ['smichov-celek', -665, 6, 2180, -588, 10, 2283],
  ['schody', -458, 10.1, 2276, -451.5, 9.8, 2268],
  ['nasep', -707, 12, 2342, -703, 10, 2320],
  ['zapad', -892, 20, 2406, -857, 12.5, 2374],
  ['vychod', -137, 17.5, 2206, -190, 12, 2202],
  ['vlak', -569, 14, 2328, -558, 12, 2285],
  ['tramvaj', -448, 9.0, 2276, -443, 9.7, 2256],
  ['hrana', -544, 14, 2275.5, -549, 11.6, 2278.7],
  ['noc', -481, 6, 2335, -565, 11, 2287],
  ['noc-lavka', -500, 13.9, 2264.1, -580, 13.4, 2284.7],
];
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const errors = [],
  report = [];
try {
  for (const quality of ['medium', 'ultra']) {
    const page = await browser.newPage({ viewport: quality === 'ultra' ? { width: 864, height: 486 } : { width: 1280, height: 720 }, locale: 'cs-CZ' });
    page.setDefaultTimeout(240000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (['log', 'error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 300));
      if (m.type() === 'error') errors.push(m.text());
    });
    await fixClock(page, [2026, 6, 15]);
    const url = gameUrl();
    url.searchParams.set('quality', quality);
    await page.goto(url.href);
    await page.waitForSelector('#start-btn:not(.hidden)');
    await checkRenderer(page);
    await startGame(page, { input: 'keyboard' });
    await clearWeather(page);
    await checkQuality(page, quality);
    for (const view of views) {
      await page.evaluate(([name, x, y, z, tx, ty, tz]) => {
        const g = window.game;
        g.time.paused = true;
        g.time.seconds = (name.startsWith('noc') ? 23 : 13) * 3600;
        g.hud.notify = () => {};
        g.player.spawn(x, z, 0);
        g.rig.update = () => {
          g.camera.position.set(x, y, z);
          g.camera.lookAt(tx, ty, tz);
          g.player.avatar.root.visible = false;
        };
        document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => {
          e.style.visibility = 'hidden';
        });
      }, view);
      await page.waitForFunction(() => {
        const g = window.game,
          p = g.player.pos;
        return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.terrain.uploading;
      });
      await page.evaluate(async (name) => {
        const g = window.game,
          sys = g.transitSys;
        if (name === 'vlak' || name === 'tramvaj') {
          const train = name === 'vlak',
            x = train ? -558 : -442,
            z = train ? 2285 : 2256;
          const car = sys.cars.find(
            (c) => c.kind === (train ? 'train' : 'tram') && !c.historic && c.line.track.project(x, z).d < 4,
          );
          if (!car) {
            console.error('Chybí vůz ' + name);
            return;
          }
          car.s = car.line.track.project(x, z).s + car.partLen / 2;
          car.speed = 0;
          car.dwell = 1e6;
          car.placed = false;
          car.temp = true;
          sys.spacing.add(car);
          sys.place(car, g.camera.position);
          await g.waitSim(0.1);
          if (!car.mesh.visible || Math.hypot(car.mesh.position.x - x, car.mesh.position.z - z) > 5)
            throw Error('Vůz mimo záběr ' + name);
          console.log('Vůz', name, car.line.route.short, car.mesh.position.toArray().join(','));
        }
        await g.waitSim(0.05);
      }, view[0]);
      const info = await page.evaluate(() => {
        const { calls, triangles } = window.game.telemetry.snapshot();
        return { calls, triangles };
      });
      console.log(quality, view[0], info);
      report.push({ quality, view, ...info });
      await page.screenshot({ path: out + '/' + quality + '-' + view[0] + '.jpg', type: 'jpeg', quality: 90 });
      if (view[0] === 'tramvaj' && !out.endsWith('/pred')) {
        const motion = await page.evaluate(measure);
        console.log('Sběrače', JSON.stringify(motion));
        report.push({ quality, motion });
      }
    }
    await page.close();
  }
} finally {
  writeFileSync(out + '/report.json', JSON.stringify({ report, errors }, null, 2));
  await browser.close();
}
if (errors.length) throw Error(errors.join('\n'));

async function measure() {
  const sys = window.game.transitSys;
  const { contactHeight } = await import('/src/transit/tramWireHeight.ts');
  const trams = [];
  const camera = window.game.camera.position.set(-442, 9, 2256);
  sys.overhead.update(camera);
  const g = sys.overhead.wire.geometry,
    p = g.attributes.position;
  for (const dir of [-1, 1]) {
    const car = sys.cars.find((c) => {
      if (c.kind !== 'tram') return false;
      const t = c.line.track,
        a = t.project(-442, 2256);
      return a.d < 5 && Math.cos(t.sample(a.s)[2]) * dir > 0.85;
    });
    if (!car) continue;
    const track = car.line.track,
      mid = track.project(-442, 2256).s;
    const run = {
      dir,
      line: car.line.route.short,
      kind: car.tram,
      min: Infinity,
      max: -Infinity,
      underMax: -Infinity,
      jump: 0,
      error: 0,
      lateral: 0,
      hidden: 0,
    };
    let previous;
    for (let i = -15; i <= 15; i += 0.25) {
      car.s = mid + i + car.partLen / 2;
      sys.overhead.clock += 0.05;
      sys.place(car, camera);
      const { x, y, z } = car.mesh.position;
      if (!car.mesh.visible) run.hidden++;
      run.min = Math.min(run.min, y);
      if (z >= 2250 && z <= 2262) run.underMax = Math.max(run.underMax, y);
      run.max = Math.max(run.max, y);
      if (previous !== undefined) run.jump = Math.max(run.jump, Math.abs(y - previous));
      previous = y;
      // Průsečík drátu s příčnou lištou, u Ultra s oběma lištami.
      // Rovná část užšího smýkadla sahá 68 cm na obě strany od osy.
      const hx = Math.sin(car.mesh.rotation.y),
        hz = Math.cos(car.mesh.rotation.y);
      for (const offset of [0, -0.13, 0.13]) {
        let best = Infinity,
          gap = Infinity;
        for (let j = 0; j < g.drawRange.count; j += 2) {
          const dx = p.getX(j + 1) - p.getX(j),
            dz = p.getZ(j + 1) - p.getZ(j);
          const along = dx * hx + dz * hz;
          if (!along || along ** 2 < 0.7 * (dx ** 2 + dz ** 2)) continue;
          const t = ((x - p.getX(j)) * hx + (z - p.getZ(j)) * hz + offset) / along;
          if (t < 0 || t > 1) continue;
          const d = Math.abs((p.getX(j) + dx * t - x) * hz - (p.getZ(j) + dz * t - z) * hx);
          if (d >= best) continue;
          best = d;
          gap = p.getY(j) + (p.getY(j + 1) - p.getY(j)) * t - y - contactHeight(x, z) + (offset ? 0.003 : 0);
        }
        if (!Number.isFinite(gap)) {
          run.missing = (run.missing ?? 0) + 1;
          continue;
        }
        run.lateral = Math.max(run.lateral, best);
        if (Math.abs(gap) > run.error) {
          run.error = Math.abs(gap);
          run.at = [x, y, z, best, offset];
        }
      }
    }
    trams.push(run);
  }
  return trams;
}
