// Pilot #555. Stejná mapa, počasí, trasy a semínka ve 13:00 a 20:00 pražského času.
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const PLACES = [
  ['Brumlovka', 50.04898, 14.45639],
  ['Vršovice', 50.06748, 14.45332],
  ['Stromovka', 50.10626, 14.41457],
];
const HOURS = [13, 20];
const SAMPLES = 8;
const CAP = 180;
const DATE = [2026, 12, 10];
const baseline = process.argv.includes('--baseline');

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, timezoneId: 'America/New_York' });
  const errors = [], external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('mode', 'real-life');
  url.searchParams.set('quality', 'medium');
  await page.route('**/*', (route) => {
    const target = new URL(route.request().url());
    if (target.origin === url.origin) return route.continue();
    external.push(target.origin + target.pathname);
    return route.abort();
  });
  await fixClock(page, DATE);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started, undefined, { timeout: 180_000 * T });
  const rows = [];

  for (const [name, lat, lon] of PLACES) {
    const [x, z] = toLocal(lat, lon);
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.city.realWeather = false;
      g.city.weather.force('clear', 999, true);
      g.player.spawn(x, z, 0);
    }, [x, z]);
    await page.waitForFunction(([x, z]) => {
      const g = window.game, live = g.city.peds;
      return live.dress && live.roads && !g.world.pendingApply && g.world.isAreaLoaded(x, z, 400);
    }, [x, z], { timeout: 60_000 * T });
    const data = await page.evaluate(async ({ x, z, date, hours, samples }) => {
      const { mulberry32 } = await import('/src/core/util.ts');
      const { Pedestrians } = await import('/src/city/Pedestrians.ts');
      const { CrossingIndex } = await import('/src/roads/crossings.ts');
      const g = window.game, live = g.city.peds, traffic = g.roads.traffic;
      const clock = g.time.clock, camera = g.camera.position.clone();
      // Po načtení dlaždic dorovnat výchozí bod. Běžící hra mohla hráče při čekání posunout.
      g.player.spawn(x, z, 0);
      g.camera.position.set(x, g.player.pos.y + 1.6, z);
      const tiles = g.world.tilesNear(x, z, 400).sort((a, b) => a.tx - b.tx || a.tz - b.tz);
      const points = [];
      try {
        for (const hour of hours) {
          // Zimní posun SEČ je UTC+1. GameTime dál synchronizuje živé pražské hodiny.
          g.time.clock = () => Date.UTC(date[0], date[1] - 1, date[2], hour - 1);
          g.time.update(0);
          const peds = new Pedestrians(live.ctx, g.people);
          const write = peds.view.write.bind(peds.view);
          peds.view.write = () => {}; // Během simulace měříme polohy, dávku zapíšeme na konci vzorku.
          peds.density = 1;
          peds.dress = { ...live.dress, month: date[1], temp: 8, rain: 0, snow: 0 };
          const crossings = new CrossingIndex(live.roads.graph, traffic.carDegree, traffic.crossings.stops);
          peds.setRoads({ ...live.roads, crossings, signalTime: () => peds.now, cars: () => [], transit: () => [], siren: () => null });
          for (const tile of tiles) {
            crossings.ensureTile(tile.key);
            peds.addChunk(tile.key, tile.data.roads, tile.data.areas);
          }
          for (const src of peds.sources.query(x, z, 200)) peds.build(src);
          let total = 0, near = 0, peak = 0, rendered = 0;
          for (let k = 0; k < samples; k++) {
            peds.peds = [];
            peds.timer = peds.now = peds.hitTimer = 0;
            peds.rnd = mulberry32(77 + k);
            peds.lookRnd = mulberry32(177 + k);
            for (let i = 0; i < 600; i++) {
              peds.update(0.05);
              peak = Math.max(peak, peds.peds.length);
            }
            total += peds.peds.length;
            near += peds.peds.filter(({ x: px, z: pz }) => Math.hypot(px - x, pz - z) < 120).length;
            write(peds.peds, false, 0.05, g.camera.position, peds.tours.visible);
            rendered = Math.max(rendered, peds.view.count);
            write([], false, 0, g.camera.position);
          }
          for (const mesh of [peds.view.umbrellas, peds.dogs.batch.mesh]) {
            g.scene.remove(mesh);
            mesh.geometry.dispose();
            mesh.material.dispose();
            mesh.dispose();
          }
          points.push({ localHour: g.time.hours, live: g.time.live, total, near, peak, rendered, limit: peds.view.max });
        }
      } finally {
        g.time.clock = clock;
        g.time.update(0);
        g.camera.position.copy(camera);
      }
      return points;
    }, { x, z, date: DATE, hours: HOURS, samples: SAMPLES });

    for (const [i, point] of data.entries()) {
      assert.equal(point.localHour, HOURS[i], name);
      assert.equal(point.live, true, name);
      assert.equal(point.limit, CAP, name);
      assert.ok(point.peak <= CAP && point.rendered <= CAP, `${name}: strop chodců ${CAP}`);
      assert.ok(point.near > 0, `${name}: chodci do 120 m`);
    }
    const [noon, evening] = data;
    assert.ok(evening.total < noon.total, `${name}: méně chodců večer`);
    rows.push({ name, noon, evening, ratio: evening.total / noon.total });
    const avg = (n) => (n / SAMPLES).toFixed(1);
    console.log(`${name}: 13 h ${avg(noon.total)} (${avg(noon.near)} do 120 m), 20 h ${avg(evening.total)} (${avg(evening.near)} do 120 m), večer/den ${(100 * evening.total / noon.total).toFixed(1)} %, vykresleno nejvýš ${Math.max(noon.rendered, evening.rendered)}/${CAP}`);
  }
  if (!baseline) {
    const [office, residential, park] = rows;
    assert.ok(office.ratio < 0.5, 'Kanceláře večer zřetelně utichnou');
    assert.ok(office.ratio + 0.1 < park.ratio, 'Park večer řídne pomaleji než kanceláře');
    assert.ok(park.ratio + 0.1 < residential.ratio, 'Obytná lokalita si večer drží větší část denní hustoty');
  }
  assert.deepEqual(external, [], 'Hra běží bez externích zdrojů');
  assert.deepEqual(errors, [], 'Chyby prohlížeče');
  console.log('✓ Pražský čas, tři profily, strop 180 a běh bez externích požadavků');
} finally {
  await browser.close();
}
